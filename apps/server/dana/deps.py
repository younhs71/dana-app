"""요청마다 쓰는 의존성: 기기 인증, 내부 주소 비밀 확인."""

import hashlib
import hmac
from datetime import UTC, datetime, timedelta

from fastapi import Depends, Header
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import appver, errors, phone_model
from .config import settings
from .db import get_db
from .models import Device

# 마지막 접속 시각은 이 간격보다 자주 고치지 않는다(쓰기 줄이기)
SEEN_EVERY = timedelta(minutes=10)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def current_device(
    authorization: str | None = Header(default=None),
    x_dana_app: str | None = Header(default=None),
    user_agent: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> Device:
    if not authorization or not authorization.startswith("Bearer "):
        raise errors.fail(errors.NO_TOKEN)
    device = db.scalar(select(Device).where(Device.token_hash == token_hash(authorization[7:].strip())))
    if device is None:
        raise errors.fail(errors.UNKNOWN_DEVICE)
    if device.revoked_at is not None:
        from . import handover

        raise handover.refused(db, device)

    now = datetime.now(UTC)
    changed = False
    last_seen = device.last_seen_at
    if last_seen is not None and last_seen.tzinfo is None:  # SQLite는 시간대를 저장하지 않는다
        last_seen = last_seen.replace(tzinfo=UTC)
    if last_seen is None or now - last_seen > SEEN_EVERY:
        device.last_seen_at = now
        changed = True
    ver = appver.parse(x_dana_app)
    if ver and x_dana_app != device.app_version:
        device.app_version = x_dana_app
        device.platform = ver.platform
        changed = True
    model = phone_model.from_ua(user_agent)
    if model and model != device.phone_model:
        device.phone_model = model
        changed = True
    if changed:
        db.commit()
    return device


def released_device(authorization: str | None = Header(default=None), db: Session = Depends(get_db)) -> Device:
    """이어받아 풀린 폰의 마지막 올리기에서만. 아직 풀리지 않은 폰은 평소 길(sync/push)을 쓴다"""
    from . import handover

    if not authorization or not authorization.startswith("Bearer "):
        raise errors.fail(errors.NO_TOKEN)
    device = db.scalar(select(Device).where(Device.token_hash == token_hash(authorization[7:].strip())))
    if device is None:
        raise errors.fail(errors.UNKNOWN_DEVICE)
    if device.revoked_at is None:
        raise errors.fail(errors.FORBIDDEN)
    if device.handover_done_at is None and not handover.can_upload(db, device):
        raise handover.refused(db, device)
    return device


def require_internal(x_dana_internal: str | None = Header(default=None)) -> None:
    """CI만 부르는 내부 주소. 비밀이 설정되지 않았으면 주소 자체가 없는 것처럼 404."""
    secret = settings().internal_secret
    if not secret:
        raise errors.fail(errors.NOT_FOUND)
    if not x_dana_internal or not hmac.compare_digest(x_dana_internal, secret):
        raise errors.fail(errors.FORBIDDEN)
