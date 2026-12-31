"""도움·문의(FR-COM-004~008, B4 v0.82 X10~X13a).

- 문의(question) · 오류 신고(bug)는 운영팀과 1:1. 주인(이 폰의 사람)만 본다 — 가족도 못 봄(RLS: person_id = dana.me).
- 제목 · 내용 · 사진은 주인의 키로 암호화한다(운영자 웹은 서버가 풀어 보여 줌).
- 오류 접수 방(명세 v4.122, C13): 신고를 대화처럼 한곳에서. 붙인 사진 · 문서는 support_files.
- 자동 정보는 앱 판 · 화면 판 · 기종 · OS · 보낸 시각만. 건강 기록 · 약 이름 · 병명 칸은 없다.
- 1년 뒤(purge_at) 첨부까지 지운다(주기 작업). 사람을 지우면(30일 뒤 파기) 그 사람 것도 함께.
- 원격 스위치 support: 꺼져 있으면 API가 없는 것처럼(SUP0001). 동의 문구(Q-43) 결정 전까지 가족용 켬 · 파일럿 끔.
"""

import contextlib
import json
import uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import crypto, errors, history, knobs, rows
from .access import Actor, bypass
from .models import (
    AppPolicy,
    FaqFeedback,
    FaqItem,
    SupportAttachment,
    SupportDeviceInfo,
    SupportFix,
    SupportMessage,
    SupportTicket,
)

# bot_time: 대화방 여남이 말풍선에도 보낸 시각을 보임(12/20 당분간 켬, 시험하다 끌 수 있음)
# elder_ui: 어르신 화면(MVP2) 전체. 두 폰 시험이 끝날 때까지 끔. 시험 가구는 꺼져 있어도 켜짐(switches_for)
# place_pick: 아픈 곳 고르기(명세 v4.110). 희성님이 켤 때까지 끔. 시험 가구는 켜짐
# report_room: 대화 목록의 '오류 접수' 방(명세 v4.122). 시험 가구에서 확인한 뒤 켬
DEFAULT_SWITCHES: dict[str, bool] = {
    "support": True,
    "bot_time": True,
    "elder_ui": False,
    "place_pick": False,
    "report_room": False,
}
TEST_FIRST = ("elder_ui", "place_pick", "report_room")
SEOUL = ZoneInfo("Asia/Seoul")


def _new_id() -> str:
    return str(uuid.uuid4())


ROOM_MAX = 30  # 방에 한 번에 보이는 접수 수
PHONE_COLS = ("app_ver", "web_ver", "model", "os")
KEEP = timedelta(days=365)  # 기본값(설정 support_keep_days) — 문의를 받을 때 지울 날짜를 줄에 적어 둔다
MAX_BODY = 1000  # 기본값(설정 support_body_max) — 받는 쪽 검사는 knobs 값
MAX_TITLE = 60
MAX_PHOTOS = 3  # 기본값(설정 support_photo_max)
MAX_PHOTO_BYTES = 2 * 1024 * 1024  # 기본값(설정 support_photo_mb)
PHOTO_MIMES = ("image/jpeg", "image/png", "image/webp")

# B4 v0.82 X12a · X13 · X11 분류
QUESTION_CATS = ("use", "alarm", "family", "child", "privacy", "other")
# 모임에서 온 물음(CM8q): 올리기 어려운 이야기 / 자료가 틀렸어요 / 처분을 다시 봐 주세요 / 그 밖에
COMMUNITY_CATS = ("cm_hard", "cm_wrong", "cm_review", "other")
BUG_CATS = ("alarm", "record", "family", "screen", "other")
FAQ_CATS = ("start", "alarm", "record", "family", "child", "privacy")
# 운영자에게 바로 알리는 신고 분류(NFR-REL-003)
URGENT_BUG = ("alarm", "record")
STATUSES = ("received", "checking", "answered", "fixed", "resolved")
# 관리자 내부 단계(관리자 웹 N7-1 · F2-1, DB-ADM-06). 앱에는 단계가 아니라 상태(STATUSES)만 보인다
STAGES = ("received", "triage", "assign", "action", "deploy", "retest", "answered", "closed")
TRIAGES = ("ops", "defect", "improve")  # 운영 문의 · 결함(요구사항과 다름) · MVP 이후 개선


