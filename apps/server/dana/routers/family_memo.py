"""환자 방 가족 메모 API(/v1/people/{pid}/memos…, 명세 v4.160).

읽고 쓰는 사람 = 환자 본인과 지금 연결된 보호자('대신 적기'가 꺼져 있어도). 아이 폰은 부르지 못한다.
"""

import uuid
from collections.abc import Callable
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, StringConstraints
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import errors, family_memo
from ..access import Actor, bypass, current_actor, require_person
from ..db import get_db
from ..sync import consent_ok

router = APIRouter(prefix="/v1/people/{pid}/memos", tags=["family_memo"])
Topic = Literal["visit", "food", "side", "life", "etc"]
Who = Annotated[Actor, Depends(current_actor)]
Db = Annotated[Session, Depends(get_db)]


def _do[T](actor: Actor, db: Session, pid: uuid.UUID, fn: Callable[[str, str], T], *, writing: bool = False) -> T:
    """fn(환자, 나). writing이면 환자의 동의가 살아 있어야 한다(지우기는 동의와 상관없이 된다)"""
    me, person = require_person(actor), str(pid)
    if actor.is_child_phone or not actor.can_read(person):
        raise errors.fail(errors.FORBIDDEN)
    with bypass(db):
        if writing and not consent_ok(db, person):
            raise errors.fail(errors.MEMO_NO_CONSENT)
        try:
            out = fn(person, me)
            db.commit()
        except IntegrityError:
            # 거의 같은 때 두 번 온 요청: 먼저 온 것이 저장됐으니 한 번 더 부르면 그것을 돌려준다
            db.rollback()
            with bypass(db):
                out = fn(person, me)
                db.commit()
        return out


class MemoIn(BaseModel):
    topic: Topic
    title: Annotated[str, StringConstraints(max_length=family_memo.TITLE_MAX * 2)]
    body: Annotated[str, StringConstraints(max_length=family_memo.BODY_MAX * 2)]


class NewMemoIn(MemoIn):
    id: uuid.UUID  # 폰이 만든 번호. 두 번 눌러도 메모는 하나


class CommentIn(BaseModel):
    id: uuid.UUID
    text: Annotated[str, StringConstraints(max_length=family_memo.COMMENT_MAX * 2)]
    parent: uuid.UUID | None = None


class OnIn(BaseModel):
    on: bool


@router.get("")
def listing(
    pid: uuid.UUID, actor: Who, db: Db, topic: Topic | None = None, skip: int = Query(default=0, ge=0, le=10000)
) -> dict:
    return _do(actor, db, pid, lambda p, me: family_memo.page(db, p, me, topic=topic, skip=skip))


@router.get("/news")
def news(pid: uuid.UUID, actor: Who, db: Db) -> dict:
    return _do(actor, db, pid, lambda p, me: family_memo.news(db, p, me))


@router.put("/read", status_code=204)
def read(pid: uuid.UUID, actor: Who, db: Db) -> None:
    _do(actor, db, pid, lambda p, me: family_memo.read(db, p, me))


@router.post("")
def write(pid: uuid.UUID, body: NewMemoIn, actor: Who, db: Db) -> dict:
    return _do(
        actor,
        db,
        pid,
        lambda p, me: family_memo.write(db, p, me, str(body.id), topic=body.topic, title=body.title, body=body.body),
        writing=True,
    )


@router.get("/{mid}")
def one(pid: uuid.UUID, mid: uuid.UUID, actor: Who, db: Db) -> dict:
    return _do(actor, db, pid, lambda p, me: family_memo.view(db, p, me, str(mid)))


@router.put("/{mid}")
def edit(pid: uuid.UUID, mid: uuid.UUID, body: MemoIn, actor: Who, db: Db) -> dict:
    return _do(
        actor,
        db,
        pid,
        lambda p, me: family_memo.edit(db, p, me, str(mid), topic=body.topic, title=body.title, body=body.body),
        writing=True,
    )


@router.delete("/{mid}", status_code=204)
def remove(pid: uuid.UUID, mid: uuid.UUID, actor: Who, db: Db) -> None:
    _do(actor, db, pid, lambda p, me: family_memo.remove(db, p, me, str(mid)))


@router.post("/{mid}/comments")
def reply(pid: uuid.UUID, mid: uuid.UUID, body: CommentIn, actor: Who, db: Db) -> dict:
    up = str(body.parent) if body.parent else None
    return _do(
        actor,
        db,
        pid,
        lambda p, me: family_memo.reply(db, p, me, str(mid), comment_id=str(body.id), text=body.text, parent=up),
        writing=True,
    )


@router.delete("/{mid}/comments/{cid}")
def drop_reply(pid: uuid.UUID, mid: uuid.UUID, cid: uuid.UUID, actor: Who, db: Db) -> dict:
    return _do(actor, db, pid, lambda p, me: family_memo.drop_reply(db, p, me, str(mid), str(cid)))


@router.put("/{mid}/comments/{cid}/like")
def like(pid: uuid.UUID, mid: uuid.UUID, cid: uuid.UUID, body: OnIn, actor: Who, db: Db) -> dict:
    return _do(actor, db, pid, lambda p, me: family_memo.like(db, p, me, str(mid), str(cid), body.on), writing=True)
