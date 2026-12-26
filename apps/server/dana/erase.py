"""가족 권한 바꾸기·빼기와 기록 모두 지우기(1.5, 보안설계서 10장 '파기').

- 권한 바꾸기·빼기: 본인 또는 '같이 기록(manage)' 가족만. 같이 기록하는 가족이 한 명은 남아야 한다.
  자기 연결은 권한과 상관없이 스스로 뺄 수 있다(그만 보기).
- 모두 지우기: 누르면 바로 아무도 못 본다(챙김 연결·알림 설정 지움, 그 사람의 폰 토큰 폐기).
  30일 뒤 주기 작업이 그 사람의 기록 줄을 실제로 지우고 사람 키를 지운다(암호학적 파기).
  사람 줄 하나는 '지운 사람' 표시로 남긴다 — 다른 사람 기록의 '누가'(updated_by 등)가 가리키기 때문.
  남은 줄의 이름은 키가 없어 누구도 읽을 수 없다.
"""

from datetime import datetime, timedelta
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import crypto, errors, knobs, record_lines, rows, support
from .access import Actor, bypass
from .alerts import _guardian_name
from .models import Device, PersonPhoto
from .schema import TABLES

ERASE_DAYS = 30  # 기본값(설정 erase_days) — 동의 문구 ① '30일 안에 지워요'와 같은 값


def _erase_days(db: Session) -> tuple[int, datetime | None]:
    """지금 지우기 유예(일)와 그 값을 마지막으로 바꾼 때(바꾼 적 없으면 None)"""
    from .models import AdminSetting

    days = knobs.value(db, "erase_days")
    row = db.get(AdminSetting, "erase_days")
    changed = rows._aware(row.updated_at) if row is not None and row.updated_at is not None else None
    return days, changed


def _links(db: Session, **where: str) -> list[Any]:
    cl = TABLES["care_link"]
    cond = [cl.c.deleted_at.is_(None)] + [cl.c[k] == v for k, v in where.items()]
    return list(db.execute(sa.select(cl).where(*cond)))


def _soft_delete(db: Session, table: str, row: Any, actor: Actor) -> None:
    rows.update(
        db,
        table,
        str(row.id),
        {"deleted_at": rows.now()},
        version=row.version,
        actor_person=actor.person_id,
        actor_device=actor.device_id,
        person_id=str(row.person_id),
    )


def _can_manage(actor: Actor, person_id: str) -> bool:
    return not actor.is_child_phone and actor.allowed.get(person_id) in ("self", "manage")


def _other_managers(db: Session, person_id: str, but: str) -> int:
    return sum(1 for link in _links(db, person_id=person_id) if link.permission == "manage" and str(link.id) != but)


def _link_of(db: Session, person_id: str, guardian_id: str) -> Any:
    found = _links(db, person_id=person_id, guardian_id=guardian_id)
    if not found or person_id == guardian_id:  # 본인 연결은 바꾸거나 뺄 수 없다
        raise errors.fail(errors.NOT_LINKED)
    return found[0]


# ── 가족 권한 ───────────────────────────────────────────────────────────────


def can_set_write(db: Session, actor: Actor, person_id: str) -> bool:
    """'대신 적기' 켬/끔을 바꾸는 사람(방 구조 · 보호자 역할 설계 v4.0 2.2): 환자 본인.
    환자가 스스로 폰을 쓰지 않으면(아이 폰 · 가상 환자) 대신 적기가 켜진 보호자."""
    if actor.is_child_phone:
        return False
    perm = actor.allowed.get(person_id)
    if perm == "self":
        return True
    if perm != "manage":
        return False
    p = TABLES["person"]
    with bypass(db):
        kind = db.execute(sa.select(p.c.phone_kind).where(p.c.id == person_id)).scalar()
    return kind != "own"


