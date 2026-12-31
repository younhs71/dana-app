"""문의함 · 답 · 내부 단계 · 사진(SRV-ADM-07 · 18, 관리자 와이어프레임 v4.2 N7-1 · F2-1, 옛 /admin 이관).

- 목록에는 번호 · 종류 · 분류 · 상태 · 단계 · 담당 · 시각만(내용 없음). 내용 · 사진은 한 문의를 열 때만 서버가 풀어 준다
  (문의 안 공유, 설계안 v4.2 원칙). 열어 본 것도 접속 기록(admin_access_log)에 남긴다.
- 쓰기(답 · 단계 · 담당 · 분류)는 모두 감사(admin_audit)에 이유를 자동으로 채워 남긴다(A4 제안 4).
- 앱 상태는 내부 단계에서 대응표대로 정해지고, 바뀌면 주인 폰에 알림(F-04, 내용 없는 한 줄).
"""

import sqlalchemy as sa
from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import autofix, errors, support, support_files
from ...access import bypass
from ...code_word import Words
from ...community import profile
from ...db import get_db
from ...models import AdminAccessLog, CmGroup, SupportAttachment, SupportTicket
from ...rows import to_json
from .auth import Admin, current_admin, record

router = APIRouter(prefix="/support", include_in_schema=False)

OPEN = ("received", "checking", "answered")
LIMIT = 300


def _row(t: SupportTicket, group: str | None = None) -> dict:
    return {
        "id": str(t.id),
        "ref_no": t.ref_no,
        "kind": t.kind,
        "category": t.category,
        "urgent": support.urgent(t.kind, t.category),
        "status": t.status,
        "stage": t.stage,
        "assignee": t.assignee,
        "triage": t.triage,
        "resolved_by": t.resolved_by,
        "group": group,  # 모임에서 온 물음이면 모임 이름 · 모임에서 쓰는 이름
        "person_id": str(t.person_id),
        "created_at": to_json("timestamptz", t.created_at),
        "updated_at": to_json("timestamptz", t.updated_at),
    }


def _group(db: Session, t: SupportTicket) -> str | None:
    """모임 이름과 모임에서 쓰는 이름. 앱이 보내기 전에 둘 다 전해진다고 알려 준다(CM8q)"""
    if t.cm_group_id is None:
        return None
    name = db.scalar(sa.select(CmGroup.name).where(CmGroup.id == t.cm_group_id))
    me = profile.of(db, str(t.person_id))
    return " · ".join(x for x in (name, profile.read(db, me, "nickname") if me is not None else "") if x)


def _get(db: Session, tid: str) -> SupportTicket:
    t = db.get(SupportTicket, tid)
    if t is None:
        raise errors.fail(errors.SUPPORT_NOT_FOUND)
    return t


def _info(db: Session, info: dict | None) -> dict | None:
    """진단 기록(trail)의 화면 번호 · 표.칸 · 누른 차례에 한글 이름을 붙인다"""
    if not info or not info.get("trail"):
        return info
    words = Words(db)
    return {**info, "trail": [words.trail(e) for e in info["trail"]]}


def _seen(db: Session, admin: Admin, action: str, target: str) -> None:
    db.add(AdminAccessLog(action=action, target=f"{target} {admin.alias}"[:40], ip_hash=None))


@router.get("/tickets")
def tickets(
    kind: str = "",
    status: str = "",
    q: str = Query("", max_length=16),
    admin: Admin = Depends(current_admin),
    db: Session = Depends(get_db),
) -> dict:
    """안 끝난 것 먼저(받음 → 확인 중 → 답함), 그 안에서 새것 먼저. q는 번호 일부(R-1207 등)"""
    order = sa.case({s: i for i, s in enumerate(OPEN)}, value=SupportTicket.status, else_=len(OPEN))
    stmt = sa.select(SupportTicket).order_by(order, SupportTicket.created_at.desc()).limit(LIMIT)
    if kind in ("question", "bug"):
        stmt = stmt.where(SupportTicket.kind == kind)
    if status == "open":
        stmt = stmt.where(SupportTicket.status.in_(OPEN))
    elif status in support.STATUSES:
        stmt = stmt.where(SupportTicket.status == status)
    if q.strip():
        stmt = stmt.where(SupportTicket.ref_no.like(f"%{q.strip().upper()}%"))
    with bypass(db):
        items = [_row(t, _group(db, t)) for t in db.scalars(stmt)]
        waiting = db.scalar(sa.select(sa.func.count()).where(SupportTicket.status == "received")) or 0
    _seen(db, admin, "ticket_list", "")
    db.commit()
    return {"items": items, "waiting": int(waiting)}


