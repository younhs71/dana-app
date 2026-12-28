"""이전 폰 정리(WDR-1, 명세 v4.106 '이전 폰이 서버에 닿을 때' · FR-PLT-013 · 027 · D-1226-58).

- 풀린 폰에 주는 답(DEV0003)에 까닭 · 때 · 새 폰 이름을 함께 넣는다. 번호는 그대로라 옛 앱은 지금처럼 움직인다.
- 다른 폰이 이어받아 풀린 폰은 안 보낸 기록을 마지막으로 한 번 올릴 수 있다(받기는 없음).
  '지워졌어요'(탈퇴 · 보호자가 지움 · 오래 안 씀 · 운영팀이 풂)는 올리지 않는다.
- 이어받는 순간 이전 폰에 '받아 가라' 신호를 보내고, 가족이 있으면 환자 방에 한 줄 남긴다.
"""

from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import alerts, errors, josa, phone_model, rows
from .access import bypass
from .models import Device, PersonErase, Transfer
from .schema import TABLES

# 까닭 가운데 '같은 사람이 새 폰으로 옮김'(device.revoke_reason)
MOVED = ("transfer", "account")


def _alive(db: Session, person_id: str) -> bool:
    p = TABLES["person"]
    return db.execute(sa.select(p.c.id).where(p.c.id == person_id, p.c.deleted_at.is_(None))).first() is not None


def _by_operator(db: Session, device: Device) -> bool:
    """운영팀 수동 옮기기로 끊은 폰인가(잃어버린 폰이라 남의 손에 있을 수 있다 — 기록을 받지 않는다)"""
    q = sa.select(Transfer.id).where(
        Transfer.from_device_id == str(device.id), Transfer.method == "manual", Transfer.step2_at.is_not(None)
    )
    return db.execute(q.limit(1)).first() is not None


def _new_phone(db: Session, device: Device) -> str | None:
    """이 사람 · 역할을 지금 쓰는 폰의 기종 이름"""
    q = (
        sa.select(Device.phone_model)
        .where(
            Device.person_id == device.person_id,
            Device.role == device.role,
            Device.revoked_at.is_(None),
            Device.moving_until.is_(None),
            Device.id != device.id,
            ~Device.token_hash.startswith("server-"),
        )
        .order_by(Device.created_at.desc())
        .limit(1)
    )
    return phone_model.name_of(db, db.scalar(q))


def _why(db: Session, device: Device) -> str:
    """앱이 아는 까닭: transfer · account · erase(본인 탈퇴) · guardian(보호자가 지움) · idle(오래 안 씀) · admin
    · expired(옮기기를 마치지 않은 새 폰) · refused(이전 폰에서 옮기기를 멈춤)"""
    if device.revoke_reason == "expired":
        last = sa.select(Transfer.fail_code).where(Transfer.to_device_id == str(device.id), Transfer.status == "failed")
        code = db.scalar(last.order_by(Transfer.created_at.desc()).limit(1))
        return "refused" if code == "cancelled" else "expired"
    if device.revoke_reason != "erase":
        return device.revoke_reason or "unknown"
    q = sa.select(PersonErase.method).where(PersonErase.person_id == device.person_id)
    method = db.scalar(q.order_by(PersonErase.erased_at.desc()).limit(1))
    return method if method in ("guardian", "idle") else "erase"


def can_upload(db: Session, device: Device) -> bool:
    if device.revoked_at is None or device.revoke_reason not in MOVED or device.handover_done_at is not None:
        return False
    with bypass(db):  # 사람 줄은 행 수준 보안이 막으므로(아직 누구의 요청도 아님) 서버 자신의 일로 읽는다
        return bool(device.person_id and _alive(db, str(device.person_id)) and not _by_operator(db, device))


def answer(db: Session, device: Device) -> dict:
    """DEV0003에 붙이는 값. upload = 안 보낸 기록을 한 번 올려도 되는가"""
    with bypass(db):
        why = _why(db, device)
        return {
            "reason": why,
            "revoked_at": rows.to_json("timestamptz", device.revoked_at),
            "new_phone": _new_phone(db, device) if why in MOVED else None,
            "upload": can_upload(db, device),
        }


def refused(db: Session, device: Device) -> errors.DanaError:
    return errors.fail(errors.REVOKED_DEVICE, **answer(db, device))


def release(db: Session, olds: list[Device], reason: str, now: datetime) -> list[tuple[str, str]]:
    """이전 폰을 푼다. 푸시 주소를 비우기 전에 모아 두었다가 돌려준다(커밋 뒤 alerts.signal)"""
    ids = {str(d.id) for d in olds if d.revoked_at is None}
    people = {str(d.person_id) for d in olds if d.person_id}
    phones: list[tuple[str, str]] = []
    if ids and people:
        with bypass(db):
            phones = [x for x in alerts.phones_of(db, people) if x[0] in ids]
    for old in olds:
        old.revoked_at = now
        old.revoke_reason = reason
        old.push_token = None
    return phones


def family_line(db: Session, pid: str, device_id: str, transfer_id: str) -> None:
    """함께 쓰는 방(환자의 방)에 '○○ 님이 새 폰으로 바꿨어요' 한 줄. 이어진 가족이 없으면 남기지 않는다"""
    cl = TABLES["care_link"]
    with bypass(db):
        # 옮긴 사람이 보호자면 그가 챙기는 환자의 방, 환자 · 아이면 자기 방
        q = sa.select(cl.c.person_id).where(cl.c.deleted_at.is_(None), cl.c.guardian_id != cl.c.person_id)
        room_of = db.execute(q.where(sa.or_(cl.c.guardian_id == pid, cl.c.person_id == pid)).limit(1)).scalar()
        if room_of is None:
            return
        # 보호자는 그 방에서 부르는 말(엄마)로, 환자는 이름으로
        name = alerts._guardian_name(db, str(room_of), pid) if str(room_of) != pid else alerts._name(db, pid)
        body = f"{josa.josa(name or '가족', '가')} 새 폰으로 바꿨어요"
        alerts._post(db, str(room_of), f"transfer:{transfer_id}", body, device_id)