def status_for(stage: str, kind: str, triage: str | None) -> str:
    """내부 단계 → 앱 상태(N7-1 대응표). 종료는 결함으로 분류한 오류 신고면 '고침', 그 밖은 '해결됨'"""
    if stage == "received":
        return "received"
    if stage == "answered":
        return "answered"
    if stage == "closed":
        return "fixed" if kind == "bug" and triage == "defect" else "resolved"
    return "checking"


# ── 원격 스위치


def switches(db: Session) -> dict[str, bool]:
    policy = db.get(AppPolicy, 1)
    out = dict(DEFAULT_SWITCHES)
    if policy is not None and policy.switches:
        with contextlib.suppress(ValueError, AttributeError):
            out.update({k: bool(v) for k, v in json.loads(policy.switches).items()})
    return out


def switches_for(db: Session, person_id: str | None) -> dict[str, bool]:
    """이 사람의 폰이 받을 스위치: 어르신 화면 · 아픈 곳 고르기 · 병 고르기 · 모임은 시험 가구에서 먼저 써 본다"""
    from . import knobs
    from .ocrfix import is_test_person

    test = person_id is not None and is_test_person(db, person_id)
    out = switches(db)
    out.update({k: out[k] or test for k in TEST_FIRST})
    # 아래 둘은 앱 정책이 아니라 모임 설정(관리자 CMA8)에서 온다
    out["cond_pick"] = bool(knobs.value(db, "cm_pick_open")) or test
    out["community"] = bool(knobs.value(db, "cm_open")) or test
    return out


def set_switches(db: Session, change: dict[str, bool]) -> dict[str, bool]:
    policy = db.get(AppPolicy, 1)
    if policy is None:
        policy = AppPolicy(id=1, min_native=1, web_mode="AUTO")
        db.add(policy)
    cur = switches(db)
    cur.update({k: bool(v) for k, v in change.items()})
    policy.switches = json.dumps(cur, sort_keys=True)
    return cur


def require_on(db: Session) -> None:
    if not switches(db).get("support"):
        raise errors.fail(errors.SUPPORT_OFF)


def require_room(db: Session, pid: str) -> None:
    require_on(db)
    if not switches_for(db, pid)["report_room"]:
        raise errors.fail(errors.SUPPORT_OFF)


def require_owner(actor: Actor) -> str:
    """아이 폰에는 진입점이 없다(FR-COM-007). 사람이 있는 보호자 · 본인 폰만"""
    if actor.is_child_phone:
        raise errors.fail(errors.FORBIDDEN)
    if not actor.person_id:
        raise errors.fail(errors.NO_PERSON)
    return actor.person_id


# ── 암호화


def _enc(db: Session, pid: str, table: str, col: str, row_id: str, value: str) -> bytes:
    return crypto.encrypt(crypto.keys_for(db, pid), table, col, row_id, value)


def _dec(db: Session, pid: str, table: str, col: str, row_id: str, blob: bytes | None) -> str:
    if blob is None:
        return ""
    return crypto.decrypt(crypto.keys_for(db, pid), table, col, row_id, bytes(blob))


# ── 접수 번호: R-MMDD-nn(신고) · Q-MMDD-nn(문의). 그날 그 종류의 몇 번째(모든 사람 기준이라 bypass로 셈)


def _ref_no(db: Session, kind: str, now: datetime) -> str:
    head = ("R" if kind == "bug" else "Q") + rows._aware(now).astimezone(SEOUL).strftime("-%m%d-")
    with bypass(db):
        n = db.scalar(sa.select(sa.func.count()).where(SupportTicket.ref_no.like(head + "%"))) or 0
    return f"{head}{n + 1:02d}"


def check_body(db: Session, body: str) -> None:
    """글 길이 한도(설정 support_body_max). 받는 칸은 가장 큰 값까지 열어 두고 여기서 지금 값으로 막는다"""
    if len(body) > knobs.value(db, "support_body_max"):
        raise errors.fail(errors.SUPPORT_BODY, db=db)


