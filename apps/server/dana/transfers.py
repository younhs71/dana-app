"""새 폰으로 옮기기(X7t · O03a, 아키텍처 v4.0 3.2 · AQ-06 · 데이터 사전 transfer).

- 발급(예전 폰): QR 토큰(256비트) + 6자리 번호, transfer_hours(기본 1시간) · 한 번. 새로 받으면 앞 번호는 바로 못 쓴다.
- 받기(새 폰, 아직 사람 없음): QR 또는 번호. 번호를 5번 틀리면 10분 잠금
  (초대 코드와 같은 셈: 폰마다, 그리고 모든 폰을 합쳐서).
  받으면 새 폰이 예전 폰의 사람 · 역할 · 폰 설정으로 이어지고, 새 폰에서 마치면 예전 폰은 풀린다(DEV0003 → O00r).
  두 단계(받기 · 마치기)와 이전 폰의 허락은 moves.py. two_step을 보내지 않는 옛 앱은 전처럼 한 번에 옮긴다.
- 예전 폰이 없으면(O03b) 운영자 수동 옮기기(method = manual)는 관리자 웹 P0에서.
- M2 가족 도움(정의 v4.2 2.1 · 명세 v4.21 X3 '새 폰 이어 주기', method = family): 이어진 가족 폰이 폰을 바꾸는
  가족의 번호(10분 · 한 번)를 만든다. 어른의 새 폰이면 이전 폰이 허락해야 받는다. 마치면 함께 쓰는 방에 한 줄이 남는다.
"""

import hashlib
import secrets
from datetime import datetime, timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import errors, knobs, moves, people, rows
from .access import Actor, bypass, set_session
from .models import Device, Transfer
from .schema import TABLES


def hours(db: Session | None) -> int:
    return knobs.value(db, "transfer_hours")


def family_minutes(db: Session | None) -> int:
    return knobs.value(db, "family_transfer_minutes")


