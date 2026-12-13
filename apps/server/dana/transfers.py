"""새 폰으로 옮기기(X7t · O03a, 아키텍처 v4.0 3.2 · AQ-06 · 데이터 사전 transfer).

- 발급(예전 폰): QR 토큰(256비트) + 6자리 번호, 24시간 · 한 번. 새로 받으면 앞 번호는 바로 못 쓴다.
- 받기(새 폰, 아직 사람 없음): QR 또는 번호. 번호를 5번 틀리면 10분 잠금(초대 코드와 같은 기기별 셈).
  받으면 새 폰이 예전 폰의 사람 · 역할 · 폰 설정으로 이어지고, 예전 폰은 풀린다(DEV0003 → O00r).
- 예전 폰이 없으면(O03b) 운영자 수동 옮기기(method = manual)는 관리자 웹 P0에서.
"""

import hashlib
import secrets
from datetime import datetime, timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import errors, people, rows
from .access import Actor, bypass, set_session
from .models import Device, Transfer
from .schema import TABLES

HOURS = 24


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
        expires_at=now + timedelta(hours=HOURS),
    )
    db.add(t)
    db.flush()
    return {
        "transfer_id": str(t.id),
        "qr": f"dana-transfer:{token}",
        "code": code,
        "expires_at": rows.to_json("timestamptz", t.expires_at),
    }


def claim(db: Session, actor: Actor, device: Device, *, qr: str | None, code: str | None) -> dict:
    """새 폰(O03a)이 QR 또는 번호로 받는다."""
    if actor.person_id:
        raise errors.fail(errors.PERSON_ALREADY)
    now = rows.now()
    if code is not None and people._fail_window(device, now) >= people.CODE_TRIES:
        raise errors.fail(errors.TRANSFER_LOCKED)
    if qr is not None:
        token = qr.removeprefix("dana-transfer:")
        t = db.scalar(sa.select(Transfer).where(Transfer.token_hash == _h(token)))
    else:
        t = db.scalar(sa.select(Transfer).where(Transfer.code_hash == _h(code or ""), Transfer.status == "open"))
    if t is None or t.status != "open" or rows._aware(t.expires_at) <= now:
        if code is not None:
            people._count_fail(db, device, now)
        raise errors.fail(errors.TRANSFER_NOT_FOUND)
    old = db.get(Device, t.from_device_id) if t.from_device_id else None
    role = (old.role if old else None) or "guardian_phone"
    pid = str(t.person_id)
    with bypass(db):
        p = TABLES["person"]
        alive = db.execute(sa.select(p.c.id).where(p.c.id == pid, p.c.deleted_at.is_(None))).first()
    if alive is None:
        raise errors.fail(errors.TRANSFER_NOT_FOUND)

    actor.person_id = pid
    set_session(db, person_ids={pid}, me=pid, device=actor.device_id)
    device.code_fail_count = 0
    device.code_fail_since = None
    people.attach_device(db, device, pid, role)
    if old is not None:
        _copy_setting(db, str(old.id), str(device.id), pid)
        old.revoked_at = now
        old.revoke_reason = "transfer"
        old.push_token = None
    t.status = "used"
    t.used_at = now
    t.to_device_id = str(device.id)
    if t.method == "manual":
        _manual_done(db, t)
    else:
        t.method = "qr" if qr is not None else "code"
    return {"person_id": pid, "role": role}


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
            db, str(ticket.id), "새 폰으로 옮겼어요. 기록 · 약 · 가족 연결이 새 폰에서 그대로 이어져요."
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
