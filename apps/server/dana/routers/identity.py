"""Google · 카카오 계정 연결 · 쓰던 기록 불러오기 (도메인: 회원 IDN, 묶음 IDN-1 · 설계 v4.1 5.3).

화면(IDN-3): OP5a · OG1 · AC1 · AC2(가입), O03 › 기존 사용자 · O03r(불러오기), X7g(계정 · 끊기).
ID 토큰은 본문으로만 받는다(주소 · 로그에 남기지 않음).
"""

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import alerts, apple_id, errors, identity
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
    # 이 앱이 카카오 비밀번호를 다시 묻는 창을 열 수 있나(appInfo().kakaoReauth). 옛 앱은 보내지 않는다
    can_reauth: bool = False


class CodeIn(BaseModel):
    code: str = Field(min_length=10, max_length=2048)


class EventIn(BaseModel):
    payload: str = Field(min_length=10, max_length=8192)


class TicketIn(BaseModel):
    ticket: str = Field(min_length=20, max_length=120)
    # 다른 폰의 기록을 이어 쓸 때 카카오 비밀번호를 다시 확인한 토큰(답의 reauth가 참일 때)
    id_token: str | None = Field(default=None, min_length=10, max_length=4096)
    # WDR-2: 받은 것을 확인하고 [옮기기 마치기]를 누르는 앱
    two_step: bool = False


@router.get("")
def read_identity(actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """X7g '계정': 연결돼 있나 · 가린 주소 · 연결한 때"""
    return identity.status(db, actor)


def _link(db: Session, actor: Actor, device: Device, id_token: str, provider: str) -> dict:
    try:
        out = identity.link(db, actor, device, id_token, provider)
    except errors.DanaError as e:
        if e.code == errors.IDN_TAKEN[1]:
            db.commit()  # 충돌 사건 기록(event_trace)만 남긴다 — 그 길에는 다른 쓰기가 없다
        raise
    db.commit()
    return out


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
    return _link(db, actor, device, body.id_token, identity.GOOGLE)


@router.post("/kakao")
def link_kakao(
    body: TokenIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """가입(연결): 이 폰의 사람에 카카오 계정을 잇는다. 답과 오류는 /google과 같다"""
    return _link(db, actor, device, body.id_token, identity.KAKAO)


@router.post("/apple")
def link_apple(
    body: TokenIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """가입(연결): 이 폰의 사람에 Apple 계정을 잇는다(아이폰). 답과 오류는 /google과 같다"""
    return _link(db, actor, device, body.id_token, identity.APPLE)


@router.post("/apple/revoke")
def revoke_apple(body: CodeIn, _: Actor = Depends(current_actor)) -> dict:
    """탈퇴 · 연결 끊기 앞에: 폰이 방금 다시 받은 확인 코드로 Apple 쪽 연결을 끊는다. 못 끊어도 오류가 아니다"""
    return {"ok": apple_id.revoke(body.code) is not None}


@router.post("/apple/events", status_code=204)
def apple_events(body: EventIn, db: Session = Depends(get_db)) -> None:
    """Apple 서버가 부르는 자리(로그인 없음, Apple 서명으로만 믿는다)"""
    identity.apple_event(db, body.payload)
    db.commit()


@router.delete("/google")
@router.delete("/kakao")
@router.delete("/apple")
def unlink(actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """연결 끊기(P-7g). 한 사람은 한 계정만 이으므로 어느 이름으로 와도 그 연결을 끊는다.
    가족과 이어진 동안은 IDN0006. 연결이 없으면 그대로 성공"""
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
    """새 폰(사람 없음) Google · 카카오 로그인 뒤 서버 판단: found = record(요약 + 5분 표) / invite / none.
    switch = 사람 있는 폰이 같은 역할의 예전 기록으로 바꾸기(가족과 이어져 있거나 역할이 다르면 IDN0002)"""
    out = identity.preview(db, actor, device, body.id_token, switch=body.switch, can_reauth=body.can_reauth)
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
    out, phones = identity.restore(db, actor, device, body.ticket, body.id_token, two_step=body.two_step)
    db.commit()
    alerts.signal(db, phones)  # 이전 폰이 바로 알람을 끄고 까닭을 보이게(D-1226-58)
    db.commit()
    return out