def set_permission(db: Session, actor: Actor, person_id: str, guardian_id: str, permission: str) -> None:
    if not can_set_write(db, actor, person_id):
        raise errors.fail(errors.FORBIDDEN)
    link = _link_of(db, person_id, guardian_id)
    if link.permission == permission:
        return
    if link.permission == "manage" and _other_managers(db, person_id, str(link.id)) == 0:
        raise errors.fail(errors.LAST_MANAGER)
    rows.update(
        db,
        "care_link",
        str(link.id),
        {"permission": permission},
        version=link.version,
        actor_person=actor.person_id,
        actor_device=actor.device_id,
        person_id=person_id,
    )
    # 명세 v4.28 #12: '엄마 대신 적기: 켬 → 끔'(환자와 그 보호자에게만)
    with bypass(db):
        record_lines.post(
            db,
            person_id,
            "role",
            actor_person=actor.person_id,
            actor_device=actor.device_id,
            target=guardian_id,
            what=f"{_guardian_name(db, person_id, guardian_id)} 대신 적기",
            before="켬" if link.permission == "manage" else "끔",
            after="켬" if permission == "manage" else "끔",
        )


def remove_guardian(db: Session, actor: Actor, person_id: str, guardian_id: str) -> None:
    """가족 빼기. 본인·같이 기록 가족이 빼거나, 그 가족이 스스로 '그만 보기'."""
    leaving_myself = guardian_id == actor.person_id
    if not leaving_myself and not _can_manage(actor, person_id):
        raise errors.fail(errors.FORBIDDEN)
    with bypass(db):  # '그만 보기'는 보기만 권한이어도 된다
        link = _link_of(db, person_id, guardian_id)
        if link.permission == "manage" and _other_managers(db, person_id, str(link.id)) == 0:
            raise errors.fail(errors.LAST_MANAGER)
        call = _guardian_name(db, person_id, guardian_id)
        _soft_delete(db, "care_link", link, actor)
        # 명세 v4.28 #11: 환자 방에 '엄마 연결이 끊겼어요'
        record_lines.post(
            db, person_id, "link_off", actor_person=actor.person_id, actor_device=actor.device_id, what=call
        )
        ap = TABLES["alert_pref"]
        for pref in db.execute(
            sa.select(ap).where(ap.c.person_id == person_id, ap.c.receiver_id == guardian_id, ap.c.deleted_at.is_(None))
        ):
            _soft_delete(db, "alert_pref", pref, actor)


# ── 모두 지우기 ─────────────────────────────────────────────────────────────


