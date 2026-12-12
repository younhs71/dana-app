"""서버 쪽 회차 계산 — 폰 DosePlanner·화면 planner.ts와 같은 규칙(D2·R6·R7). 보호자 알림(S7)이 쓴다."""

import uuid
from dataclasses import dataclass
from datetime import date, datetime, time
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import schema_spec as spec
from .schema import TABLES

DEFAULT_LIFE_TIME = {"morning": time(8, 0), "lunch": time(12, 30), "dinner": time(19, 0), "bedtime": time(22, 0)}
_NS = uuid.UUID(spec.DOSE_NAMESPACE)


@dataclass(frozen=True)
class Planned:
    id: str
    schedule_id: str
    bundle_id: str
    slot: str | None
    at: datetime  # 그 사람 시간대의 예정 시각(aware)


def plan(db: Session, person_id: str, day: date, tz: ZoneInfo) -> list[Planned]:
    s, b, lt = TABLES["dose_schedule"], TABLES["med_bundle"], TABLES["life_time"]
    weekend = day.weekday() >= 5  # 토·일은 주말 시각이 있으면 그것(MR1, 12/5 팀장)
    life = {
        r.slot: (r.weekend_time if weekend and r.weekend_time else r.at_time)
        for r in db.execute(sa.select(lt).where(lt.c.person_id == person_id, lt.c.deleted_at.is_(None)))
    }
    rows = db.execute(
        sa.select(s)
        .join(b, b.c.id == s.c.bundle_id)
        .where(
            s.c.person_id == person_id,
            s.c.deleted_at.is_(None),
            b.c.deleted_at.is_(None),
            b.c.status == "active",
            s.c.starts_date <= day,
            sa.or_(s.c.ends_date.is_(None), s.c.ends_date >= day),
        )
    ).all()
    # 알림 쉬기(M10): 그날을 덮는 쉬기 줄. bundle_id가 없으면 모든 약
    mp = TABLES["med_pause"]
    paused = {
        (str(r.bundle_id) if r.bundle_id else None)
        for r in db.execute(
            sa.select(mp.c.bundle_id).where(
                mp.c.person_id == person_id, mp.c.deleted_at.is_(None), mp.c.starts_date <= day, mp.c.ends_date >= day
            )
        )
    }
    out = []
    for r in rows:
        if None in paused or str(r.bundle_id) in paused:
            continue
        at = r.fixed_time or (life.get(r.slot) or DEFAULT_LIFE_TIME.get(r.slot or ""))
        if at is None:
            continue
        out.append(
            Planned(
                id=str(uuid.uuid5(_NS, f"{r.id}:{day.isoformat()}")),
                schedule_id=str(r.id),
                bundle_id=str(r.bundle_id),
                slot=r.slot,
                at=datetime.combine(day, at, tz),
            )
        )
    return sorted(out, key=lambda p: p.at)
