"""동기화 (도메인: SYN). 폰 DB ↔ 서버 DB. 규칙은 dana/sync.py."""

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .. import errors, history, idle, sync
from ..access import Actor, current_actor, require_person
from ..db import get_db
from ..deps import current_device
from ..models import Device

router = APIRouter(prefix="/v1/sync", tags=["sync"])


class Change(BaseModel):
    table: str
    op: str = "upsert"  # upsert / delete
    row: dict
    base_version: int | None = None


class PushIn(BaseModel):
    changes: list[Change]


# 사람이 눌러야만 생기는 복용 답(알림의 '먹었어요' 등). 앱 화면을 열지 않아도 다나를 쓴 것이다
_ANSWERS = ("taken", "not_taken", "postponed")


@router.post("/push")
def push(
    body: PushIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    require_person(actor)
    if any(c.table == "dose_occurrence" and c.row.get("status") in _ANSWERS for c in body.changes):
        idle.opened(db, device)
    if len(body.changes) > sync.MAX_PUSH:
        raise errors.fail(errors.SYNC_TOO_MANY)
    return {"results": sync.push(db, actor, [c.model_dump() for c in body.changes])}


@router.get("/pull")
def pull(
    since: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=1000),
    person_id: str | None = None,
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """seq > since. 새로 챙기게 된 사람은 person_id를 주고 since=0으로 한 번 받는다."""
    require_person(actor)
    out = sync.pull(db, actor, since, limit, person_id)
    if person_id is None:  # 새로 챙기게 된 사람만 따로 받는 것은 이 폰의 순번이 아니다
        history.pulled(db, actor.device_id, int(out["next"]))  # A1: 폰이 받아 간 순번(실행 이력 · 동기화 지연)
    return out
