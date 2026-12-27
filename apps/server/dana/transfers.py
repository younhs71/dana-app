"""새 폰으로 옮기기(X7t · O03a, 아키텍처 v4.0 3.2 · AQ-06 · 데이터 사전 transfer).

- 발급(예전 폰): QR 토큰(256비트) + 6자리 번호, transfer_hours(기본 1시간) · 한 번. 새로 받으면 앞 번호는 바로 못 쓴다.
- 받기(새 폰, 아직 사람 없음): QR 또는 번호. 번호를 5번 틀리면 10분 잠금
  (초대 코드와 같은 셈: 폰마다, 그리고 모든 폰을 합쳐서).
  받으면 새 폰이 예전 폰의 사람 · 역할 · 폰 설정으로 이어지고, 예전 폰은 풀린다(DEV0003 → O00r).
- 예전 폰이 없으면(O03b) 운영자 수동 옮기기(method = manual)는 관리자 웹 P0에서.
- M2 가족 도움(정의 v4.2 2.1 · 명세 v4.21 X3 '새 폰 이어 주기', method = family): 이어진 가족 폰이 폰을 바꾸는
  가족의 번호(10분 · 한 번)를 만든다. 새 폰이 O03a에서 넣으면 예전 폰은 풀리고 함께 쓰는 방에 한 줄이 남는다.
"""

import hashlib
import secrets
from datetime import datetime, timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import errors, handover, knobs, people, rows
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


def create(db: Session, actor: Actor, device: Device) -> dict:
    """예전 폰(X7t)이 번호 · QR을 받는다. 앞서 받은 열린 번호는 닫는다(새 번호 받기)."""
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
    )
    db.add(t)
    db.flush()
    return {
        "transfer_id": str(t.id),
        "qr": f"dana-transfer:{token}",
        "code": code,
        "expires_at": rows.to_json("timestamptz", t.expires_at),
    }


def _linked(db: Session, me: str, other: str) -> bool:
    """두 사람이 살아 있는 챙김 관계로 이어졌나(어느 쪽이 보호자든)"""
    cl = TABLES["care_link"]
    with bypass(db):
        q = sa.select(cl.c.id).where(
            cl.c.deleted_at.is_(None),
            sa.or_(
                sa.and_(cl.c.guardian_id == me, cl.c.person_id == other),
                sa.and_(cl.c.guardian_id == other, cl.c.person_id == me),
            ),
        )
        return db.execute(q.limit(1)).first() is not None


def create_for_family(db: Session, actor: Actor, device: Device, person_id: str) -> dict:
    """M2 X3 '새 폰 이어 주기': 이어진 가족(환자 · 아이 · 보호자)의 새 폰이 넣을 번호(10분 · 한 번)를 만든다.
    아이 폰은 만들 수 없다(보호자가 이어 준다). 이어진 폰이 없는 가상 환자는 폰 잇기 초대를 쓴다."""
    if not actor.person_id or not device.role:
        raise errors.fail(errors.NO_PERSON)
    if actor.is_child_phone or person_id == actor.person_id or not _linked(db, actor.person_id, person_id):
        raise errors.fail(errors.FORBIDDEN)
    now = rows.now()
    with bypass(db):
        old = db.scalar(
            sa.select(Device)
            .where(
                Device.person_id == person_id,
                Device.revoked_at.is_(None),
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
    db: Session, actor: Actor, device: Device, *, qr: str | None, code: str | None
) -> tuple[dict, list[tuple[str, str]]]:
    """새 폰(O03a)이 QR 또는 번호로 받는다. (답, 커밋 뒤 신호 보낼 이전 폰)을 돌려준다"""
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
    if t is None or t.status != "open" or rows._aware(t.expires_at) <= now:
        if code is not None:
            people._count_fail(db, device, now)
        raise errors.fail(errors.TRANSFER_NOT_FOUND, db=db)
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
    phones: list[tuple[str, str]] = []
    if old is not None:
        _copy_setting(db, str(old.id), str(device.id), pid)
        phones = handover.release(db, [old], "transfer", now)
    t.status = "used"
    t.used_at = now
    t.to_device_id = str(device.id)
    if t.method == "manual":
        _manual_done(db, t)
    elif t.method == "family":
        _family_line(db, pid, str(device.id), str(t.id))
    else:
        t.method = "qr" if qr is not None else "code"
        handover.family_line(db, pid, str(device.id), str(t.id))
    return {"person_id": pid, "role": role}, phones


def _family_line(db: Session, pid: str, device_id: str, tid: str) -> None:
    """M2: 함께 쓰는 방(환자의 방)에 '○○ 폰이 새 폰으로 바뀌었어요' 한 줄(상대 폰은 받기로 본다)"""
    from . import alerts

    cl = TABLES["care_link"]
    with bypass(db):
        # 옮긴 사람이 보호자면 그가 챙기는 환자의 방, 환자 · 아이면 자기 방
        patient = db.execute(
            sa.select(cl.c.person_id).where(cl.c.guardian_id == pid, cl.c.person_id != pid, cl.c.deleted_at.is_(None))
        ).scalar()
        room_of = str(patient) if patient else pid
        name = alerts._name(db, pid) or "가족"
        alerts._post(
            db, room_of, f"transfer:{tid}", f"{name} 폰이 새 폰으로 바뀌었어요. 예전 폰은 풀렸어요.", device_id
        )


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
