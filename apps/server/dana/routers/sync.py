"""동기화 (도메인: SYN). 폰 DB ↔ 서버 DB. 규칙은 dana/sync.py."""

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .. import errors, sync
from ..access import Actor, current_actor, require_person
from ..db import get_db

router = APIRouter(prefix="/v1/sync", tags=["sync"])


class Change(BaseModel):
    table: str
    op: str = "upsert"  # upsert / delete
    row: dict
    base_version: int | None = None


class PushIn(BaseModel):
    changes: list[Change]


@router.post("/push")
def push(body: PushIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    require_person(actor)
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
    return sync.pull(db, actor, since, limit, person_id)
