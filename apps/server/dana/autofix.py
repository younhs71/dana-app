"""오류 신고 자동 처리(설계안 v4.0, 희성님 12/20 09:48 '메일 + 관리자 웹 앱').

흐름: 오류 신고(bug) → 주기 작업이 자동 처리용 메일(희성님 Gmail) → 예약된 클로이 실행이 읽고 고침
→ 배포 뒤 CI가 `Fixes-Report:` 번호를 '처리 완료'로 기록(support_fix) → 앱엔 '고침'.
묻는 것은 CI가 질문을 올리면(auto_question) 관리자 웹 앱으로 웹 푸시, 고른 답은 메일로 다음 실행에 간다.

- 문의(question)는 다루지 않는다. 메일엔 신고 글 · 사진이 있지만, 자동 실행은 그것을 저장소 · PR · 대장에 옮기지 않는다.
- 이 모듈은 bypass 안에서 불린다(모든 사람의 신고를 본다).
"""

import base64
import json
import logging
import re
from datetime import datetime, timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import errors, mailer, rows, support, webpush
from .models import (
    AdminAudit,
    AdminPushSub,
    AutoQuestion,
    SupportAttachment,
    SupportFix,
    SupportTicket,
)

log = logging.getLogger("dana.autofix")

TAG = "[다나-자동]"
MAIL_WINDOW = timedelta(days=7)  # 이보다 오래된 신고는 자동 메일을 보내지 않는다(처음 켤 때 옛 신고 몰림 방지)
MAIL_BATCH = 10
REF_RE = re.compile(r"^[RQ]-\d{4}-\d{2,3}$")
TARGET_WORD = {"this": "이 폰", "child": "아이 폰"}
CAT_WORD = {"alarm": "약 알림", "record": "기록", "family": "가족", "screen": "화면", "other": "그 밖"}


def _kst(v: datetime | None) -> str:
    if v is None:
        return "-"
    return rows._aware(v).astimezone(support.SEOUL).strftime("%Y-%m-%d %H:%M KST")


# ── ① 자동 처리용 메일


def _mail_body(db: Session, t: SupportTicket) -> tuple[str, list[tuple[str, bytes, str]]]:
    d = support.detail(db, t)
    info = d["device_info"] or {}
    lines = [
        f"번호: {t.ref_no}",
        f"분류: {CAT_WORD.get(t.category, t.category)}{' (바로 확인)' if support.urgent(t.kind, t.category) else ''}",
        f"대상: {TARGET_WORD.get(t.target_device or '', '-')}",
        f"접수: {_kst(t.created_at)}",
        f"앱 판: {info.get('app_ver') or '-'} · 화면 판: {info.get('web_ver') or '-'}",
        f"기종: {info.get('model') or '-'} · OS: {info.get('os') or '-'}",
        f"상태: {t.status} · 단계: {t.stage}",
        "",
        f"제목: {d['title'] or '-'}",
    ]
    for m in d["messages"]:
        who = "신고" if m["author"] == "user" else "운영자"
        lines += ["", f"[{who}]", m["body"]]
    pid = str(t.person_id)
    files: list[tuple[str, bytes, str]] = []
    photos = db.scalars(
        sa.select(SupportAttachment).where(SupportAttachment.ticket_id == t.id).order_by(SupportAttachment.created_at)
    ).all()
    for i, a in enumerate(photos, 1):
        raw = base64.b64decode(support._dec(db, pid, "support_attachment", "data", str(a.id), a.data))
        ext = a.mime.split("/")[-1].replace("jpeg", "jpg")
        files.append((a.mime, raw, f"{t.ref_no}_{i}.{ext}"))
    lines += [
        "",
        f"사진 {len(files)}장 첨부",
        "",
        "— 자동 처리 규칙: 이 메일의 신고 글 · 사진은 분석에만 쓰고 저장소 · PR · 대장 · 메모리에 옮기지 않는다.",
    ]
    return "\n".join(lines), files


def mail_new_bugs(db: Session, now: datetime | None = None) -> int:
    """주기 작업(bypass 안에서): 아직 안 보낸 최근 오류 신고마다 한 통. 메일 설정이 없으면 0(다음에 다시)"""
    now = now or rows.now()
    q = (
        sa.select(SupportTicket)
        .where(
            SupportTicket.kind == "bug",
            SupportTicket.auto_mailed_at.is_(None),
            SupportTicket.created_at > now - MAIL_WINDOW,
        )
        .order_by(SupportTicket.created_at)
        .limit(MAIL_BATCH)
    )
    sent = 0
    for t in db.scalars(q).all():
        try:
            body, files = _mail_body(db, t)
        except Exception:  # noqa: BLE001 — 한 건(키 파기 등)이 주기 작업 전체를 막지 않게: 그 건은 건너뛴다
            log.warning("auto mail body failed %s", t.ref_no)
            t.auto_mailed_at = now
            continue
        cat = CAT_WORD.get(t.category, t.category)
        if not mailer.send(f"{TAG} 오류 신고 {t.ref_no} · {cat}", body, files):
            break
        t.auto_mailed_at = now
        sent += 1
    return sent


# ── ④ 처리 완료(CI가 배포 뒤 부름)


