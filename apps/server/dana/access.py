"""누가 누구의 기록을 보고 고칠 수 있나(보안설계서 7장).

허용 사람 = {이 폰의 사람} ∪ {care_link로 챙기는 사람}. 쓰기·대신 적기는 manage만.
PostgreSQL에서는 같은 집합을 세션 값(dana.person_ids·dana.me·dana.device)으로 넣어 행 수준 보안(RLS)이 한 번 더 막는다.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field

import sqlalchemy as sa
from fastapi import Depends, Request
from sqlalchemy.orm import Session

from . import errors
from . import schema_spec as spec
from .db import get_db, set_actor
from .deps import current_device
from .models import Device
from .schema import TABLES


def _pg(db: Session) -> bool:
    return db.get_bind().dialect.name == "postgresql"


def set_session(db: Session, *, person_ids: set[str], me: str | None, device: str | None) -> None:
    if not _pg(db):
        return
    db.execute(
        sa.text(
            "SELECT set_config('dana.person_ids', :ids, false), set_config('dana.me', :me, false), "
            "set_config('dana.device', :dev, false)"
        ),
        {"ids": ",".join(sorted(person_ids)), "me": me or "", "dev": device or ""},
    )


@contextmanager
def bypass(db: Session) -> Iterator[None]:
    """서버 자신의 일(초대 받기 조회, 배치)에서만. 요청 처리에 함부로 쓰지 않는다.

    겹쳐 써도 된다: 끝날 때 앞 값으로 되돌린다(안쪽 bypass가 바깥 bypass를 끄지 않게).
    """
    prev = ""
    if _pg(db):
        prev = db.execute(sa.text("SELECT coalesce(current_setting('dana.bypass', true), '')")).scalar() or ""
        db.execute(sa.text("SELECT set_config('dana.bypass', 'on', false)"))
    try:
        yield
    finally:
        if _pg(db):
            db.execute(sa.text("SELECT set_config('dana.bypass', :v, false)"), {"v": prev})


# 아이 폰이 K10(내 설정, F-05 늘 열림)에서 고치는 표. 줄 · 칸 단위 조건은 sync.child_extra
CHILD_IF_SHOWN = {"phrase", "person_setting"}


# 설계 v4.1 0장 환자-보호자 쌍(MVP): 보호자 1명은 환자 1명 · 보호자 본인 환자 자리 없음 · 환자 폰은 보호자가 될 수 없음.
# 여러 환자 맡기(요양보호사 · 간병인)는 확산 단계에서 이 스위치를 끄고 되살린다(GM 화면 · 서버 코드는 남겨 둠).
# 시험의 옛 '여러 명 가족' 준비물(test_people_sync.family)만 끈다
PAIR_RULE = True


@dataclass
class Actor:
    device_id: str
    person_id: str | None
    phone_kind: str | None
    # 사람 id → self / manage / view
    allowed: dict[str, str] = field(default_factory=dict)
    # 이번 요청에서 '소식 있음' 신호를 보낼 보호자(알림)
    notify: set[str] = field(default_factory=set)
    # ⑧(A3): 보호자가 대신 적어 닫은 물음 — 그 사람 id → 사건 키. 요청 끝에 그 사람 폰에 동기화 신호
    closed: dict[str, list[str]] = field(default_factory=dict)
    # 챙기던 환자가 없어진 보호자인가(was_guardian을 요청마다 한 번만, sync가 채움)
    left: bool | None = None

    @property
    def is_child_phone(self) -> bool:
        return self.phone_kind == "child"

    def can_read(self, person_id: str | None) -> bool:
        return person_id is not None and person_id in self.allowed

    def can_write(self, person_id: str | None, table: str) -> bool:
        perm = self.allowed.get(person_id or "")
        if perm == "self":
            return not self.is_child_phone or table in spec.CHILD_WRITABLE or table in CHILD_IF_SHOWN
        return perm == "manage"

    @property
    def is_guardian(self) -> bool:
        """설계 v4.1 R-01: 다른 사람을 챙기는(살아 있는 챙김 관계가 있는) 폰 = 보호자 폰"""
        return PAIR_RULE and any(pid != self.person_id for pid in self.allowed)

    def grant(self, db: Session, person_id: str, perm: str) -> None:
        """새로 만든 사람을 이번 요청에서 바로 쓸 수 있게(RLS 세션 값도 갱신)."""
        self.allowed[person_id] = perm
        set_session(db, person_ids=set(self.allowed), me=self.person_id, device=self.device_id)


def was_guardian(db: Session, person_id: str) -> bool:
    """다른 사람을 챙기던 보호자였나(끊긴 챙김 관계만 남음). 자기 기록으로 시작한 환자는 아니다.
    환자가 없어져도 보호자 폰은 보호자 폰이다(설계 v4.3 0장 R-01, G5e)"""
    from .people import is_patient

    cl = TABLES["care_link"]
    q = sa.select(cl.c.id).where(cl.c.guardian_id == person_id, cl.c.person_id != person_id).limit(1)
    with bypass(db):
        was = db.execute(q).first() is not None
    return was and not is_patient(db, person_id)


def load_actor(db: Session, device: Device) -> Actor:
    me = str(device.person_id) if device.person_id else None
    dev = str(device.id)
    allowed: dict[str, str] = {}
    set_session(db, person_ids=set(), me=me, device=dev)
    kind = None
    if me:
        allowed[me] = "self"
        set_session(db, person_ids={me}, me=me, device=dev)
        cl, p = TABLES["care_link"], TABLES["person"]
        for pid, perm in db.execute(
            sa.select(cl.c.person_id, cl.c.permission).where(cl.c.guardian_id == me, cl.c.deleted_at.is_(None))
        ):
            if str(pid) != me:
                allowed[str(pid)] = perm
        kind = db.execute(sa.select(p.c.phone_kind).where(p.c.id == me)).scalar()
        # 아이 폰은 그 아이 사람으로 들어온 환자 폰이다
        if device.role != "patient_phone":
            kind = None if kind == "child" else kind
    set_session(db, person_ids=set(allowed), me=me, device=dev)
    set_actor(db, me)  # 공통 4열의 created_by · updated_by(서버 전용 표·서버만 아는 열)
    return Actor(dev, me, kind, allowed)


def current_actor(request: Request, device: Device = Depends(current_device), db: Session = Depends(get_db)) -> Actor:
    # 옮기는 중인 새 폰은 받기만 된다: 마치기 전에는 이전 폰이 이 사람의 폰이다(moves.py). 자기 길(/v1/moves)만 연다
    if device.moving_until is not None and request.method != "GET" and not request.url.path.startswith("/v1/moves"):
        raise errors.fail(errors.MOVING)
    return load_actor(db, device)


def require_person(actor: Actor) -> str:
    if not actor.person_id:
        raise errors.fail(errors.NO_PERSON)
    return actor.person_id
