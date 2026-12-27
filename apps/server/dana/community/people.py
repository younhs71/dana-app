"""모임에서 본 사람: 환자인지 가족인지, 어른인지, 언제 가입했는지. 병 이름(person.conditions)은 읽지 않는다."""

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import errors, knobs, ocrfix, rows
from ..access import Actor, bypass, require_person, was_guardian
from ..models import AccountPerson
from ..schema import TABLES
from . import stage

SEOUL = ZoneInfo("Asia/Seoul")
ADULT, TEEN = "adult", "teen"
# 보호자 허락 없이 스스로 동의할 수 있는 나이(법이 정한 값이라 설정값으로 두지 않는다)
TEEN_AGE = 14


def today() -> date:
    return rows.now().astimezone(SEOUL).date()


@dataclass(frozen=True)
class Who:
    person_id: str
    role: str  # patient / family
    joined_at: datetime | None  # Google · 카카오로 가입한 때
    birth_year: int | None
    # 올해 − 태어난 해로 가른 나이대. adult / teen(14살부터 어른 전까지, 환자만) / 비움 = 어느 쪽도 아님
    band: str | None
    # 시험 가구: 스위치가 닫혀 있어도 먼저 써 본다
    test: bool
    # 3단계 또래 모임: 살아 있는 보호자가 있어야 새로 들어온다. 조건을 안 켰으면 비움
    linked: bool | None
    # 이날부터 들어올 수 있음(cm_join_days가 0이거나 가입 전이면 비움)
    from_day: date | None

    @property
    def sees(self) -> str | None:
        """어느 나이대의 모임이 보이나. 태어난 해를 안 적었으면 어른 모임이 보이고, 들어갈 때 적는다(CM2b).
        적었는데 어느 쪽도 아니면 모임이 있다는 것도 보이지 않는다"""
        return self.band if self.birth_year is not None else ADULT

    @property
    def age(self) -> int | None:
        """이름 옆에 보이는 나이(또래 모임만). 올해 − 태어난 해"""
        return None if self.birth_year is None else today().year - self.birth_year

    @property
    def new(self) -> bool:
        return self.from_day is not None and today() < self.from_day


def _band(age: int, adult_age: int, family: bool) -> str | None:
    if age >= adult_age:
        return ADULT
    return TEEN if age >= TEEN_AGE and not family else None


def _linked(db: Session, me: str) -> bool:
    cl = TABLES["care_link"]
    q = sa.select(cl.c.id).where(cl.c.person_id == me, cl.c.guardian_id != me, cl.c.deleted_at.is_(None)).limit(1)
    with bypass(db):
        return db.execute(q).first() is not None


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
    days = stage.value(db, "cm_join_days")
    band = None if born is None else _band(today().year - born, knobs.value(db, "cm_adult_age"), family)
    return Who(
        person_id=me,
        role="family" if family else "patient",
        joined_at=joined,
        birth_year=born,
        band=band,
        test=ocrfix.is_test_person(db, me),
        linked=_linked(db, me) if band == TEEN and stage.value(db, "cm_peer_linked") else None,
        from_day=(joined.astimezone(SEOUL) + timedelta(days=days)).date() if joined is not None and days else None,
    )


def require_ready(w: Who) -> None:
    """들어오는 조건(FR-COM-013 · 025): 가입 · 나이 · (켰으면) 보호자와 이어짐 · 가입한 지 며칠.
    나이대에 맞는 모임인지는 entry.open_group이 먼저 가린다"""
    if w.joined_at is None:
        raise errors.fail(errors.CM_NOT_JOINED)
    if w.band is None:
        raise errors.fail(errors.CM_NOT_ADULT)
    if w.linked is False:
        raise errors.fail(errors.CM_NOT_LINKED)
    if w.new:
        assert w.from_day is not None  # noqa: S101
        raise errors.fail(errors.CM_TOO_NEW, date=w.from_day.isoformat())
