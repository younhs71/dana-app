"""모임 대화 API(/v1/community/groups/{gid}/…). 모두 community_actor를 거친다(routers/community.py와 같은 규칙).

찾는 낱말은 주소가 아니라 본문으로 받는다 — 접속 기록에 남지 않게.
"""

import uuid
from collections.abc import Callable
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy.orm import Session

from .. import errors, knobs
from ..access import Actor, bypass
from ..community import daily_card, people, signals, stickers, talk
from ..community.gate import community_actor
from ..db import get_db

router = APIRouter(prefix="/v1/community", tags=["community"])
Open = Annotated[Actor, Depends(community_actor)]
Db = Annotated[Session, Depends(get_db)]
Text = Annotated[str, StringConstraints(max_length=talk.TEXT_MAX * 2)]


def _do[T](actor: Actor, db: Session, fn: Callable[[people.Who], T], gid: uuid.UUID | None = None) -> T:
    """답을 만든 뒤 저장한다(저장하면 행 보안 값이 지워진다). 걸린 말은 되돌리고, gid가 있으면 몇 번인지만 센다"""
    w = people.who(db, actor)
    try:
        with bypass(db):
            out = fn(w)
            db.flush()
        db.commit()
    except errors.DanaError as e:
        db.rollback()
        signals.drop_alerts(db)
        if e.cm_signal is not None and gid is not None:
            with bypass(db):
                signals.hit_in(db, e.cm_signal, w.person_id, str(gid))
            db.commit()
        raise
    signals.flush_alerts(db)
    return out


@router.get("/stickers")
def tools(_: Open, db: Db, version: str = Query(default="", max_length=16)) -> dict:
    out = stickers.tools(db)
    return {"version": out["version"], "same": True} if version == out["version"] else {**out, "same": False}


@router.get("/groups/{gid}/room")
def room(gid: uuid.UUID, actor: Open, db: Db, since: datetime | None = None) -> dict:
    with knobs.held(db):  # 5초마다 불리는 주소
        return _do(actor, db, lambda w: talk.room_view(db, str(gid), w, since))


@router.get("/groups/{gid}/messages")
def older(gid: uuid.UUID, actor: Open, db: Db, before: int = Query(ge=1)) -> dict:
    def get(w: people.Who) -> dict:
        s, r = talk.reader(db, str(gid), w)
        return talk.page(db, s, r, w, before=before)

    return _do(actor, db, get)


class SayIn(BaseModel):
    id: uuid.UUID  # 폰이 만든 번호. 두 번 보내도 말은 하나
    text: Text = ""
    sticker_id: uuid.UUID | None = None
    reply_to: uuid.UUID | None = None
    question_id: uuid.UUID | None = None
    lived: Literal["admit", "switch", "back", "special"] | None = None


@router.post("/groups/{gid}/messages")
def say(gid: uuid.UUID, body: SayIn, actor: Open, db: Db) -> dict:
    return _do(
        actor,
        db,
        lambda w: talk.say(
            db,
            str(gid),
            w,
            message_id=str(body.id),
            text=body.text,
            sticker_id=str(body.sticker_id) if body.sticker_id else None,
            reply_to=str(body.reply_to) if body.reply_to else None,
            question_id=str(body.question_id) if body.question_id else None,
            lived_code=body.lived,
        ),
        gid,
    )


class EditIn(BaseModel):
    text: Text


@router.patch("/groups/{gid}/messages/{mid}")
def edit(gid: uuid.UUID, mid: uuid.UUID, body: EditIn, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: talk.edit(db, str(gid), w, str(mid), body.text), gid)


@router.delete("/groups/{gid}/messages/{mid}")
def remove(gid: uuid.UUID, mid: uuid.UUID, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: talk.remove(db, str(gid), w, str(mid)))


@router.get("/groups/{gid}/messages/{mid}/around")
def around(gid: uuid.UUID, mid: uuid.UUID, actor: Open, db: Db) -> dict:
    def get(w: people.Who) -> dict:
        s, r = talk.reader(db, str(gid), w)
        return talk.around(db, s, r, w, str(mid))

    return _do(actor, db, get)


class ReactIn(BaseModel):
    code: Literal["feel", "pat", "sad", "thanks", "cheer"] | None = None


@router.put("/groups/{gid}/messages/{mid}/reaction")
def react(gid: uuid.UUID, mid: uuid.UUID, body: ReactIn, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: talk.react(db, str(gid), w, str(mid), body.code))


@router.get("/groups/{gid}/messages/{mid}/reactions")
def reacted(gid: uuid.UUID, mid: uuid.UUID, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: talk.reacted(db, str(gid), w, str(mid)))


class OnIn(BaseModel):
    on: bool


@router.put("/groups/{gid}/messages/{mid}/save", status_code=204)
def save(gid: uuid.UUID, mid: uuid.UUID, body: OnIn, actor: Open, db: Db) -> None:
    _do(actor, db, lambda w: talk.save(db, str(gid), w, str(mid), body.on))


@router.get("/groups/{gid}/saved")
def saved(gid: uuid.UUID, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: talk.saved(db, str(gid), w))


class SearchIn(BaseModel):
    word: str = Field(min_length=2, max_length=40)
    all: bool = False


@router.post("/groups/{gid}/search")
def search(gid: uuid.UUID, body: SearchIn, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: talk.search(db, str(gid), w, body.word, body.all))


@router.post("/groups/{gid}/messages/{mid}/ask", status_code=204)
def ask_post(gid: uuid.UUID, mid: uuid.UUID, actor: Open, db: Db) -> None:
    _do(actor, db, lambda w: talk.ask_post(db, str(gid), w, str(mid)))


@router.post("/groups/{gid}/messages/{mid}/ask/decline", status_code=204)
def decline(gid: uuid.UUID, mid: uuid.UUID, actor: Open, db: Db) -> None:
    def close(w: people.Who) -> None:
        talk.reader(db, str(gid), w)
        talk.answer_ask(db, w, str(mid), "declined")

    _do(actor, db, close)


@router.get("/groups/{gid}/people")
def members(gid: uuid.UUID, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: talk.members(db, talk.seat(db, str(gid), w), w))


@router.get("/groups/{gid}/people/{ref}")
def person(gid: uuid.UUID, ref: uuid.UUID, actor: Open, db: Db) -> dict:
    return _do(actor, db, lambda w: talk.person(db, talk.seat(db, str(gid), w), w, str(ref)))


@router.put("/groups/{gid}/people/{ref}/hide", status_code=204)
def hide(gid: uuid.UUID, ref: uuid.UUID, body: OnIn, actor: Open, db: Db) -> None:
    _do(actor, db, lambda w: talk.hide(db, talk.seat(db, str(gid), w), w, str(ref), body.on))


@router.put("/groups/{gid}/notify", status_code=204)
def notify(gid: uuid.UUID, body: OnIn, actor: Open, db: Db) -> None:
    def put(w: people.Who) -> None:
        talk.seat(db, str(gid), w).member.notify = body.on

    _do(actor, db, put)


@router.put("/groups/{gid}/light")
def light(gid: uuid.UUID, body: OnIn, actor: Open, db: Db) -> dict:
    def put(w: people.Who) -> dict:
        _, r = talk.reader(db, str(gid), w)
        return daily_card.set_light(db, r.id, w.person_id, body.on)

    return _do(actor, db, put)