def _require_group(db: Session, pid: str, group_id: str) -> None:
    """들어가 본 적 있는 모임만 붙일 수 있다(내보내진 사람도 물을 수 있게 상태는 안 본다).
    또래 모임에 들어간 것을 알림으로 받은 보호자도 그 모임을 붙일 수 있다(CMT3)"""
    from .models import CmMember, CmPush

    with bypass(db):
        mine = db.scalar(sa.select(CmMember.id).where(CmMember.group_id == group_id, CmMember.person_id == pid))
        told = sa.select(CmPush.id).where(
            CmPush.group_id == group_id, CmPush.person_id == pid, CmPush.kind == "peer", CmPush.sent_at.is_not(None)
        )
        mine = mine or db.scalar(told)
    if mine is None:
        raise errors.fail(errors.CM_NOT_MEMBER)


def create_ticket(db: Session, pid: str, data: dict) -> SupportTicket:
    """새 문의 · 신고. 같은 id가 다시 오면(폰 보낼 줄 재시도) 있는 것을 돌려준다"""
    tid = data["id"]
    # 남의 id인지는 RLS가 숨기므로 주인만 bypass로 확인한다(내용은 읽지 않음)
    with bypass(db):
        owner = db.scalar(sa.select(SupportTicket.person_id).where(SupportTicket.id == tid))
    if owner is not None:
        if str(owner) != pid:
            raise errors.fail(errors.FORBIDDEN)
        return get_own(db, pid, tid)
    check_body(db, data["body"])
    kind, cat = data["kind"], data["category"]
    group_id = data.get("cm_group_id")
    cats: tuple[str, ...]
    if group_id is not None:
        _require_group(db, pid, group_id)
        cats = COMMUNITY_CATS if kind == "question" else ()
    else:
        cats = BUG_CATS if kind == "bug" else QUESTION_CATS
    if cat not in cats:
        raise errors.fail(errors.INVALID_REQUEST)
    from . import support_files  # 순환 import 피하려 안에서

    files = support_files.check(db, kind, data.get("attachments") or [])
    now = rows.now()
    t = SupportTicket(
        id=tid,
        person_id=pid,
        kind=kind,
        category=cat,
        status="received",
        target_device=data.get("target_device") if kind == "bug" else None,
        ref_no=_ref_no(db, kind, now),
        created_at=now,
        updated_at=now,
        purge_at=now + timedelta(days=knobs.value(db, "support_keep_days")),
        cm_group_id=group_id,
    )
    title = (data.get("title") or "").strip()
    if title:
        t.title = _enc(db, pid, "support_ticket", "title", tid, title)
    db.add(t)
    db.flush()
    info = data.get("device_info") if kind == "bug" else None
    m = add_message(db, pid, t, "user", data["body"], data.get("message_id"), now, info)
    db.flush()
    support_files.store(db, pid, tid, str(m.id), files, now)
    if info:
        db.add(
            SupportDeviceInfo(
                ticket_id=tid,
                person_id=pid,
                app_ver=info.get("app_ver"),
                web_ver=info.get("web_ver"),
                model=info.get("model"),
                os=info.get("os"),
                sent_at=info.get("sent_at"),
                trail=json.dumps(info["trail"], ensure_ascii=False) if info.get("trail") else None,
            )
        )
    return t


def add_message(
    db: Session,
    pid: str,
    t: SupportTicket,
    author: str,
    body: str,
    message_id: str | None = None,
    now: datetime | None = None,
    phone: dict | None = None,
) -> SupportMessage:
    now = now or rows.now()
    mid = message_id or _new_id()
    with bypass(db):
        owner = db.scalar(sa.select(SupportMessage.person_id).where(SupportMessage.id == mid))
    if owner is not None:  # 같은 줄 재시도(남의 줄 id면 막음)
        if str(owner) != pid:
            raise errors.fail(errors.FORBIDDEN)
        return db.get(SupportMessage, mid)  # type: ignore[return-value]
    m = SupportMessage(
        id=mid,
        ticket_id=t.id,
        person_id=pid,
        author=author,
        body=_enc(db, pid, "support_message", "body", mid, body.strip()),
        created_at=now,
        **{k: (phone or {}).get(k) for k in PHONE_COLS},
    )
    db.add(m)
    t.updated_at = now
    if author == "operator":
        t.answered_at = now
        if t.status in ("received", "checking"):
            t.status = "answered"
            t.stage = "answered"
    elif t.status in ("answered", "fixed", "resolved"):
        # 더 묻기: 다시 받음으로(운영자가 다시 봄)
        t.status = "received"
        t.stage = "received"
    return m