def _h(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def free_code(db: Session, now: datetime) -> str:
    """열린 옮기기와 겹치지 않는 6자리 번호(수동 옮기기 2단계도 이것을 쓴다)"""
    while True:
        code = f"{secrets.randbelow(10**6):06d}"
        clash = db.scalar(
            sa.select(Transfer.id).where(
                Transfer.code_hash == _h(code), Transfer.status == "open", Transfer.expires_at > now
            )
        )
        if clash is None:
            return code


def create(db: Session, actor: Actor, device: Device, counts: dict[str, int] | None = None) -> dict:
    """예전 폰(X7t)이 번호 · QR을 받는다. 앞서 받은 열린 번호는 닫는다(새 번호 받기).
    counts = 이 폰에 있는 개수(새 폰이 다 받았는지 견줄 때 쓴다)"""
    if not actor.person_id or not device.role:
        raise errors.fail(errors.NO_PERSON)
    now = rows.now()
    db.execute(
        sa.update(Transfer)
        .where(Transfer.from_device_id == str(device.id), Transfer.status == "open")
        .values(status="cancelled")
    )
    token = secrets.token_urlsafe(32)
    code = free_code(db, now)
    t = Transfer(
        person_id=actor.person_id,
        from_device_id=str(device.id),
        token_hash=_h(token),
        code_hash=_h(code),
        status="open",
        expires_at=now + timedelta(hours=hours(db)),
        count_json=counts,
    )
    db.add(t)
    db.flush()
    return {
        "transfer_id": str(t.id),
        "qr": f"dana-transfer:{token}",
        "code": code,
        "expires_at": rows.to_json("timestamptz", t.expires_at),
    }


def create_for_family(db: Session, actor: Actor, device: Device, person_id: str) -> dict:
    """M2 X3 '새 폰 이어 주기': 이어진 가족(환자 · 아이 · 보호자)의 새 폰이 넣을 번호(10분 · 한 번)를 만든다.
    아이 폰은 만들 수 없다(보호자가 이어 준다). 이어진 폰이 없는 가상 환자는 폰 잇기 초대를 쓴다.
    환자의 새 폰은 '대신 적기'가 켜진 보호자만 만든다(명세 v4.116)."""
    if not actor.person_id or not device.role:
        raise errors.fail(errors.NO_PERSON)
    if actor.is_child_phone or person_id == actor.person_id or not moves.may_help(db, actor.person_id, person_id):
        raise errors.fail(errors.FORBIDDEN)
    now = rows.now()
    with bypass(db):
        old = db.scalar(
            sa.select(Device)
            .where(
                Device.person_id == person_id,
                Device.revoked_at.is_(None),
                Device.moving_until.is_(None),
                Device.role.is_not(None),
                ~Device.token_hash.startswith("server-"),
            )
            .order_by(Device.created_at.desc())
            .limit(1)
        )
        if old is None:
            raise errors.fail(errors.TRANSFER_NO_PHONE)
        # 같은 가족에게 열린 가족 도움 번호는 하나만(새로 만들면 앞 번호는 바로 못 씀)
        db.execute(
            sa.update(Transfer)
            .where(Transfer.person_id == person_id, Transfer.method == "family", Transfer.status == "open")
            .values(status="cancelled")
        )
        token = secrets.token_urlsafe(32)
        code = free_code(db, now)
        t = Transfer(
            person_id=person_id,
            from_device_id=str(old.id),
            method="family",
            token_hash=_h(token),
            code_hash=_h(code),
            status="open",
            expires_at=now + timedelta(minutes=family_minutes(db)),
            note=f"도움 {actor.person_id}",
        )
        db.add(t)
        db.flush()
    return {
        "transfer_id": str(t.id),
        "qr": f"dana-transfer:{token}",
        "code": code,
        "expires_at": rows.to_json("timestamptz", t.expires_at),
    }


def claim(
    db: Session,
    actor: Actor,
    device: Device,
    *,
    qr: str | None,
    code: str | None,
    two_step: bool = False,
    can_wait: bool = False,
) -> tuple[dict, list[tuple[str, str]]]:
    """새 폰(O03a)이 QR 또는 번호로 받는다. (답, 커밋 뒤 신호 보낼 폰)을 돌려준다.
    가족이 어른의 새 폰을 연결해 주는 번호면 바로 받지 않고 이전 폰에 묻는다(답 = {"ask": 옮기기 id})"""
    if actor.person_id:
        raise errors.fail(errors.PERSON_ALREADY)
    now = rows.now()
    if code is not None and people.tries_over(db, device, now):
        raise errors.fail(errors.TRANSFER_LOCKED, db=db)
    if qr is not None:
        token = qr.removeprefix("dana-transfer:")
        t = db.scalar(sa.select(Transfer).where(Transfer.token_hash == _h(token)))
    else:
        t = db.scalar(sa.select(Transfer).where(Transfer.code_hash == _h(code or ""), Transfer.status == "open"))
    taken = t is not None and t.asked_at is not None and str(t.to_device_id) != str(device.id)
    if t is None or t.status != "open" or taken or rows._aware(t.expires_at) <= now:
        if code is not None:
            people._count_fail(db, device, now)
        raise errors.fail(errors.TRANSFER_NOT_FOUND, db=db)
    people.refuse_kid_on_iphone(db, device, str(t.person_id))
    if moves.needs_ask(db, t):
        if not can_wait:  # 묻고 기다리는 화면이 없는 옛 앱
            raise errors.fail(errors.UPDATE_REQUIRED)
        return moves.ask(db, device, t, now)
    if t.method not in ("manual", "family"):
        t.method = "qr" if qr is not None else "code"
    return _take(db, actor, device, t, now, two_step=two_step)


def take(
    db: Session, actor: Actor, device: Device, transfer_id: str, *, two_step: bool
) -> tuple[dict, list[tuple[str, str]]]:
    """이전 폰이 허락한 뒤 새 폰이 받는다(O03w → O03v)"""
    if actor.person_id:
        raise errors.fail(errors.PERSON_ALREADY)
    now = rows.now()
    return _take(db, actor, device, moves.allowed(db, device, transfer_id, now), now, two_step=two_step)


def _take(
    db: Session, actor: Actor, device: Device, t: Transfer, now: datetime, *, two_step: bool
) -> tuple[dict, list[tuple[str, str]]]:
    old = db.get(Device, t.from_device_id) if t.from_device_id else None
    role = (old.role if old else None) or "guardian_phone"
    pid = str(t.person_id)
    with bypass(db):
        p = TABLES["person"]
        alive = db.execute(sa.select(p.c.id).where(p.c.id == pid, p.c.deleted_at.is_(None))).first()
    if alive is None:
        raise errors.fail(errors.TRANSFER_NOT_FOUND, db=db)

    actor.person_id = pid
    set_session(db, person_ids={pid}, me=pid, device=actor.device_id)
    device.code_fail_count = 0
    device.code_fail_since = None
    people.attach_device(db, device, pid, role)
    if old is not None:
        _copy_setting(db, str(old.id), str(device.id), pid)
    if two_step:
        return {"person_id": pid, "role": role, "moving": True}, moves.begin(db, device, t, now)
    phones = moves.fold_others(db, device, pid, now)
    t.status = "used"
    t.used_at = now
    t.to_device_id = str(device.id)
    return {"person_id": pid, "role": role}, phones + moves.close(db, device, t, now)


def _manual_done(db: Session, t: Transfer) -> None:
    """수동 옮기기(관리자 N6)를 새 폰이 받으면: 근거 문의에 '옮겼어요' 답 + 상태 '해결됐어요'(종료)"""
    from . import support
    from .models import SupportTicket

    with bypass(db):
        ticket = (
            db.scalar(sa.select(SupportTicket).where(SupportTicket.ref_no == t.ref_ticket)) if t.ref_ticket else None
        )
        if ticket is None:
            return
        support.operator_reply(
            db, str(ticket.id), "새 폰으로 옮겼어요. 기록 · 약 · 가족 연결이 새 폰에서 그대로 연결돼요."
        )
        support.set_stage(db, str(ticket.id), "closed")
        db.flush()
        support.push_owner(db, str(ticket.person_id))


# 폰마다 둔 설정(조용한 시간 · 밤 닫기 등)은 새 폰에 그대로
_SETTING_SKIP = {"id", "device_id", "version", "seq", "created_at", "updated_at", "updated_by", "updated_device"}


def _copy_setting(db: Session, old_id: str, new_id: str, pid: str) -> None:
    ds = TABLES["device_setting"]
    with bypass(db):
        src = db.execute(sa.select(ds).where(ds.c.device_id == old_id, ds.c.deleted_at.is_(None))).first()
        dst = db.execute(sa.select(ds).where(ds.c.device_id == new_id)).first()
    if src is None or dst is None:
        return
    values = {k: v for k, v in src._mapping.items() if k not in _SETTING_SKIP and k in ds.c and k != "deleted_at"}
    if values:
        rows.update(
            db,
            "device_setting",
            str(dst.id),
            values,
            version=dst.version,
            actor_person=pid,
            actor_device=new_id,
            person_id=None,
        )
