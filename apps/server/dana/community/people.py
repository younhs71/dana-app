"""모임에서 본 사람: 환자인지 가족인지, 어른인지, 언제 가입했는지. 병 이름(person.conditions)은 읽지 않는다."""

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import errors, knobs, rows
from ..access import Actor, bypass, require_person, was_guardian
from ..models import AccountPerson
from ..schema import TABLES

SEOUL = ZoneInfo("Asia/Seoul")


def today() -> date:
    return rows.now().astimezone(SEOUL).date()


@dataclass(frozen=True)
class Who:
    person_id: str
    role: str  # patient / family
    joined_at: datetime | None  # Google · 카카오로 가입한 때
    birth_year: int | None
    adult: bool
    # 이날부터 들어올 수 있음(cm_join_days가 0이거나 가입 전이면 비움)
    from_day: date | None

    @property
    def too_young(self) -> bool:
        """태어난 해를 적었고 어른이 아님 — 모임이 있다는 것도 보이지 않는다"""
        return self.birth_year is not None and not self.adult

    @property
    def new(self) -> bool:
        return self.from_day is not None and today() < self.from_day


def who(db: Session, actor: Actor) -> Who:
    me = require_person(actor)
    p = TABLES["person"]
    with bypass(db):
        born = db.execute(sa.select(p.c.birth_year).where(p.c.id == me)).scalar()
        joined = db.scalar(
            sa.select(AccountPerson.created_at).where(AccountPerson.person_id == me, AccountPerson.ended_at.is_(None))
        )
    joined = rows._aware(joined) if joined is not None else None
    # 챙기던 환자가 없어진 보호자도 보호자다(설계 v4.3 R-01)
    family = actor.is_guardian or was_guardian(db, me)
    days = knobs.value(db, "cm_join_days")
    return Who(
        person_id=me,
        role="family" if family else "patient",
        joined_at=joined,
        birth_year=born,
        adult=born is not None and today().year - born >= knobs.value(db, "cm_adult_age"),
        from_day=(joined.astimezone(SEOUL) + timedelta(days=days)).date() if joined is not None and days else None,
    )


def require_ready(w: Who) -> None:
    """들어오는 조건(FR-COM-013): 가입 · 어른 · (켰으면) 가입한 지 며칠"""
    if w.joined_at is None:
        raise errors.fail(errors.CM_NOT_JOINED)
    if not w.adult:
        raise errors.fail(errors.CM_NOT_ADULT)
    if w.new:
        assert w.from_day is not None  # noqa: S101
        raise errors.fail(errors.CM_TOO_NEW, date=w.from_day.isoformat())
