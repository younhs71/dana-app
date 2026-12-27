"""서버 쪽 회차 계산 — 폰 DosePlanner·화면 planner.ts와 같은 규칙(D2·R6·R7). 보호자 알림(S7)이 쓴다."""

import uuid
from dataclasses import dataclass
from datetime import date, datetime, time
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import schema_spec as spec
from .holidays import day_off
from .schema import TABLES

DEFAULT_LIFE_TIME = {
    "before_breakfast": time(7, 30),
    "morning": time(8, 0),
    "lunch": time(12, 30),
    "dinner": time(19, 0),
    "bedtime": time(22, 0),
}
_NS = uuid.UUID(spec.DOSE_NAMESPACE)


def runs_on(r, day: date) -> bool:
    """특수 주기(MN321a · 데이터 사전 v4.1): 그날 이 일정이 도는가. 폰 DosePlanner · 화면 planner.ts와 같은 규칙"""
    kind = getattr(r, "repeat_kind", None) or "daily"
    start: date = r.starts_date
    since = (day - start).days
    n = r.repeat_n or 1
    bit = 1 << day.weekday()  # 월=1 … 일=64
    if kind == "every_n_days":
        return since % n == 0
    if kind == "weekdays":
        return bool((r.repeat_weekdays or 127) & bit)
    if kind == "every_n_weeks":
        days = r.repeat_weekdays or (1 << start.weekday())
        return (since // 7) % n == 0 and bool(days & bit)
    if kind == "cycle_days":
        # 복용 시작 후 from~to일째. repeat_n이 있으면 그 길이마다 되풀이(예 28일 주기)
        idx = (since % r.repeat_n if r.repeat_n else since) + 1
        return (r.repeat_day_from or 1) <= idx <= (r.repeat_day_to or 366)
    if kind == "month_days":
        return (r.repeat_day_from or 1) <= day.day <= (r.repeat_day_to or 31)
    return True  # daily · every_n_hours(시각마다 한 줄로 펼쳐 저장)


@dataclass(frozen=True)
class Planned:
    id: str
    schedule_id: str
    bundle_id: str
    slot: str | None
    at: datetime  # 그 사람 시간대의 예정 시각(aware)
    made: datetime | None = None  # 일정 줄을 만든 때(I-030: 이보다 앞선 그날 회차는 묻지 않는다)


def _owners(db: Session, person_id: str, day: date) -> dict[str, list[str]]:
    """일정 → 그날 든 약들의 묶음(화면 planner.ownersOn과 같은 규칙: 약마다 기간 · 약 떨어지는 날 안)"""
    i, md = TABLES["schedule_item"], TABLES["medication"]
    q = (
        sa.select(i.c.schedule_id, md.c.bundle_id)
        .join(md, md.c.id == i.c.medication_id)
        .where(
            i.c.person_id == person_id,
            i.c.deleted_at.is_(None),
            sa.or_(i.c.starts_date.is_(None), i.c.starts_date <= day),
            sa.or_(i.c.ends_date.is_(None), i.c.ends_date >= day),
            sa.or_(md.c.ends_date.is_(None), md.c.ends_date >= day),
        )
        .order_by(md.c.bundle_id)
    )
    out: dict[str, list[str]] = {}
    for r in db.execute(q):
        out.setdefault(str(r.schedule_id), []).append(str(r.bundle_id))
    return out


def plan(db: Session, person_id: str, day: date, tz: ZoneInfo) -> list[Planned]:
    s, b, lt = TABLES["dose_schedule"], TABLES["med_bundle"], TABLES["life_time"]
    weekend = day_off(day)  # 토·일·공휴일은 주말 시각이 있으면 그것(MR1 · MN7 CR-13)
    life = {
        r.slot: (r.weekend_time if weekend and r.weekend_time else r.at_time)
        for r in db.execute(sa.select(lt).where(lt.c.person_id == person_id, lt.c.deleted_at.is_(None)))
    }
    rows = db.execute(
        sa.select(s).where(
            s.c.person_id == person_id,
            s.c.deleted_at.is_(None),
            s.c.starts_date <= day,
            sa.or_(s.c.ends_date.is_(None), s.c.ends_date >= day),
        )
    ).all()
    active = {
        str(x)
        for x in db.execute(
            sa.select(b.c.id).where(b.c.person_id == person_id, b.c.deleted_at.is_(None), b.c.status == "active")
        ).scalars()
    }
    owners = _owners(db, person_id, day)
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
    # 시간 묶음 쉬기(아침 · 저녁 …): 시간 칸이 같거나 직접 시각이 같은 일정 모두(처방 묶음을 넘어)
    mt = TABLES["med_pause_time"]
    cells = {
        (r.slot, r.fixed_time)
        for r in db.execute(
            sa.select(mt.c.slot, mt.c.fixed_time).where(
                mt.c.person_id == person_id, mt.c.deleted_at.is_(None), mt.c.starts_date <= day, mt.c.ends_date >= day
            )
        )
    }
    out = []
    for r in rows:
        # D-1226-54: 일정 하나에 다른 묶음 약이 들 수 있다 — 먹는 중이고 쉬지 않는 약이 하나라도 있으면 묻는다
        mine = str(r.bundle_id)
        ask = [o for o in owners.get(str(r.id)) or [mine] if o in active and o not in paused]
        if None in paused or not ask or not runs_on(r, day):
            continue
        if ((r.slot, None) if r.slot else (None, r.fixed_time)) in cells:
            continue
        at = r.fixed_time or (life.get(r.slot) or DEFAULT_LIFE_TIME.get(r.slot or ""))
        if at is None:
            continue
        out.append(
            Planned(
                id=str(uuid.uuid5(_NS, f"{r.id}:{day.isoformat()}")),
                schedule_id=str(r.id),
                bundle_id=mine if mine in ask else ask[0],
                slot=r.slot,
                at=datetime.combine(day, at, tz),
                made=r.created_at,
            )
        )
    return sorted(out, key=lambda p: p.at)
