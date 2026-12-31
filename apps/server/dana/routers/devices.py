"""기기 등록과 내 정보 (도메인: 기기·사람)."""

import secrets

from fastapi import APIRouter, Depends, Header, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import appver, errors, moves, newcomers, phone_model, rows, sync
from ..access import load_actor
from ..db import get_db
from ..deps import current_device, released_device, token_hash
from ..models import Device
from .sync import Change

router = APIRouter(prefix="/v1", tags=["devices"])


class DeviceCreated(BaseModel):
    device_id: str
    token: str


class Me(BaseModel):
    device_id: str
    app_version: str | None
    person_id: str | None = None
    role: str | None = None
    # 옮기는 중인 새 폰: 받기만 하고 약 알람을 걸지 않는다 / 이 폰에 물을 것이 있으면 그 옮기기 id(N5j · O00q)
    moving: bool = False
    move_ask: str | None = None


@router.post("/devices", status_code=201, response_model=DeviceCreated)
def register_device(
    request: Request,
    x_dana_app: str | None = Header(default=None),
    user_agent: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> DeviceCreated:
    """새 기기에 토큰을 준다. 토큰은 이 응답에서 한 번만 보이고 서버에는 해시만 남는다."""
    if newcomers.too_many(db, request.headers.get("x-forwarded-for")):
        raise errors.fail(errors.DEVICE_TOO_MANY)
    token = secrets.token_urlsafe(32)
    ver = appver.parse(x_dana_app)
    device = Device(
        token_hash=token_hash(token),
        app_version=x_dana_app if ver else None,
        platform=ver.platform if ver else "android",
        phone_model=phone_model.from_ua(user_agent),
    )
    db.add(device)
    db.commit()
    return DeviceCreated(device_id=str(device.id), token=token)


@router.get("/me", response_model=Me)
def read_me(device: Device = Depends(current_device), db: Session = Depends(get_db)) -> Me:
    return Me(
        device_id=str(device.id),
        app_version=device.app_version,
        person_id=str(device.person_id) if device.person_id else None,
        role=device.role,
        moving=device.moving_until is not None,
        move_ask=moves.ask_id(db, device),
    )


class AlarmIn(BaseModel):
    """폰이 읽은 실제 상태. next = 다음 약 알림이 걸렸는지(걸 약이 없으면 비움)"""

    notify: bool
    exact: bool
    next: bool | None = None


@router.post("/devices/alarm", status_code=204)
def set_alarm_state(body: AlarmIn, device: Device = Depends(current_device), db: Session = Depends(get_db)) -> None:
    """약 알림이 울릴 수 있는 상태인지(운영팀이 '알림이 안 와요'를 볼 때). 약 이름 · 시각은 받지 않는다"""
    moves.alarm_state(device, notify_ok=body.notify, exact_ok=body.exact, next_ok=body.next)
    db.commit()


class HandoverIn(BaseModel):
    changes: list[Change] = Field(default_factory=list)
    # 마지막 묶음: 이 답을 받으면 폰은 비운다. 그 뒤로는 더 받지 않는다
    done: bool = False


@router.post("/devices/handover")
def handover_push(body: HandoverIn, device: Device = Depends(released_device), db: Session = Depends(get_db)) -> dict:
    """이어받아 풀린 이전 폰이 안 보낸 기록을 마지막으로 올린다(FR-PLT-027). 규칙은 평소 보내기와 같다.
    받기는 없다. 다 올린 뒤 답이 끊겨 다시 보내면 아무것도 넣지 않고 done만 돌려준다."""
    if device.handover_done_at is not None:
        return {"results": [], "done": True}
    if len(body.changes) > sync.MAX_PUSH:
        raise errors.fail(errors.SYNC_TOO_MANY)
    actor = load_actor(db, device)
    results = sync.push(db, actor, [c.model_dump() for c in body.changes]) if body.changes else []
    if body.done:
        device.handover_done_at = rows.now()
        db.commit()
    return {"results": results, "done": body.done}
