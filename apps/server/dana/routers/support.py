"""도움·문의 (도메인: 도움·문의 SUP, FR-COM-004~008). 화면 X10 · X11 · X11a · X12 · X12a · X12b · X13 · X13a."""

import base64
from datetime import datetime
from typing import Literal, Self

import sqlalchemy as sa
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, model_validator
from sqlalchemy.orm import Session

from .. import errors, knobs, support, support_files
from ..access import Actor, current_actor
from ..db import get_db
from ..deps import current_device
from ..models import Device, SupportAttachment, SupportTicket

router = APIRouter(prefix="/v1", tags=["support"])

UUID = r"^[0-9a-fA-F-]{36}$"


# 진단 기록 글자: 영문 · 숫자 · 시각 기호만(한글 이름 · 메모가 들어오지 않게)
TRAIL_TEXT = r"^[A-Za-z0-9_:.\-+ >=·→?]*$"


class Photo(BaseModel):
    """사진(폰에서 줄인 것) 또는 문서(C13a). 문서의 종류는 서버가 이름과 내용으로 다시 정한다"""

    mime: str = Field(max_length=100)
    data: str  # base64
    name: str | None = Field(default=None, max_length=255)


class TrailEntry(BaseModel):
    """진단 기록 한 줄. 글자 칸은 짧게 자르고 정해진 글자만(이름 · 메모 같은 글이 섞이지 않게)"""

    at: str = Field(max_length=40)
    screen: str = Field(max_length=40, pattern=TRAIL_TEXT)
    what: str = Field(max_length=60, pattern=TRAIL_TEXT)
    row: str | None = Field(default=None, max_length=12, pattern=TRAIL_TEXT)
    from_: str | None = Field(default=None, alias="from", max_length=120, pattern=TRAIL_TEXT)
    to: str | None = Field(default=None, max_length=120, pattern=TRAIL_TEXT)
    via: str | None = Field(default=None, max_length=300, pattern=TRAIL_TEXT)
    web: str | None = Field(default=None, max_length=20, pattern=TRAIL_TEXT)


class DeviceInfo(BaseModel):
    """사용자가 끈 칸은 비워서 온다. 건강 기록 · 약 이름 · 병명 칸은 없다"""

    app_ver: str | None = Field(default=None, max_length=40)
    web_ver: str | None = Field(default=None, max_length=40)
    model: str | None = Field(default=None, max_length=60)
    os: str | None = Field(default=None, max_length=40)
    sent_at: datetime | None = None
    # R-1220-04 진단 기록: 최근 약 시각 · 일정 바뀜(시각 · 칸 · 날짜 · 화면 이름만, 폰이 걸러 보냄)
    trail: list[TrailEntry] | None = Field(default=None, max_length=60)


def _need(body: str, attachments: list[Photo]) -> None:
    """글 없이 붙인 것만도 되지만 둘 다 없으면 안 된다"""
    if not body.strip() and not attachments:
        raise ValueError("내용이 비었음")


class TicketIn(BaseModel):
    id: str = Field(pattern=UUID)
    message_id: str | None = Field(default=None, pattern=UUID)
    kind: Literal["question", "bug"]
    category: str = Field(max_length=20)
    title: str | None = Field(default=None, max_length=support.MAX_TITLE)
    body: str = Field(max_length=knobs.KNOBS["support_body_max"].hi)
    cm_group_id: str | None = Field(default=None, pattern=UUID)  # 모임에서 물을 때(CM8q)
    target_device: Literal["this", "child"] | None = None
    attachments: list[Photo] = Field(default_factory=list)
    device_info: DeviceInfo | None = None

    @model_validator(mode="after")
    def _something(self) -> Self:
        _need(self.body, self.attachments)
        return self


class MessageIn(BaseModel):
    id: str | None = Field(default=None, pattern=UUID)
    body: str = Field(max_length=knobs.KNOBS["support_body_max"].hi)
    attachments: list[Photo] = Field(default_factory=list)
    device_info: DeviceInfo | None = None

    @model_validator(mode="after")
    def _something(self) -> Self:
        _need(self.body, self.attachments)
        return self


class CategoryIn(BaseModel):
    category: str = Field(max_length=20)


class FeedbackIn(BaseModel):
    helpful: bool