@router.get("/tickets/{tid}")
def ticket(tid: str, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    with bypass(db):
        t = _get(db, tid)
        d = support.detail(db, t)
        phones = support.phones(db, tid)
        out = _row(t, _group(db, t)) | {
            "title": d["title"],
            "target_device": d["target_device"],
            "messages": [{**m, "phone": phones.get(m["id"])} for m in d["messages"]],
            "photos": [f["id"] for f in d["files"] if f["mime"] in support.PHOTO_MIMES and not f["purged"]],
            "files": d["files"],
            "device_info": _info(db, d["device_info"]),
            "fixes": autofix.fixes_of(db, str(t.id)),
        }
    _seen(db, admin, "ticket_view", t.ref_no)
    db.commit()
    return out


@router.get("/tickets/{tid}/photos/{aid}")
def photo(tid: str, aid: str, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> Response:
    with bypass(db):
        a = db.get(SupportAttachment, aid)
        if a is None or str(a.ticket_id) != tid:
            raise errors.fail(errors.SUPPORT_NOT_FOUND)
        raw = support_files.read(db, a)
        mime = a.mime
        ref = _get(db, tid).ref_no
    record(db, admin, action="ticket_photo_view", target=ref, reason=f"사진 · 문서 보기 {ref}", ok=True)
    db.commit()
    headers = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
    if mime not in support.PHOTO_MIMES:  # 문서는 관리자 화면 안에서 열지 않고 내려받게
        headers["Content-Disposition"] = f'attachment; filename="{ref}_{aid[:4]}.{support_files.ext_of(mime)}"'
    return Response(raw, media_type=mime, headers=headers)


class ReplyIn(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


@router.post("/tickets/{tid}/reply")
def reply(tid: str, body: ReplyIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """답 보내기: 앱에는 1분 안에 X12b(다음 목록 받기). 주인 폰에 '문의에 답이 왔어요'(내용 없음)"""
    text = body.body.strip()[:2000]
    if not text:
        raise errors.fail(errors.INVALID_REQUEST)
    with bypass(db):
        t = support.operator_reply(db, tid, text)
        db.flush()
        support.push_owner(db, str(t.person_id))
        out = _row(t, _group(db, t))
    record(db, admin, action="ticket_reply", target=t.ref_no, reason=f"답 보냄 {t.ref_no}", ok=True)
    db.commit()
    return out


class StageIn(BaseModel):
    stage: str


@router.post("/tickets/{tid}/stage")
def stage(tid: str, body: StageIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    with bypass(db):
        t, changed = support.set_stage(db, tid, body.stage)
        db.flush()
        if changed:  # F-04: 앱 상태가 바뀔 때마다(확인 중 포함) 주인 폰에 알림
            support.push_owner(db, str(t.person_id))
        out = _row(t, _group(db, t))
    record(db, admin, action="ticket_stage", target=t.ref_no, reason=f"단계 {body.stage} {t.ref_no}", ok=True)
    db.commit()
    return out


class MetaIn(BaseModel):
    assignee: str | None = Field(default=None, max_length=20)
    triage: str | None = None


@router.post("/tickets/{tid}/meta")
def meta(tid: str, body: MetaIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """담당 · 분류. 빈 글이면 비움. 분류를 바꾸면 이미 종료된 오류 신고의 앱 상태(고침/해결됨)도 다시 맞춘다"""
    if body.triage not in (None, "", *support.TRIAGES):
        raise errors.fail(errors.INVALID_REQUEST)
    with bypass(db):
        t = _get(db, tid)
        what = []
        if body.assignee is not None:
            t.assignee = body.assignee.strip() or None
            what.append(f"담당 {t.assignee or '비움'}")
        if body.triage is not None:
            t.triage = body.triage or None
            what.append(f"분류 {t.triage or '비움'}")
            if t.stage == "closed":
                support.set_stage(db, tid, "closed")
        t.updated_at = support.rows.now()
        db.flush()
        out = _row(t, _group(db, t))
    record(
        db,
        admin,
        action="ticket_meta",
        target=t.ref_no,
        reason=f"{' · '.join(what) or '바꿈 없음'} {t.ref_no}",
        ok=True,
    )
    db.commit()
    return out
