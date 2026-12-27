"""새 폰으로 옮기기 (도메인: 기기 DEV). 화면 X7t(예전 폰) · X3 '새 폰 이어 주기'(가족 폰, M2) · O03a(새 폰)."""

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import alerts, errors, transfers
from ..access import Actor, current_actor
from ..db import get_db
from ..deps import current_device
from ..models import Device

router = APIRouter(prefix="/v1", tags=["transfers"])


class ClaimIn(BaseModel):
    qr: str | None = Field(default=None, max_length=120)
    code: str | None = Field(default=None, pattern=r"^\d{6}$")


@router.post("/transfers", status_code=201)
def create_transfer(
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """X7t 새 번호 받기: QR 내용과 6자리 번호(기본 1시간 · 한 번). 둘 다 이 응답에서만 보인다."""
    out = transfers.create(db, actor, device)
    db.commit()
    return out


class FamilyIn(BaseModel):
    person_id: str = Field(min_length=8, max_length=40)


@router.post("/transfers/family", status_code=201)
def create_family_transfer(
    body: FamilyIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """X3 '새 폰 이어 주기'(정의 v4.2 M2): 이어진 가족의 새 폰이 넣을 번호(10분 · 한 번). 이 응답에서만 보인다."""
    out = transfers.create_for_family(db, actor, device, body.person_id)
    db.commit()
    return out


@router.post("/transfers/claim")
def claim_transfer(
    body: ClaimIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """O03a 옮겨오기: 새 폰이 같은 사람으로 이어지고 예전 폰은 풀린다."""
    if bool(body.qr) == bool(body.code):
        raise errors.fail(errors.INVALID_REQUEST)
    out, phones = transfers.claim(db, actor, device, qr=body.qr, code=body.code)
    db.commit()
    alerts.signal(db, phones)  # 이전 폰이 바로 알람을 끄고 까닭을 보이게(D-1226-58)
    db.commit()
    return out
