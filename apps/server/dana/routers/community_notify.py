"""모임 알림을 누른 뒤(/v1/community/pushes · /v1/community/lived, CMG5a · CMT3)."""

import uuid
from typing import Annotated

from fastapi import APIRouter
from pydantic import BaseModel, StringConstraints

from ..community import lived, notify, talk
from .community_talk import Db, Open, _do

router = APIRouter(prefix="/v1/community", tags=["community"])


@router.get("/pushes/{pid}")
def look(pid: uuid.UUID, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: notify.look(db, w, str(pid)))


@router.get("/lived/{aid}")
def asked(aid: uuid.UUID, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: lived.look(db, w, str(aid)))


class AnswerIn(BaseModel):
    id: uuid.UUID  # 폰이 만든 번호. 두 번 보내도 말은 하나
    text: Annotated[str, StringConstraints(max_length=talk.TEXT_MAX * 2)]


@router.post("/lived/{aid}/answer")
def answer(aid: uuid.UUID, body: AnswerIn, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: lived.answer(db, w, str(aid), message_id=str(body.id), text=body.text))


@router.post("/lived/{aid}/skip", status_code=204)
def skip(aid: uuid.UUID, actor: Open, db: Db) -> None:
    _do(actor, db, lambda w: lived.skip(db, w, str(aid)))


@router.delete("/lived", status_code=204)
def stop(actor: Open, db: Db) -> None:
    _do(actor, db, lambda w: lived.stop(db, w))