def add_more(db: Session, pid: str, t: SupportTicket, data: dict) -> None:
    """이어 적기(X12b '더 묻기' · C13). 같은 글이 다시 오면(폰 재시도) 붙인 것도 다시 넣지 않는다"""
    from . import support_files

    check_body(db, data["body"])
    mid = data.get("id") or _new_id()
    if db.get(SupportMessage, mid) is not None:
        return
    files = support_files.check(db, t.kind, data.get("attachments") or [])
    now = rows.now()
    m = add_message(db, pid, t, "user", data["body"], mid, now, data.get("device_info"))
    db.flush()
    support_files.store(db, pid, str(t.id), str(m.id), files, now)


def set_category(db: Session, t: SupportTicket, category: str) -> bool:
    """C13b 칩. 바로 확인할 분류로 새로 바뀌었으면 True"""
    if t.kind != "bug" or category not in BUG_CATS:
        raise errors.fail(errors.INVALID_REQUEST)
    was = urgent(t.kind, t.category)
    t.category = category
    t.updated_at = rows.now()
    return urgent(t.kind, category) and not was


def room(db: Session, pid: str) -> list[dict]:
    """C13: 내 오류 신고(방 · 신고 화면 모두), 오래된 것부터 최근 ROOM_MAX건. 연 것으로 친다(새 답 0)"""
    q = (
        sa.select(SupportTicket)
        .where(SupportTicket.person_id == pid, SupportTicket.kind == "bug")
        .order_by(SupportTicket.created_at.desc())
        .limit(ROOM_MAX)
    )
    out = []
    for t in reversed(db.scalars(q).all()):
        d = detail(db, t)
        if d["new_answer"]:
            t.user_read_at = rows.now()
        out.append(d)
    return out


def get_own(db: Session, pid: str, tid: str) -> SupportTicket:
    t = db.get(SupportTicket, tid)
    if t is None or str(t.person_id) != pid:
        raise errors.fail(errors.SUPPORT_NOT_FOUND)
    return t


def summary(db: Session, t: SupportTicket) -> dict:
    # 고친 소식도 새 답이다(C7 '오류 접수' 줄의 안 읽은 수)
    fixed = db.scalar(sa.select(sa.func.max(SupportFix.fixed_at)).where(SupportFix.ticket_id == t.id))
    told = [rows._aware(x) for x in (t.answered_at, fixed) if x is not None]
    new_answer = bool(told) and (t.user_read_at is None or rows._aware(t.user_read_at) < max(told))
    return {
        "id": str(t.id),
        "kind": t.kind,
        "category": t.category,
        "title": _dec(db, str(t.person_id), "support_ticket", "title", str(t.id), t.title),
        "status": t.status,
        "resolved_by": t.resolved_by,
        "fixed": fixed is not None,
        "target_device": t.target_device,
        "ref_no": t.ref_no,
        "created_at": rows.to_json("timestamptz", t.created_at),
        "updated_at": rows.to_json("timestamptz", t.updated_at),
        "new_answer": bool(new_answer and t.status != "resolved"),
    }


def detail(db: Session, t: SupportTicket) -> dict:
    pid = str(t.person_id)
    msgs = db.scalars(
        sa.select(SupportMessage).where(SupportMessage.ticket_id == t.id).order_by(SupportMessage.created_at)
    ).all()
    from . import support_files

    files = support_files.listing(db, str(t.id))
    info = db.get(SupportDeviceInfo, t.id)
    from . import autofix  # 순환 import 피하려 안에서

    return summary(db, t) | {
        # 처리 완료 기록(내용 한 줄 · 일시 · 배포 판). PR 번호는 사용자에게 안 보임
        "fixes": [
            {"summary": f["summary"], "fixed_at": f["fixed_at"], "deploy_ver": f["deploy_ver"]}
            for f in autofix.fixes_of(db, str(t.id))
        ],
        "messages": [
            {
                "id": str(m.id),
                "author": m.author,
                "body": _dec(db, pid, "support_message", "body", str(m.id), m.body),
                "created_at": rows.to_json("timestamptz", m.created_at),
            }
            for m in msgs
        ],
        "photos": sum(1 for f in files if f["mime"] in PHOTO_MIMES),
        "files": files,
        "device_info": None
        if info is None
        else {
            "app_ver": info.app_ver,
            "web_ver": info.web_ver,
            "model": info.model,
            "os": info.os,
            "sent_at": rows.to_json("timestamptz", info.sent_at) if info.sent_at else None,
            "trail": json.loads(info.trail) if info.trail else [],
        },
    }