def record_fixed(db: Session, refs: list[str], summary: str, pr_no: int | None, deploy_ver: str | None) -> dict:
    """번호마다 처리 완료 한 줄 + 단계 '종료'(결함 분류면 앱 '고침') + 감사. 같은 번호 · 같은 PR은 한 번만"""
    done, skipped, missing = [], [], []
    now = rows.now()
    note = summary.strip()[:200]
    for ref in dict.fromkeys(r.strip().upper() for r in refs):
        if not REF_RE.match(ref):
            missing.append(ref)
            continue
        t = db.scalar(sa.select(SupportTicket).where(SupportTicket.ref_no == ref))
        if t is None:
            missing.append(ref)
            continue
        dup = db.scalar(
            sa.select(sa.func.count()).where(
                SupportFix.ticket_id == t.id, SupportFix.pr_no.is_(None) if pr_no is None else SupportFix.pr_no == pr_no
            )
        )
        if dup:
            skipped.append(ref)
            continue
        db.add(SupportFix(ticket_id=t.id, summary=note, pr_no=pr_no, deploy_ver=deploy_ver, fixed_at=now))
        if t.kind == "bug" and not t.triage:
            t.triage = "defect"
        _, changed = support.set_stage(db, str(t.id), "closed")
        db.flush()
        if changed:
            support.push_owner(db, str(t.person_id))
        pr = f"PR #{pr_no}" if pr_no else "PR 없음"
        db.add(
            AdminAudit(
                admin_id=None,
                action="ticket_auto_fixed",
                target=ref,
                reason=f"처리 완료 {ref} · {note} · {pr} · 판 {deploy_ver or '-'} · {_kst(now)}"[:500],
                result="ok",
            )
        )
        done.append(ref)
    return {"done": done, "skipped": skipped, "missing": missing}


def fixes_of(db: Session, ticket_id: str) -> list[dict]:
    return [
        {
            "summary": f.summary,
            "pr_no": f.pr_no,
            "deploy_ver": f.deploy_ver,
            "fixed_at": rows.to_json("timestamptz", f.fixed_at),
        }
        for f in db.scalars(
            sa.select(SupportFix).where(SupportFix.ticket_id == ticket_id).order_by(SupportFix.fixed_at)
        )
    ]


# ── ③ 질문 · 답 · 웹 푸시


def _q(q: AutoQuestion) -> dict:
    return {
        "id": str(q.id),
        "ref_no": q.ref_no,
        "title": q.title,
        "detail": q.detail,
        "options": json.loads(q.options),
        "recommended": q.recommended,
        "status": q.status,
        "answer": q.answer,
        "created_at": rows.to_json("timestamptz", q.created_at),
        "answered_at": rows.to_json("timestamptz", q.answered_at) if q.answered_at else None,
    }


def push_all(db: Session) -> int:
    sent = 0
    for sub in db.scalars(sa.select(AdminPushSub)).all():
        r = webpush.send(sub.endpoint)
        if r == "ok":
            sub.last_ok_at = rows.now()
            sent += 1
        elif r == "gone":
            db.delete(sub)
    return sent


def ask(
    db: Session, qkey: str, ref_no: str | None, title: str, detail: str | None, options: list[str], rec: int
) -> dict:
    if not 2 <= len(options) <= 4 or not 0 <= rec < len(options) or (ref_no and not REF_RE.match(ref_no)):
        raise errors.fail(errors.INVALID_REQUEST)
    old = db.scalar(sa.select(AutoQuestion).where(AutoQuestion.qkey == qkey))
    if old is not None:
        return _q(old) | {"pushed": 0}
    q = AutoQuestion(
        qkey=qkey,
        ref_no=ref_no,
        title=title.strip()[:120],
        detail=(detail or "").strip()[:400] or None,
        options=json.dumps([o.strip()[:40] for o in options], ensure_ascii=False),
        recommended=rec,
        status="open",
    )
    db.add(q)
    db.flush()
    return _q(q) | {"pushed": push_all(db)}


def questions(db: Session) -> list[dict]:
    order = sa.case({"open": 0}, value=AutoQuestion.status, else_=1)
    stmt = sa.select(AutoQuestion).order_by(order, AutoQuestion.created_at.desc()).limit(50)
    return [_q(q) for q in db.scalars(stmt)]


def answer(db: Session, qid: str, choice: int, admin_id: str) -> dict:
    q = db.get(AutoQuestion, qid)
    if q is None:
        raise errors.fail(errors.NOT_FOUND)
    opts = json.loads(q.options)
    if not 0 <= choice < len(opts):
        raise errors.fail(errors.INVALID_REQUEST)
    q.status, q.answer, q.answered_by, q.answered_at = "answered", choice, admin_id, rows.now()
    db.flush()
    mailer.send(
        f"{TAG} 답 {q.ref_no or q.qkey} · {choice + 1}번",
        "\n".join(
            [
                f"질문 키: {q.qkey}",
                f"번호: {q.ref_no or '-'}",
                f"질문: {q.title}",
                f"고른 답: {choice + 1}번 {opts[choice]}{' (추천안)' if choice == q.recommended else ''}",
                f"고른 때: {_kst(q.answered_at)}",
            ]
        ),
    )
    return _q(q)


def subscribe(db: Session, admin_id: str, endpoint: str) -> None:
    if not webpush.allowed(endpoint) or len(endpoint) > 600:
        raise errors.fail(errors.INVALID_REQUEST)
    sub = db.scalar(sa.select(AdminPushSub).where(AdminPushSub.endpoint == endpoint))
    if sub is None:
        db.add(AdminPushSub(admin_id=admin_id, endpoint=endpoint))
    else:
        sub.admin_id = admin_id
