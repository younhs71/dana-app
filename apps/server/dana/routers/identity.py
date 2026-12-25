"""Google 계정 연결 · 쓰던 기록 불러오기 (도메인: 회원 IDN, 묶음 IDN-1 · 설계 v4.1 5.3).

화면(IDN-3): OP5a · OG1 · AC1 · AC2(가입), O03 › 기존 사용자 · O03r(불러오기), X7g(계정 · 끊기).
ID 토큰은 본문으로만 받는다(주소 · 로그에 남기지 않음).
"""

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import errors, identity
from ..access import Actor, current_actor
from ..db import get_db
from ..deps import current_device
from ..models import Device

router = APIRouter(prefix="/v1/identity", tags=["identity"])


class TokenIn(BaseModel):
    id_token: str = Field(min_length=10, max_length=4096)


class PreviewIn(TokenIn):
    # AC2 '예전 기록으로 가기'(IDN-3): 이미 사람이 있는 폰이 같은 역할의 예전 기록으로 바꾼다
    switch: bool = False


class TicketIn(BaseModel):
    ticket: str = Field(min_length=20, max_length=120)


@router.get("")
def read_identity(actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """X7g '계정': 연결돼 있나 · 가린 주소 · 연결한 때"""
    return identity.status(db, actor)


@router.post("/google")
def link_google(
    body: TokenIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """가입(연결): 이 폰의 사람에 Google 계정을 잇는다. 같은 계정 다시 보내면 성공(멱등).
    IDN0002 이미 다른 기록에 연결됨(can_return = 같은 역할이라 '예전 기록으로 돌아가기' 가능)
    · IDN0003 이 기록은 다른 계정"""
    try:
        out = identity.link(db, actor, device, body.id_token)
    except errors.DanaError as e:
        if e.code == errors.IDN_TAKEN[1]:
            db.commit()  # 충돌 사건 기록(event_trace)만 남긴다 — 그 길에는 다른 쓰기가 없다
        raise
    db.commit()
    return out


@router.delete("/google")
def unlink_google(actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """연결 끊기(P-7g). 가족과 이어진 동안은 IDN0006. 연결이 없으면 그대로 성공"""
    out = identity.unlink(db, actor)
    db.commit()
    return out


@router.post("/restore/preview")
def restore_preview(
    body: PreviewIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """새 폰(사람 없음) Google 로그인 뒤 서버 판단: found = record(요약 + 5분 표) / invite / none.
    switch = 사람 있는 폰이 같은 역할의 예전 기록으로 바꾸기(가족과 이어져 있거나 역할이 다르면 IDN0002)"""
    out = identity.preview(db, actor, device, body.id_token, switch=body.switch)
    db.commit()
    return out


@router.post("/restore")
def restore(
    body: TicketIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """표 확인 → 이 폰이 그 사람 · 역할로 이어지고 같은 역할의 예전 폰은 풀린다(DEV0003)"""
    out = identity.restore(db, actor, device, body.ticket)
    db.commit()
    return out