def phones(db: Session, tid: str) -> dict[str, dict]:
    """글마다 보낸 때의 폰(관리자 화면 · 자동 처리 메일). 0083 전 글은 없음"""
    cols = [getattr(SupportMessage, c) for c in PHONE_COLS]
    out = {}
    for mid, *vals in db.execute(sa.select(SupportMessage.id, *cols).where(SupportMessage.ticket_id == tid)):
        if any(vals):
            out[str(mid)] = dict(zip(PHONE_COLS, vals, strict=True))
    return out


def _delete_tickets(db: Session, where: sa.ColumnElement[bool]) -> int:
    ids = [str(x) for x in db.scalars(sa.select(SupportTicket.id).where(where))]
    if not ids:
        return 0
    for model in (SupportAttachment, SupportMessage, SupportDeviceInfo, SupportFix):
        db.execute(sa.delete(model).where(model.ticket_id.in_(ids)))
    db.execute(sa.delete(SupportTicket).where(SupportTicket.id.in_(ids)))
    return len(ids)


def purge(db: Session, now: datetime | None = None) -> int:
    """주기 작업(bypass 안에서): 1년 지난 문의 · 신고와 첨부를 지운다(FR-COM-008)"""
    return _delete_tickets(db, SupportTicket.purge_at <= (now or rows.now()))


def purge_person(db: Session, pid: str) -> int:
    """사람을 파기할 때(모든 기록 지우기 + 30일) 그 사람의 문의 · 신고도 함께"""
    return _delete_tickets(db, SupportTicket.person_id == pid)


# ── 자주 묻는 질문


def faq_since(db: Session, since: datetime | None) -> list[dict]:
    # since가 있으면 숨긴 것도 보낸다(폰이 지우게), 처음 받을 때는 보이는 것만
    q = sa.select(FaqItem)
    q = q.where(FaqItem.updated_at > since) if since is not None else q.where(FaqItem.published.is_(True))
    return [
        {
            "id": f.id,
            "category": f.category,
            "question": f.question,
            "answer": f.answer,
            "order": f.ord,
            "published": bool(f.published),
            "updated_at": rows.to_json("timestamptz", f.updated_at),
        }
        for f in db.scalars(q.order_by(FaqItem.category, FaqItem.ord))
    ]


def faq_feedback(db: Session, faq_id: str, helpful: bool) -> None:
    if db.get(FaqItem, faq_id) is None:
        raise errors.fail(errors.SUPPORT_NOT_FOUND)
    db.add(FaqFeedback(id=_new_id(), faq_id=faq_id, helpful=helpful, created_at=rows.now()))


# ── 운영자(FR-COM-008): 알림 메일 · 답 · 상태 · 답 알림(푸시)

CAT_WORD = {
    "use": "쓰는 법",
    "alarm": "약 알림",
    "record": "기록",
    "family": "가족 연결",
    "child": "아이 폰",
    "privacy": "개인정보",
    "screen": "화면",
    "other": "그 밖",
    "start": "시작하기",
}


def _line(ref_no: str, kind: str, category: str, created_at: datetime) -> str:
    """메일 한 줄: 접수 번호 · 종류 · 분류 · 시각만(내용 · 이름 없음)"""
    when = rows._aware(created_at).astimezone(SEOUL).strftime("%m/%d %H:%M")
    word = "오류 신고" if kind == "bug" else "문의"
    return f"{ref_no} · {word} · {CAT_WORD.get(category, category)} · {when}"


def urgent(kind: str, category: str) -> bool:
    return kind == "bug" and category in URGENT_BUG


