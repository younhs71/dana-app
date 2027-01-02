"""가족 권한 바꾸기·빼기와 기록 모두 지우기 · 앱/프로필 초기화(1.5 · FR-PLT-021, 보안설계서 10장 '파기').

- 권한 바꾸기·빼기: 본인 또는 '같이 기록(manage)' 가족만. 같이 기록하는 가족이 한 명은 남아야 한다.
  자기 연결은 권한과 상관없이 스스로 뺄 수 있다(그만 보기).
- 모두 지우기: 누르면 바로 아무도 못 본다(챙김 연결·알림 설정 지움, 그 사람의 폰 토큰 폐기).
  30일 뒤 주기 작업이 그 사람의 기록 줄을 실제로 지우고 사람 키를 지운다(암호학적 파기).
  사람 줄 하나는 '지운 사람' 표시로 남긴다 — 다른 사람 기록의 '누가'(updated_by 등)가 가리키기 때문.
  남은 줄의 이름은 키가 없어 누구도 읽을 수 없다.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import crypto, errors, family_memo, knobs, record_lines, rows, support
from .access import Actor, bypass, require_person, was_guardian
from .alerts import _guardian_name, _name, phones_of
from .community import erasing as cm_erasing
from .community import keeping
from .erase_rules import DELETE, RULES
from .models import AccountIdentity, AccountPerson, CmProfile, Device, PersonErase, PersonIdle, PersonPhoto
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


def _person(db: Session, person_id: str) -> Any:
    p = TABLES["person"]
    return db.execute(sa.select(p).where(p.c.id == person_id, p.c.deleted_at.is_(None))).first()


def _close(db: Session, actor: Actor, person: Any, method: str, now: datetime, *, drop_words: bool = False) -> datetime:
    """한 사람을 지금 바로 가린다(아무도 못 봄): 사람 줄 표시 · 연결 · 알림 · 초대 · 폰 · 가입 · 사진.
    완전히 지울 때를 돌려준다. 지운 사람 목록(person_erase)에 한 줄 남긴다"""
    from . import identity

    pid = str(person.id)
    rows.update(
        db,
        "person",
        pid,
        {"deleted_at": now},
        version=person.version,
        actor_person=actor.person_id,
        actor_device=actor.device_id,
        person_id=pid,
    )
    links = {str(link.id): link for link in _links(db, person_id=pid) + _links(db, guardian_id=pid)}
    for link in links.values():
        _soft_delete(db, "care_link", link, actor)
    ap = TABLES["alert_pref"]
    for pref in db.execute(
        sa.select(ap).where(sa.or_(ap.c.person_id == pid, ap.c.receiver_id == pid), ap.c.deleted_at.is_(None))
    ).all():
        _soft_delete(db, "alert_pref", pref, actor)
    inv = TABLES["invite"]
    # Google 주소 초대(IDN-4)는 수락 뒤 확인을 기다리는 것도 닫는다 — 보낸 쪽 · 받은 쪽 어느 사람이 지워도
    db.execute(
        inv.update()
        .where(
            sa.or_(inv.c.person_id == pid, inv.c.accepted_person == pid, inv.c.created_by == pid),
            inv.c.status.in_(("open", "accepted")),
        )
        .values(status="cancelled", accepted_name=None)
    )
    for dev in db.scalars(sa.select(Device).where(Device.person_id == pid)):
        if dev.revoked_at is None:  # 전에 풀린 폰(새 폰으로 옮김 · 운영자)의 까닭은 그대로 둔다
            dev.revoked_at = now
            dev.revoke_reason = "erase"
        dev.push_token = None
    # P-7g: Google · 카카오 연결도 닫는다(같은 계정으로 지운 기록을 불러오지 못하게, 줄은 남김)
    identity.close(db, pid, reason="erase", device_id=actor.device_id)
    # 프로필 사진(0061): 지우는 순간 가족 폰에서도 안 보이게 사진 칸을 비운다(줄은 purge가 지움)
    db.execute(
        sa.update(PersonPhoto)
        .where(PersonPhoto.person_id == pid)
        .values(image=None, bytes_len=0, removed_at=now, updated_at=now)
    )
    cm_erasing.hide(db, pid, now, drop_words=drop_words)
    after = now + timedelta(days=_erase_days(db)[0])
    db.add(
        PersonErase(
            person_id=pid,
            device_id=None if method == "idle" else actor.device_id,
            method=method,
            erased_at=now,
            purge_after=after,
        )
    )
    db.flush()
    return after


def erase(db: Session, actor: Actor, person_id: str) -> datetime:
    """기록 모두 지우기(한 사람). 스스로 폰을 쓰는 사람(own)은 본인만, 아니면(아이 · 폰 없음) 같이 기록하는 가족도.
    보호자가 챙기는 아이 · 폰 없는 환자의 기록만 지울 때 쓴다. 나를 지우는 것은 reset(앱/프로필 초기화)."""
    perm = actor.allowed.get(person_id)
    if actor.is_child_phone or perm not in ("self", "manage"):
        raise errors.fail(errors.FORBIDDEN)
    person = _person(db, person_id)
    if person is None:
        raise errors.fail(errors.NOT_LINKED)
    if perm == "manage" and person.phone_kind == "own":
        raise errors.fail(errors.FORBIDDEN)
    with bypass(db):
        # 이 사람이 혼자 챙기는 다른 사람이 있으면 멈춘다(그 사람이 아무에게도 안 보이게 되므로)
        for link in _links(db, guardian_id=person_id):
            other = str(link.person_id)
            if other != person_id and link.permission == "manage" and _other_managers(db, other, str(link.id)) == 0:
                raise errors.fail(errors.SOLE_MANAGER)
        return _close(db, actor, person, "self" if perm == "self" else "guardian", rows.now())


# ── 앱/프로필 초기화(명세 v4.81 · v4.82, FR-PLT-021) ─────────────────────────────


@dataclass
class ResetPlan:
    """초기화하면 일어날 일. 화면(X7e)에 보이는 것과 실제로 하는 것이 같은 계산에서 나온다"""

    # 나 혼자 챙기던 폰 없는 환자 · 아이 — 그 기록도 같이 지운다
    together: list[str]
    # 내가 빠지면 '대신 적기'가 켜진 사람이 없어지는 환자 → 가장 먼저 이어진 가족에게 넘길 연결 줄
    handover: dict[str, Any]
    # 내 연결만 끊기는 환자(기록은 그대로)
    leave: list[str]


def _family_of(db: Session, person_id: str, but: str) -> list[Any]:
    """그 사람을 챙기는 다른 가족의 연결(본인 줄 빼고), 이어진 순서대로"""
    others = [x for x in _links(db, person_id=person_id) if str(x.guardian_id) not in (person_id, but)]
    return sorted(others, key=lambda x: (rows._aware(x.created_at), str(x.id)))


def reset_plan(db: Session, me: str) -> ResetPlan:
    plan = ResetPlan([], {}, [])
    for link in _links(db, guardian_id=me):
        pid = str(link.person_id)
        if pid == me:
            continue
        person = _person(db, pid)
        if person is None:
            continue
        family = _family_of(db, pid, me)
        # '자기 폰 씀'으로 등록만 하고 아직 폰을 잇지 않은 환자도 나뿐이면 같이(남기면 볼 사람이 없다)
        alone = person.phone_kind != "own" or not (_links(db, person_id=pid, guardian_id=pid) or _has_phone(db, pid))
        if alone and not family:
            plan.together.append(pid)
            continue
        plan.leave.append(pid)
        if link.permission == "manage" and _other_managers(db, pid, str(link.id)) == 0 and family:
            plan.handover[pid] = family[0]
    return plan


def _count(db: Session, table: str, people: list[str]) -> int:
    t = TABLES[table]
    q = sa.select(sa.func.count()).select_from(t).where(t.c.person_id.in_(people), t.c.deleted_at.is_(None))
    return int(db.execute(q).scalar() or 0)


def reset_preview(db: Session, actor: Actor) -> dict:
    """X7e · X7e2에 보일 실제 값: 지워질 약 수 · 가족 · 같이 지워질 사람 · 완전히 지워지는 날"""
    me = require_person(actor)
    if actor.is_child_phone:
        raise errors.fail(errors.FORBIDDEN)
    with bypass(db):
        plan = reset_plan(db, me)
        gone = [me, *plan.together]
        # 이어진 가족: 나를(같이 지워질 사람을) 챙기는 가족 + 내가 챙기던 환자
        family = [_guardian_name(db, me, str(x.guardian_id)) for x in _family_of(db, me, me)]
        family += [_name(db, pid) for pid in plan.leave]
        devices = db.scalar(
            sa.select(sa.func.count())
            .select_from(Device)
            .where(Device.person_id.in_(gone), Device.revoked_at.is_(None), Device.id != actor.device_id)
        )
        return {
            "meds": _count(db, "medication", gone),
            "family": family,
            "together": [
                {"person_id": pid, "name": _name(db, pid), "phone": _has_phone(db, pid)} for pid in plan.together
            ],
            "other_phones": int(devices or 0),
            "community": db.scalar(sa.select(CmProfile.person_id).where(CmProfile.person_id.in_(gone)).limit(1))
            is not None,
            # 모임 이름 그대로 남는 말 · 글이 있나(FR-COM-026)
            "community_stays": any(keeping.will_stay(db, pid) for pid in gone),
            "erase_after": rows.to_json("timestamptz", rows.now() + timedelta(days=_erase_days(db)[0])),
        }


def _has_phone(db: Session, person_id: str) -> bool:
    q = sa.select(Device.id).where(Device.person_id == person_id, Device.revoked_at.is_(None)).limit(1)
    return db.execute(q).first() is not None


def _leave(db: Session, actor: Actor, me: str, plan: ResetPlan) -> None:
    """남는 환자 방에 '엄마 연결이 끊겼어요' 한 줄. 대신 적기를 넘기면 그 줄도(가족만 보임)"""
    for pid in plan.leave:
        heir = plan.handover.get(pid)
        call = _guardian_name(db, pid, me)
        if heir is not None:
            rows.update(
                db,
                "care_link",
                str(heir.id),
                {"permission": "manage"},
                version=heir.version,
                actor_person=actor.person_id,
                actor_device=actor.device_id,
                person_id=pid,
            )
            record_lines.post(
                db,
                pid,
                "role",
                actor_person=actor.person_id,
                actor_device=actor.device_id,
                target=str(heir.guardian_id),
                what=f"{_guardian_name(db, pid, str(heir.guardian_id))} 대신 적기",
                before="끔",
                after="켬",
            )
        record_lines.post(db, pid, "link_off", actor_person=actor.person_id, actor_device=actor.device_id, what=call)


def _around(db: Session, people: list[str]) -> set[str]:
    """지워지는 사람들과 이어진 모든 사람(폰에 신호를 보낼 곳): 본인들 · 챙기던 가족 · 챙기던 환자와 그 가족"""
    near = set(people)
    for pid in people:
        near |= {str(x.guardian_id) for x in _links(db, person_id=pid)}
        for link in _links(db, guardian_id=pid):
            near.add(str(link.person_id))
            near |= {str(x.guardian_id) for x in _links(db, person_id=str(link.person_id))}
    return near


def reset(
    db: Session, actor: Actor, seen_together: list[str], *, drop_words: bool = False
) -> tuple[datetime, list[tuple[str, str]]]:
    """앱/프로필 초기화: 나와, 나 혼자 챙기던 폰 없는 환자 · 아이를 한 번에 지운다(하나라도 실패하면 모두 그대로).

    drop_words: 모임에 쓴 말과 글도 남기지 않고 지운다(아이폰 X7e에서 고른 때만).
    화면에서 본 '같이 지워질 사람'과 지금 계산이 다르면 지우지 않는다(FAM0017) — 확인하지 않은 사람이 지워지지 않게.
    돌려주는 것: (완전히 지울 때, 커밋 뒤 신호 보낼 폰들)."""
    me = require_person(actor)
    if actor.is_child_phone:
        raise errors.fail(errors.FORBIDDEN)
    with bypass(db):
        plan = reset_plan(db, me)
        if set(plan.together) != set(seen_together):
            raise errors.fail(errors.RESET_CHANGED)
        gone = [me, *plan.together]
        phones = phones_of(db, _around(db, gone), actor.device_id)
        _leave(db, actor, me, plan)
        now = rows.now()
        for pid in plan.together:
            _close(db, actor, _person(db, pid), "guardian", now, drop_words=drop_words)
        after = _close(db, actor, _person(db, me), "self", now, drop_words=drop_words)
    return after, phones


def erase_idle(db: Session, people: list[str], system_device: str) -> list[tuple[str, str]]:
    """오래 안 쓴 기록(idle.py): 한 가족을 통째로 같은 방식으로 지운다. 커밋 뒤 신호 보낼 폰들을 돌려준다"""
    phones = phones_of(db, set(people))
    now = rows.now()
    for pid in people:
        person = _person(db, pid)
        if person is not None:
            # 서버가 쓴 줄의 '누가'는 그 사람(alerts._post와 같음), 폰은 서버 기기
            _close(db, Actor(system_device, pid, None), person, "idle", now)
    return phones


def left_by(db: Session, actor: Actor) -> dict:
    """G5e: 챙기던 가족이 없어진 보호자 폰인가. guardian = 보호자였고 지금 챙기는 환자가 없음,
    name = 그 가족이 기록을 모두 지웠으면 그 이름(30일 뒤에는 열쇠가 없어 비움)"""
    me = actor.person_id
    if not me or actor.is_guardian or not was_guardian(db, me):
        return {"guardian": False, "name": None}
    cl, p = TABLES["care_link"], TABLES["person"]
    with bypass(db):
        last = db.execute(
            sa.select(cl.c.person_id, cl.c.deleted_at.label("ended"), p.c.deleted_at)
            .join(p, p.c.id == cl.c.person_id)
            .where(cl.c.guardian_id == me, cl.c.person_id != me)
            .order_by(cl.c.deleted_at.desc())
            .limit(1)
        ).first()
        # 먼저 연결을 끊고 나중에 지운 것은 알리지 않는다(이미 가족이 아니었음)
        erased = last is not None and last.deleted_at is not None and last.ended >= last.deleted_at
        name = _name(db, str(last.person_id)) if last is not None and erased else None
    return {"guardian": True, "name": name or None}


def _person_tables() -> list[sa.Table]:
    """erase_rules가 '지움'인 표 가운데 사람 열이 있는 것을 지우는 순서(다른 표가 가리키는 표가 뒤에)로."""
    mine = [t for n, t in TABLES.items() if "person_id" in t.c and RULES[n] == DELETE]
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
            ~sa.exists().where(CmProfile.person_id == p.c.id, CmProfile.cut.is_(True)),  # 이미 끊은 모임 글의 주인
        )
    ):
        wait = max(days, ERASE_DAYS) if changed is not None and rows._aware(deleted_at) < changed else days
        if rows._aware(deleted_at) <= now - timedelta(days=wait):
            due.append(str(pid_))
    ap, cl = TABLES["alert_pref"], TABLES["care_link"]
    for pid in due:
        support.purge_person(db, pid)
        db.execute(sa.delete(PersonPhoto).where(PersonPhoto.person_id == pid))
        family_memo.purge(db, pid)
        cm_erasing.purge(db, pid)
        for t in _person_tables():
            db.execute(t.delete().where(t.c.person_id == pid))
        db.execute(ap.delete().where(ap.c.receiver_id == pid))
        db.execute(cl.delete().where(cl.c.guardian_id == pid))
        _blank(db, pid)
        crypto.forget(db, pid)
        db.execute(
            sa.update(PersonErase)
            .where(PersonErase.person_id == pid, PersonErase.purged_at.is_(None))
            .values(purged_at=now, updated_at=now)
        )
    # 이 규칙(0063)이 생기기 전에 이미 완전히 지운 사람에게 남은 값도 비운다
    for (pid_,) in db.execute(
        sa.select(p.c.id).where(
            p.c.deleted_at.is_not(None),
            sa.or_(p.c.sex.is_not(None), p.c.relation != "other"),
            ~sa.exists().where(pk.c.person_id == p.c.id),
        )
    ).all():
        _blank(db, str(pid_))
    # 가입 연결만 끊은 사람(X7g): 끊은 지 erase_days 지난 줄의 가입 수단 값(동의 문구 v4.8 ⓪)
    for ident in db.scalars(
        sa.select(AccountIdentity).where(
            AccountIdentity.revoked_at <= now - timedelta(days=max(days, ERASE_DAYS)),
            AccountIdentity.subject_hash.not_like("erased:%"),
        )
    ):
        _forget_identity(ident)
    return len(due)


def _forget_identity(ident: AccountIdentity) -> None:
    ident.subject_hash = f"erased:{ident.id}"  # 필수 칸이라 가입 수단과 상관없는 값으로 바꾼다
    ident.email_hint = None
    ident.email_hash = None


def _blank(db: Session, pid: str) -> None:
    """줄은 남기고 사람을 알 수 있는 값을 비운다: 태어난 해 · 성별 · 관계(필수 칸이라 '그 밖') · 폰 주소 · 폰 설정 ·
    닫힌 가입 줄의 가입 수단 값. 이름은 열쇠가 없어 읽을 수 없다"""
    p, ds = TABLES["person"], TABLES["device_setting"]
    db.execute(p.update().where(p.c.id == pid).values(birth_year=None, sex=None, relation="other"))
    mine = sa.select(Device.id).where(Device.person_id == pid)
    db.execute(ds.delete().where(ds.c.device_id.in_(mine)))
    db.execute(sa.update(Device).where(Device.person_id == pid).values(push_token=None, phone_model=None))
    db.execute(sa.delete(PersonIdle).where(PersonIdle.person_id == pid))
    accounts = sa.select(AccountPerson.account_id).where(AccountPerson.person_id == pid)
    for ident in db.scalars(
        sa.select(AccountIdentity).where(
            AccountIdentity.account_id.in_(accounts), AccountIdentity.revoked_at.is_not(None)
        )
    ):
        _forget_identity(ident)
