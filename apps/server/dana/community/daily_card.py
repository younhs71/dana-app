"""오늘의 질문과 그날의 불빛(SRV-COM-24, FR-COM-030).

- 질문: 미리 넣어 둔 것이 나이대마다 하루 하나씩 아침에 올라간다. 남은 것이 없으면 카드가 없다.
- 불빛: 본인이 누를 때만 켜진다. 약 기록을 읽지 않고, 누가 켰는지는 누구에게도(운영자에게도) 보이지 않는다.
  사람 수가 cm_light_show_max보다 적으면 수도 보내지 않는다. 밤 12시(한국)가 지나면 줄을 지운다.
"""

from datetime import date, datetime, time

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import errors, knobs, rows
from ..models import CmLight, CmMessage, CmQuestion, CmRoom
from .people import ADULT, SEOUL, TEEN, today

ASK_HOUR = 8  # 질문이 올라가는 때(한국 시각)


def day_start(day: date) -> datetime:
    return datetime.combine(day, time.min, SEOUL)


def _today(db: Session, band: str) -> CmQuestion | None:
    q = sa.select(CmQuestion).where(
        CmQuestion.age_band == band, CmQuestion.asked_date == today(), CmQuestion.published.is_(True)
    )
    return db.scalar(q)


def question(db: Session, room: CmRoom, band: str, person_id: str) -> dict | None:
    q = _today(db, band)
    if q is None:
        return None
    who = set(
        db.scalars(
            sa.select(CmMessage.person_id).where(
                CmMessage.room_id == room.id, CmMessage.question_id == q.id, CmMessage.deleted_at.is_(None)
            )
        )
    )
    return {"id": q.id, "text": q.body, "answers": len(who), "mine": person_id in who}


def require(db: Session, question_id: str, band: str) -> None:
    q = _today(db, band)
    if q is None or q.id != question_id:
        raise errors.fail(errors.CM_GONE)


def ask_today(db: Session) -> int:
    """정기 작업: 아침이 되면 나이대마다 다음 질문 하나를 오늘 것으로 정한다"""
    if rows.now().astimezone(SEOUL).hour < ASK_HOUR:
        return 0
    n = 0
    for band in (ADULT, TEEN):
        if db.scalar(sa.select(CmQuestion.id).where(CmQuestion.age_band == band, CmQuestion.asked_date == today())):
            continue
        nxt = db.scalar(
            sa.select(CmQuestion)
            .where(CmQuestion.age_band == band, CmQuestion.asked_date.is_(None), CmQuestion.published.is_(True))
            .order_by(CmQuestion.ord, CmQuestion.created_at)
            .limit(1)
        )
        if nxt is not None:
            nxt.asked_date = today()
            n += 1
    db.flush()
    return n


# ── 불빛 ────────────────────────────────────────────────────────


def light(db: Session, room_id: str, person_id: str) -> dict:
    """{mine, count}. count는 정한 사람 수보다 적으면 비운다"""
    here = sa.select(sa.func.count()).select_from(CmLight).where(CmLight.room_id == room_id)
    here = here.where(CmLight.local_date == today())
    n = db.scalar(here) or 0
    mine = bool(db.scalar(here.where(CmLight.person_id == person_id)))
    return {"mine": mine, "count": n if n >= knobs.value(db, "cm_light_show_max") else None}


def set_light(db: Session, room_id: str, person_id: str, on: bool) -> dict:
    db.execute(
        sa.delete(CmLight).where(
            CmLight.person_id == person_id, CmLight.room_id == room_id, CmLight.local_date == today()
        )
    )
    if on:
        # ORM으로 더하면 '만든 사람'이 저절로 채워진다 — 비워 두려고 바로 넣는다
        line = {"person_id": person_id, "room_id": room_id, "local_date": today()}
        db.execute(sa.insert(CmLight).values(**line, created_by=None, updated_by=None))
    db.flush()
    return light(db, room_id, person_id)


def purge(db: Session) -> int:
    return db.execute(sa.delete(CmLight).where(CmLight.local_date < today())).rowcount
