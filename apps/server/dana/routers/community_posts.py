"""경험 나눔 API(/v1/community/groups/{gid}/posts…, notices). 어느 모임에서 열었는지(gid)로 볼 수 있는 글이 정해진다."""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, StringConstraints

from ..community import notices, posts
from .community_talk import Db, OnIn, Open, SearchIn, _do

router = APIRouter(prefix="/v1/community/groups/{gid}", tags=["community"])
Topic = Literal["med", "side", "visit", "life", "work", "care", "money", "mind"]
Cell = Annotated[str, StringConstraints(max_length=posts.CELL_MAX * 2)]


@router.get("/posts")
def listing(
    gid: uuid.UUID,
    actor: Open,
    db: Db,
    topic: Topic | None = None,
    item: uuid.UUID | None = None,
    skip: int = Query(default=0, ge=0, le=10000),
) -> dict:
    n = str(item) if item else None
    return _do(actor, db, lambda w: posts.page(db, str(gid), w, topic=topic, item=n, skip=skip))


@router.post("/posts/search")
def search(gid: uuid.UUID, body: SearchIn, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: posts.search(db, str(gid), w, body.word))


@router.get("/posts/saved")
def saved(gid: uuid.UUID, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: posts.saved(db, str(gid), w))


class PostIn(BaseModel):
    title: Annotated[str, StringConstraints(max_length=posts.TITLE_MAX * 2)]
    situation: Cell
    tried: Cell
    outcome: Cell
    again: Cell = ""
    topic: Topic
    audience: Literal["all", "patient"] = "all"

    def draft(self) -> posts.Draft:
        return posts.Draft(self.title, {c: getattr(self, c) for c in posts.CELLS}, self.topic, self.audience)


class NewPostIn(PostIn):
    id: uuid.UUID  # 폰이 만든 번호. 두 번 눌러도 글은 하나
    from_message: uuid.UUID | None = None


@router.post("/posts")
def write(gid: uuid.UUID, body: NewPostIn, actor: Open, db: Db) -> dict:
    src = str(body.from_message) if body.from_message else None
    return _do(
        actor,
        db,
        lambda w: posts.write(db, str(gid), w, post_id=str(body.id), draft=body.draft(), from_message=src),
        gid,
    )


@router.get("/posts/{pid}")
def one(gid: uuid.UUID, pid: uuid.UUID, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: posts.view(db, str(gid), w, str(pid)))


@router.put("/posts/{pid}")
def edit(gid: uuid.UUID, pid: uuid.UUID, body: PostIn, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: posts.edit(db, str(gid), w, str(pid), body.draft()), gid)


@router.delete("/posts/{pid}", status_code=204)
def remove(gid: uuid.UUID, pid: uuid.UUID, actor: Open, db: Db) -> None:
    _do(actor, db, lambda w: posts.remove(db, str(gid), w, str(pid)))


@router.put("/posts/{pid}/marks/{code}")
def mark(gid: uuid.UUID, pid: uuid.UUID, code: Literal["helped", "tried"], body: OnIn, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: posts.mark(db, str(gid), w, str(pid), code, body.on))


@router.put("/posts/{pid}/save", status_code=204)
def save(gid: uuid.UUID, pid: uuid.UUID, body: OnIn, actor: Open, db: Db) -> None:
    _do(actor, db, lambda w: posts.save(db, str(gid), w, str(pid), body.on))


@router.put("/posts/{pid}/hide", status_code=204)
def hide(gid: uuid.UUID, pid: uuid.UUID, body: OnIn, actor: Open, db: Db) -> None:
    _do(actor, db, lambda w: posts.hide_writer(db, str(gid), w, str(pid), body.on))


class CommentIn(BaseModel):
    id: uuid.UUID
    text: Annotated[str, StringConstraints(max_length=posts.COMMENT_MAX * 2)]
    parent: uuid.UUID | None = None


@router.post("/posts/{pid}/comments")
def reply(gid: uuid.UUID, pid: uuid.UUID, body: CommentIn, actor: Open, db: Db) -> dict:
    up = str(body.parent) if body.parent else None
    return _do(
        actor,
        db,
        lambda w: posts.reply(db, str(gid), w, str(pid), comment_id=str(body.id), text=body.text, parent=up),
        gid,
    )


@router.delete("/posts/{pid}/comments/{cid}")
def drop_reply(gid: uuid.UUID, pid: uuid.UUID, cid: uuid.UUID, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: posts.drop_reply(db, str(gid), w, str(pid), str(cid)))


@router.put("/posts/{pid}/comments/{cid}/like")
def like(gid: uuid.UUID, pid: uuid.UUID, cid: uuid.UUID, body: OnIn, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: posts.like(db, str(gid), w, str(pid), str(cid), body.on))


@router.get("/notices/{nid}")
def notice(gid: uuid.UUID, nid: uuid.UUID, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: notices.view(db, posts.seat(db, str(gid), w), w, str(nid)))
