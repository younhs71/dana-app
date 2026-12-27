"""신고 · 내보내기 추천 · 멈춘 사람 API(/v1/community/groups/{gid}/…, CM9p · CM10 · CM11 · CM11b)."""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, StringConstraints

from ..community import guard
from .community_talk import Db, Open, _do

router = APIRouter(prefix="/v1/community/groups/{gid}", tags=["community"])
Reason = Literal["sell", "stop_med", "force_cure", "privacy", "money", "abuse", "flood", "etc"]


class ReportIn(BaseModel):
    kind: Literal["message", "post", "comment", "person", "group"]
    id: uuid.UUID
    reason: Reason


@router.post("/reports")
def report(gid: uuid.UUID, body: ReportIn, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: guard.report(db, str(gid), w, body.kind, str(body.id), body.reason))


class VoteIn(BaseModel):
    person: uuid.UUID  # 모임 소개 번호
    reason: Reason


@router.post("/votes")
def vote(gid: uuid.UUID, body: VoteIn, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: guard.vote(db, str(gid), w, str(body.person), body.reason))


@router.get("/case")
def my_case(gid: uuid.UUID, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: guard.mine(db, str(gid), w))


class StoryIn(BaseModel):
    text: Annotated[str, StringConstraints(max_length=guard.STORY_MAX * 2)]


@router.post("/case/story")
def tell(gid: uuid.UUID, body: StoryIn, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: guard.tell(db, str(gid), w, body.text))
