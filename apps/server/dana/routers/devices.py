"""기기 등록과 내 정보 (도메인: 기기·사람)."""

import secrets

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .. import appver
from ..db import get_db
from ..deps import current_device, token_hash
from ..models import Device

router = APIRouter(prefix="/v1", tags=["devices"])


class DeviceCreated(BaseModel):
    device_id: str
    token: str


class Me(BaseModel):
    device_id: str
    app_version: str | None
    person_id: str | None = None
    role: str | None = None


@router.post("/devices", status_code=201, response_model=DeviceCreated)
def register_device(x_dana_app: str | None = Header(default=None), db: Session = Depends(get_db)) -> DeviceCreated:
    """새 기기에 토큰을 준다. 토큰은 이 응답에서 한 번만 보이고 서버에는 해시만 남는다."""
    token = secrets.token_urlsafe(32)
    device = Device(token_hash=token_hash(token), app_version=x_dana_app if appver.parse(x_dana_app) else None)
    db.add(device)
    db.commit()
    return DeviceCreated(device_id=str(device.id), token=token)


@router.get("/me", response_model=Me)
def read_me(device: Device = Depends(current_device)) -> Me:
    return Me(
        device_id=str(device.id),
        app_version=device.app_version,
        person_id=str(device.person_id) if device.person_id else None,
        role=device.role,
    )