@router.get("/faq")
def faq(since: datetime | None = None, _: Device = Depends(current_device), db: Session = Depends(get_db)) -> dict:
    """자주 묻는 질문. 폰이 받아 두고 연결이 없어도 본다. since 뒤에 바뀐 것만(숨긴 것은 published=false로)"""
    support.require_on(db)
    now = support.rows.to_json("timestamptz", support.rows.now())
    return {"items": support.faq_since(db, since), "server_time": now}


@router.post("/faq/{faq_id}/feedback", status_code=204)
def faq_feedback(
    faq_id: str, body: FeedbackIn, _: Device = Depends(current_device), db: Session = Depends(get_db)
) -> None:
    support.require_on(db)
    support.faq_feedback(db, faq_id, body.helpful)
    db.commit()


@router.post("/support/tickets", status_code=201)
def create_ticket(body: TicketIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    support.require_on(db)
    pid = support.require_owner(actor)
    data = body.model_dump(mode="json")
    data["device_info"] = body.device_info.model_dump(by_alias=True) if body.device_info else None
    t = support.create_ticket(db, pid, data)
    db.flush()
    out = support.summary(db, t)  # 커밋 전에(커밋 뒤에는 연결이 바뀌어 RLS 세션 값이 없을 수 있음)
    db.commit()
    if out["status"] == "received" and out["kind"] == "bug":
        support.notify_new(out)
    return out


@router.get("/support/tickets")
def list_tickets(actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """내 것만(RLS로 한 번 더 막음). 답이 와서 아직 안 본 수는 X1 · X10 알약"""
    support.require_on(db)
    pid = support.require_owner(actor)
    items = [
        support.summary(db, t)
        for t in db.scalars(
            sa.select(SupportTicket).where(SupportTicket.person_id == pid).order_by(SupportTicket.updated_at.desc())
        )
    ]
    return {"items": items, "new_answers": sum(1 for x in items if x["new_answer"])}


@router.get("/support/tickets/{tid}")
def read_ticket(tid: str, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    support.require_on(db)
    pid = support.require_owner(actor)
    t = support.get_own(db, pid, tid)
    out = support.detail(db, t)
    t.user_read_at = support.rows.now()
    db.commit()
    return out | {"new_answer": False}


@router.post("/support/tickets/{tid}/messages", status_code=201)
def more(tid: str, body: MessageIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """더 묻기(X12b) · 이어 적기(C13r)"""
    support.require_on(db)
    pid = support.require_owner(actor)
    t = support.get_own(db, pid, tid)
    support.add_more(db, pid, t, body.model_dump(mode="json"))
    db.flush()
    out = support.detail(db, t)
    db.commit()
    return out


@router.post("/support/tickets/{tid}/resolve")
def resolve(tid: str, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """해결됐어요(X12b) — 사용자가 닫는다"""
    support.require_on(db)
    pid = support.require_owner(actor)
    t = support.get_own(db, pid, tid)
    t.status = "resolved"
    t.stage = "closed"
    t.resolved_by = "user"
    t.updated_at = support.rows.now()
    t.user_read_at = t.updated_at
    out = support.summary(db, t)
    db.commit()
    return out


# ── 오류 접수 방(C13, 명세 v4.122)


@router.get("/support/room")
def read_room(actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """내 오류 신고를 말 · 붙인 것 목록 · 고친 내용까지 한 번에"""
    pid = support.require_owner(actor)
    support.require_room(db, pid)
    items = support.room(db, pid)
    db.commit()
    return {"items": items}


@router.post("/support/tickets/{tid}/category")
def set_category(
    tid: str, body: CategoryIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)
) -> dict:
    support.require_on(db)
    pid = support.require_owner(actor)
    t = support.get_own(db, pid, tid)
    now_urgent = support.set_category(db, t, body.category)
    out = support.summary(db, t)
    db.commit()
    if now_urgent:
        support.notify_new(out)
    return out


@router.get("/support/tickets/{tid}/files/{aid}")
def read_file(tid: str, aid: str, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """내가 올린 사진 · 문서 하나"""
    support.require_on(db)
    pid = support.require_owner(actor)
    support.get_own(db, pid, tid)
    a = db.get(SupportAttachment, aid)
    if a is None or str(a.ticket_id) != tid:
        raise errors.fail(errors.SUPPORT_NOT_FOUND)
    return {"mime": a.mime, "data": base64.b64encode(support_files.read(db, a)).decode()}