def erase(db: Session, actor: Actor, person_id: str) -> datetime:
    """기록 모두 지우기. 스스로 폰을 쓰는 사람(own)은 본인만, 아니면(아이·폰 없음) 같이 기록하는 가족도."""
    perm = actor.allowed.get(person_id)
    if actor.is_child_phone or perm not in ("self", "manage"):
        raise errors.fail(errors.FORBIDDEN)
    p = TABLES["person"]
    person = db.execute(sa.select(p).where(p.c.id == person_id)).first()
    if person is None:
        raise errors.fail(errors.NOT_LINKED)
    if perm == "manage" and person.phone_kind == "own":
        raise errors.fail(errors.FORBIDDEN)
    now = rows.now()
    with bypass(db):
        # 이 사람이 혼자 챙기는 다른 사람이 있으면 멈춘다(그 사람이 아무에게도 안 보이게 되므로)
        for link in _links(db, guardian_id=person_id):
            other = str(link.person_id)
            if other != person_id and link.permission == "manage" and _other_managers(db, other, str(link.id)) == 0:
                raise errors.fail(errors.SOLE_MANAGER)
        rows.update(
            db,
            "person",
            person_id,
            {"deleted_at": now},
            version=person.version,
            actor_person=actor.person_id,
            actor_device=actor.device_id,
            person_id=person_id,
        )
        for link in _links(db, person_id=person_id) + _links(db, guardian_id=person_id):
            _soft_delete(db, "care_link", link, actor)
        ap = TABLES["alert_pref"]
        for pref in db.execute(
            sa.select(ap).where(
                sa.or_(ap.c.person_id == person_id, ap.c.receiver_id == person_id), ap.c.deleted_at.is_(None)
            )
        ):
            _soft_delete(db, "alert_pref", pref, actor)
        inv = TABLES["invite"]
        # Google 주소 초대(IDN-4)는 수락 뒤 확인을 기다리는 것도 닫는다 — 보낸 쪽 · 받은 쪽 어느 사람이 지워도
        db.execute(
            inv.update()
            .where(
                sa.or_(inv.c.person_id == person_id, inv.c.accepted_person == person_id, inv.c.created_by == person_id),
                inv.c.status.in_(("open", "accepted")),
            )
            .values(status="cancelled", accepted_name=None)
        )
        for dev in db.scalars(sa.select(Device).where(Device.person_id == person_id)):
            dev.revoked_at = now
            dev.revoke_reason = "erase"
            dev.push_token = None
        # P-7g: 모든 기록 지우기는 Google 연결도 닫는다(같은 계정으로 지운 기록을 불러오지 못하게, 줄은 남김)
        from . import identity

        identity.close(db, person_id, reason="erase", device_id=actor.device_id)
        # 프로필 사진(0061): 지우는 순간 가족 폰에서도 안 보이게 사진 칸을 비운다(줄은 purge가 지움)
        db.execute(
            sa.update(PersonPhoto)
            .where(PersonPhoto.person_id == person_id)
            .values(image=None, bytes_len=0, removed_at=now, updated_at=now)
        )
    return now + timedelta(days=_erase_days(db)[0])


def _person_tables() -> list[sa.Table]:
    """사람 열이 있는 표를 지우는 순서(다른 표가 가리키는 표가 뒤에)로. 사람·폰 표는 빼고(다른 줄이 가리킨다)."""
    skip = ("person", "device")
    mine = [t for n, t in TABLES.items() if "person_id" in t.c and n not in skip]
    return list(reversed(sa.schema.sort_tables(mine)))


def purge(db: Session, now: datetime | None = None) -> int:
    """주기 작업: 지운 지 erase_days(기본 30일) 지난 사람의 기록 줄과 키를 실제로 지운다. 지운 사람 수.

    기간을 줄여도 이미 지운 사람의 기록을 바로 앞당겨 지우지 않는다: 값을 바꾸기 전에 지운 사람은
    (그때 동의서가 약속한) 기본 30일과 새 값 중 긴 쪽을 기다린다."""
    now = now or rows.now()
    days, changed = _erase_days(db)
    p, pk = TABLES["person"], TABLES["person_key"]
    due = []
    for pid_, deleted_at in db.execute(
        sa.select(p.c.id, p.c.deleted_at).where(
            p.c.deleted_at.is_not(None),
            p.c.deleted_at <= now - timedelta(days=days),
            sa.exists().where(pk.c.person_id == p.c.id),
        )
    ):
        wait = max(days, ERASE_DAYS) if changed is not None and rows._aware(deleted_at) < changed else days
        if rows._aware(deleted_at) <= now - timedelta(days=wait):
            due.append(str(pid_))
    ap, cl = TABLES["alert_pref"], TABLES["care_link"]
    for pid in due:
        support.purge_person(db, pid)
        db.execute(sa.delete(PersonPhoto).where(PersonPhoto.person_id == pid))
        for t in _person_tables():
            db.execute(t.delete().where(t.c.person_id == pid))
        db.execute(ap.delete().where(ap.c.receiver_id == pid))
        db.execute(cl.delete().where(cl.c.guardian_id == pid))
        db.execute(p.update().where(p.c.id == pid).values(birth_year=None))
        db.execute(sa.update(Device).where(Device.person_id == pid).values(push_token=None))
        crypto.forget(db, pid)
    return len(due)
