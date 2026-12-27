"""먼저 겪은 분께 묻기(SRV-COM-25, FR-COM-032). 2단계부터.

질문은 물은 사람의 말로 방에 올라간다. 같은 모임에서 그 일을 '겪어 본 일'로 켠 사람에게 부탁이 가고,
한 사람에게는 cm_lived_gap_days일에 한 번까지만 간다. 몇 명에게 · 누구에게 갔는지는 물은 사람에게 알리지 않는다.
부탁 알림(푸시)은 COM-6에서 cm_lived_ask를 읽어 보낸다.
"""

import json
from datetime import timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import crypto, errors, knobs, rows
from ..models import CmLivedAsk, CmMember, CmMessage, CmProfile
from . import stage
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
            db.add(CmLivedAsk(message_id=m.id, person_id=p.person_id))
            n += 1
    db.flush()
    return n
