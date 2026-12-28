"""자동 점검(SRV-COM-18, FR-COM-022). **닫아 둔다** — cm_autocheck가 0이면 없는 주소와 같다(404).

켜면 정한 시각(cm_check_choices)이 지난 방마다 지난 점검 뒤의 말을 내주고, 간추린 보고를 받아 살펴보기(CMA2)에 붙인다.
- 내주는 말에는 사람 번호도 모임 이름도 없다. 말한 사람은 그 묶음 안의 차례(1, 2, 3…)로만 나온다.
- 보고에는 이름과 말 원문을 적지 않는다. 살펴볼 말은 번호와 까닭만 받고, 이것으로 막거나 내보내지 않는다.
"""

from datetime import datetime, timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import knobs, rows
from ..models import CmCheck, CmMessage, CmRoom
from . import signals, talk
from .people import SEOUL

MAX_LINES = 500
SUMMARY_MAX = 1000
FIRST_HOURS = 24  # 처음 점검하는 방은 하루치만


def is_on(db: Session) -> bool:
    return bool(knobs.value(db, "cm_autocheck"))


def _slot(db: Session, now: datetime) -> datetime:
    """가장 최근에 지난 점검 시각"""
    local = now.astimezone(SEOUL).replace(minute=0, second=0, microsecond=0)
    hours = knobs.choices(db, "cm_check_choices")
    past = [h for h in hours if h <= local.hour]
    return local.replace(hour=past[-1]) if past else local.replace(hour=hours[-1]) - timedelta(days=1)


def _last(db: Session, room_id: str) -> datetime | None:
    at = db.scalar(sa.select(sa.func.max(CmCheck.to_at)).where(CmCheck.room_id == room_id))
    return None if at is None else rows._aware(at)


def due(db: Session) -> list[dict]:
    """점검할 방과 그 사이의 말. 새 말이 없는 방은 빠진다"""
    now = rows.now()
    slot = _slot(db, now)
    out = []
    for room_id in db.scalars(sa.select(CmRoom.id).where(CmRoom.status != "closed").order_by(CmRoom.id)):
        last = _last(db, room_id)
        if last is not None and last >= slot:
            continue
        since = last or now - timedelta(hours=FIRST_HOURS)
        q = sa.select(CmMessage).where(
            CmMessage.room_id == room_id,
            CmMessage.sent_at > since,
            CmMessage.sent_at <= now,
            CmMessage.kind.in_(("text", "lived")),
            CmMessage.deleted_at.is_(None),
        )
        lines = list(db.scalars(q.order_by(CmMessage.seq).limit(MAX_LINES)))
        if not lines:
            continue
        who: dict[str | None, int] = {}
        out.append(
            {
                "room_id": room_id,
                "from_at": rows.to_json("timestamptz", since),
                # 한 번에 다 못 내주면 나머지는 다음 점검에
                "to_at": rows.to_json("timestamptz", lines[-1].sent_at if len(lines) == MAX_LINES else now),
                "lines": [
                    {"id": m.id, "who": who.setdefault(m.person_id, len(who) + 1), "text": talk.text_of(db, m)}
                    for m in lines
                ],
            }
        )
    return out


def report(
    db: Session, room_id: str, from_at: datetime, to_at: datetime, summary: str, worry: list[dict]
) -> CmCheck | None:
    """보고 받기. 모르는 방이면 None. 그 방의 말이 아닌 번호는 버린다"""
    if db.get(CmRoom, room_id) is None:
        return None
    ids = [x["id"] for x in worry]
    mine = set(db.scalars(sa.select(CmMessage.id).where(CmMessage.room_id == room_id, CmMessage.id.in_(ids))))
    c = CmCheck(
        room_id=room_id,
        from_at=from_at,
        to_at=to_at,
        summary=summary,
        worry=[{"id": x["id"], "reason": x["reason"]} for x in worry if x["id"] in mine],
    )
    db.add(c)
    if c.worry:
        signals.alert(db)
    db.flush()
    return c


def latest(db: Session) -> list[dict]:
    """살펴보기에 붙는 보고: 아직 안 본 것, 새것부터. 닫혀 있으면 없다"""
    if not is_on(db):
        return []
    q = sa.select(CmCheck).where(CmCheck.handled_at.is_(None)).order_by(CmCheck.to_at.desc()).limit(20)
    return [
        {
            "id": c.id,
            "room_id": c.room_id,
            "from": rows.to_json("timestamptz", c.from_at),
            "to": rows.to_json("timestamptz", c.to_at),
            "summary": c.summary,
            "worry": len(c.worry),
        }
        for c in db.scalars(q)
    ]


def purge(db: Session) -> int:
    old = rows.now() - timedelta(days=knobs.value(db, "cm_keep_days"))
    return db.execute(sa.delete(CmCheck).where(CmCheck.to_at < old)).rowcount
