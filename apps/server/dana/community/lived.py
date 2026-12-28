"""먼저 겪은 분께 묻기(SRV-COM-25, FR-COM-032). 2단계부터.

질문은 물은 사람의 말로 방에 올라간다. 같은 모임에서 그 일을 '겪어 본 일'로 켠 사람에게 부탁이 가고,
한 사람에게는 cm_lived_gap_days일에 한 번까지만 간다. 몇 명에게 · 누구에게 갔는지는 물은 사람에게 알리지 않는다.
알림을 누르면 받은 사람의 화면(CMG5a)이 열리고, 답은 그 방에 답글로 올라가 모두가 본다.
넘어가도 물은 사람에게 알리지 않는다.
"""

import json
from datetime import timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import crypto, errors, knobs, rows
from ..models import CmGroup, CmLivedAsk, CmMember, CmMessage, CmProfile, CmRoom
from . import notify, stage
from .people import Who, today

CODES = ("admit", "switch", "back", "special")
FROM_STAGE = 2


def codes_of(db: Session, p: CmProfile) -> list[str]:
    if p.lived is None:
        return []
    raw = crypto.decrypt(crypto.keys_for(db, p.person_id, create=False), "cm_profile", "lived", p.id, p.lived)
    return [c for c in json.loads(raw) if c in CODES]


def set_codes(db: Session, p: CmProfile, codes: list[str]) -> None:
    keep = [c for c in CODES if c in codes]
    p.lived_ask = bool(keep)
    keys = crypto.keys_for(db, p.person_id)
    p.lived = crypto.encrypt(keys, "cm_profile", "lived", p.id, json.dumps(keep)) if keep else None


def require(db: Session, w: Who, code: str) -> None:
    from .daily_card import day_start

    if code not in CODES or stage.now(db) < FROM_STAGE:
        raise errors.fail(errors.INVALID_REQUEST)
    asked = db.scalar(
        sa.select(sa.func.count())
        .select_from(CmMessage)
        .where(CmMessage.person_id == w.person_id, CmMessage.kind == "lived", CmMessage.sent_at >= day_start(today()))
    )
    if (asked or 0) >= knobs.value(db, "cm_lived_daily_max"):
        raise errors.fail(errors.CM_TOO_FAST)


def invite(db: Session, m: CmMessage, group_id: str, code: str) -> int:
    """부탁이 갈 사람을 고른다. 최근에 부탁받은 사람은 건너뛴다"""
    recent = rows.now() - timedelta(days=knobs.value(db, "cm_lived_gap_days"))
    q = (
        sa.select(CmProfile)
        .join(CmMember, CmMember.person_id == CmProfile.person_id)
        .where(
            CmMember.group_id == group_id,
            CmMember.status == "active",
            CmMember.room_id == m.room_id,
            CmProfile.person_id != m.person_id,
            CmProfile.lived_ask.is_(True),
            CmProfile.person_id.not_in(sa.select(CmLivedAsk.person_id).where(CmLivedAsk.sent_at > recent)),
        )
    )
    n = 0
    for p in list(db.scalars(q)):
        if code in codes_of(db, p):
            ask = CmLivedAsk(message_id=m.id, person_id=p.person_id)
            db.add(ask)
            db.flush()
            notify.asked(db, group_id, ask)
            n += 1
    db.flush()
    return n


# ── 부탁을 받은 사람(CMG5a) ──────────────────────────────────────


def _asked(db: Session, w: Who, ask_id: str) -> tuple[CmLivedAsk, CmMessage, CmRoom]:
    """내게 온 부탁. 그새 질문이 지워졌거나 방에서 나갔으면 없는 것과 같다"""
    a = db.get(CmLivedAsk, ask_id)
    m = db.get(CmMessage, a.message_id) if a is not None and a.person_id == w.person_id else None
    r = db.get(CmRoom, m.room_id) if m is not None else None
    if a is None or m is None or r is None or m.deleted_at is not None or m.folded_at is not None:
        raise errors.fail(errors.CM_GONE)
    here = sa.select(CmMember.id).where(CmMember.person_id == w.person_id, CmMember.room_id == r.id)
    if db.scalar(here) is None:
        raise errors.fail(errors.CM_GONE)
    return a, m, r


def look(db: Session, w: Who, ask_id: str) -> dict:
    from . import talk

    a, m, r = _asked(db, w, ask_id)
    g = db.get(CmGroup, r.group_id)
    return {
        "id": a.id,
        "code": m.lived_code,
        "text": talk.text_of(db, m),
        "at": rows.to_json("timestamptz", m.sent_at),
        "group": {"id": r.group_id, "name": g.name if g is not None else ""},
        "status": a.status,
        "gap_days": knobs.value(db, "cm_lived_gap_days"),
    }


def answer(db: Session, w: Who, ask_id: str, *, message_id: str, text: str) -> dict:
    """답 보내기: 그 질문에 답글로 올린다. 두 번 눌러도 하나"""
    from . import talk

    a, m, r = _asked(db, w, ask_id)
    talk.say(db, r.group_id, w, message_id=message_id, text=text, reply_to=m.id)
    a.status = "answered"
    db.flush()
    return {"group": r.group_id}


def skip(db: Session, w: Who, ask_id: str) -> None:
    a = db.get(CmLivedAsk, ask_id)
    if a is not None and a.person_id == w.person_id and a.status == "sent":
        a.status = "skipped"
        db.flush()


def stop(db: Session, w: Who) -> None:
    """부탁 그만 받기 = CM3의 '겪어 본 일'을 끄는 것"""
    p = db.scalar(sa.select(CmProfile).where(CmProfile.person_id == w.person_id))
    if p is not None:
        set_codes(db, p, [])
        db.flush()