def notify_new(summary_: dict) -> bool:
    """'약 알림' · '기록' 오류 신고는 바로 메일(NFR-REL-003). 그 밖은 하루 한 번 묶음. summary()로 만든 값을 받는다"""
    from . import mailer

    if not urgent(summary_["kind"], summary_["category"]):
        return False
    made = datetime.fromisoformat(str(summary_["created_at"]).replace("Z", "+00:00"))
    line = _line(summary_["ref_no"], summary_["kind"], summary_["category"], made)
    return mailer.send(f"[다나] 바로 확인: {summary_['ref_no']}", line + "\n\n내용은 운영자 웹에서 보세요.")


def digest(db: Session, now: datetime | None = None) -> int:
    """주기 작업(bypass 안에서): 하루 한 번(9시 뒤) 지난 묶음 뒤에 새로 온 문의 · 신고(바로 알린 것 빼고)를 한 통으로"""
    from . import mailer

    now = now or rows.now()
    local = rows._aware(now).astimezone(SEOUL)
    policy = db.get(AppPolicy, 1)
    if policy is None:
        policy = AppPolicy(id=1, min_native=1, web_mode="AUTO")
        db.add(policy)
    last = rows._aware(policy.support_digest_at) if policy.support_digest_at else None
    if local.hour < 9 or (last is not None and last.astimezone(SEOUL).date() == local.date()):
        return 0
    q = sa.select(SupportTicket).order_by(SupportTicket.created_at)
    if last is not None:
        q = q.where(SupportTicket.created_at > last)
    items = [t for t in db.scalars(q) if not urgent(t.kind, t.category)]
    policy.support_digest_at = now
    if not items:
        return 0
    lines = "\n".join(_line(t.ref_no, t.kind, t.category, t.created_at) for t in items)
    mailer.send(f"[다나] 도움·문의 {len(items)}건", lines + "\n\n내용은 운영자 웹에서 보세요.")
    return len(items)


def push_owner(db: Session, pid: str) -> int:
    """'문의에 답이 왔어요' 신호. 잠금 화면 · 알림 본문에 문의 내용은 없다(폰이 정해진 한 줄만)"""
    from . import push
    from .models import Device

    fcm = push.tester()
    if fcm is None:
        return 0
    sent = 0
    for dev in db.query(Device).filter(
        Device.person_id == pid, Device.push_token.is_not(None), Device.revoked_at.is_(None)
    ):
        try:
            keys = crypto.keys_for(db, pid, create=False)
            token = crypto.decrypt(keys, "device", "push_token", str(dev.id), bytes(dev.push_token or b""))
        except Exception:  # noqa: BLE001, S112 — 키가 없으면(파기됨) 보내지 않는다
            continue
        ok, reason = fcm.try_send(token, "support")
        sent += 1 if ok else 0
        history.push_logged(db, str(dev.id), "support", ok, reason)  # A1
    return sent


def operator_reply(db: Session, tid: str, body: str) -> SupportTicket:
    """운영자 답(bypass 안에서). 답이 오면 주인 폰에 알림"""
    t = db.get(SupportTicket, tid)
    if t is None:
        raise errors.fail(errors.SUPPORT_NOT_FOUND)
    add_message(db, str(t.person_id), t, "operator", body)
    return t


def set_status(db: Session, tid: str, status: str) -> SupportTicket:
    if status not in STATUSES:
        raise errors.fail(errors.INVALID_REQUEST)
    t = db.get(SupportTicket, tid)
    if t is None:
        raise errors.fail(errors.SUPPORT_NOT_FOUND)
    t.status = status
    t.updated_at = rows.now()
    if status in ("answered", "fixed"):
        t.answered_at = t.updated_at
    if status == "resolved":
        t.resolved_by = "operator"  # F-04: 운영자가 해결로 바꿈(사용자가 닫으면 'user')
    return t


def set_stage(db: Session, tid: str, stage: str) -> tuple[SupportTicket, bool]:
    """관리자 내부 단계를 바꾸고 앱 상태를 대응표대로 맞춘다. (문의, 앱 상태가 바뀌었나)"""
    if stage not in STAGES:
        raise errors.fail(errors.INVALID_REQUEST)
    t = db.get(SupportTicket, tid)
    if t is None:
        raise errors.fail(errors.SUPPORT_NOT_FOUND)
    before = t.status
    t.stage = stage
    after = status_for(stage, t.kind, t.triage)
    if after != before:
        set_status(db, tid, after)
    else:
        t.updated_at = rows.now()
    return t, after != before
