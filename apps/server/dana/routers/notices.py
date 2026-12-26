"""공지 · 홈 배너 · 다시 동의(B6). 화면 X17 · X17a · C12 · H1 · X14c."""

from datetime import datetime

from fastapi import APIRouter, Depends, Header
from sqlalchemy.orm import Session

from .. import appver, notices
from ..access import Actor, current_actor
from ..db import get_db
from ..rows import now, to_json

router = APIRouter(prefix="/v1", tags=["notices"])


@router.get("/notices")
def list_notices(
    since: datetime | None = None,
    x_dana_app: str | None = Header(default=None),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """공지 목록. 폰이 받아 두고 연결이 없어도 본다. since 뒤에 바뀐 것만(숨긴 것은 published=false)"""
    items = notices.notices_since(db, actor.person_id, since)
    old = notices.old_app_notice(db, actor.person_id, appver.parse(x_dana_app))
    if old:
        items.insert(0, old)
    unread = sum(1 for x in items if x["published"] and not x["read"])
    return {"items": items, "unread": unread, "server_time": to_json("timestamptz", now())}


@router.post("/notices/{notice_id}/read", status_code=204)
def read_notice(notice_id: str, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> None:
    if actor.person_id:
        notices.mark_read(db, actor.person_id, notice_id)
        db.commit()


@router.get("/home/banners")
def home_banners(_: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """H1 배너 칸(최대 3장). 못 받으면 앱이 칸째 숨긴다"""
    return {"items": notices.banners(db)}


@router.get("/consents/pending")
def pending(actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """X14c: 다시 동의가 필요한 문서 판. 멈춤 규칙은 파일럿 전까지 걸지 않는다(화면 · API만)"""
    return {"items": notices.pending_consents(db, actor.person_id) if actor.person_id else []}
