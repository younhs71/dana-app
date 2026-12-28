"""새 폰으로 옮기기 (도메인: 기기 DEV). 화면 X7t(예전 폰) · X3 '새 폰 이어 주기'(가족 폰, M2) · O03a(새 폰)."""

import uuid
from datetime import date

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import alerts, errors, moves, transfers
from ..access import Actor, current_actor
from ..db import get_db
from ..deps import current_device
from ..models import Device

router = APIRouter(prefix="/v1", tags=["transfers"])


class ClaimIn(BaseModel):
    qr: str | None = Field(default=None, max_length=120)
    code: str | None = Field(default=None, pattern=r"^\d{6}$")
    # WDR-2: 받은 것을 확인하고 [옮기기 마치기]를 누르는 앱 / 이전 폰의 허락을 기다리는 화면(O03w)이 있는 앱
    two_step: bool = False
    can_wait: bool = False


class Counts(BaseModel):
    """폰에 있는 개수(내용은 없음). 날짜로 쌓이는 것은 폰이 갖고 있는 기간만"""

    meds: int = Field(ge=0)
    doses: int = Field(ge=0)
    symptoms: int = Field(ge=0)
    visits: int = Field(ge=0)
    family: int = Field(ge=0)


class CreateIn(BaseModel):
    counts: Counts | None = None


@router.post("/transfers", status_code=201)
def create_transfer(
    body: CreateIn | None = None,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """X7t 새 번호 받기: QR 내용과 6자리 번호(기본 1시간 · 한 번). 둘 다 이 응답에서만 보인다."""
    out = transfers.create(db, actor, device, body.counts.model_dump() if body and body.counts else None)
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
    """O03a 옮겨오기: 새 폰이 같은 사람으로 이어진다. 이전 폰은 새 폰이 마칠 때 풀린다(옛 앱은 바로)."""
    if bool(body.qr) == bool(body.code):
        raise errors.fail(errors.INVALID_REQUEST)
    out, phones = transfers.claim(
        db, actor, device, qr=body.qr, code=body.code, two_step=body.two_step, can_wait=body.can_wait
    )
    _send(db, phones)
    return out


def _send(db: Session, phones: moves.Phones) -> None:
    """저장한 다음 신호를 보낸다: 받은 폰이 바로 바뀐 상태를 물어보게(D-1226-58)"""
    db.commit()
    alerts.signal(db, phones)
    db.commit()


# ── 이전 폰의 허락(명세 v4.116). 새 폰 O03w · 이전 폰 O00q · 번호를 만든 가족 X3w · X3x ──────────


class TakeIn(BaseModel):
    two_step: bool = False


class AnswerIn(BaseModel):
    allow: bool


@router.get("/moves/ask")
def read_ask(device: Device = Depends(current_device), db: Session = Depends(get_db)) -> dict:
    """이전 폰: 답할 것이 있나(O00q에 보일 값). 없으면 ask = null"""
    return {"ask": moves.ask_of(db, device)}


@router.post("/moves/ask/{transfer_id}", status_code=204)
def answer_ask(
    transfer_id: uuid.UUID, body: AnswerIn, device: Device = Depends(current_device), db: Session = Depends(get_db)
) -> None:
    """이전 폰: [옮기기] · '아니요, 이 폰을 계속 쓸게요'"""
    _send(db, moves.answer(db, device, str(transfer_id), body.allow))


@router.get("/moves/wait/{transfer_id}")
def read_wait(transfer_id: uuid.UUID, device: Device = Depends(current_device), db: Session = Depends(get_db)) -> dict:
    """새 폰(O03w): 허락했나. 이름도 기록도 주지 않는다"""
    return moves.state_for_new(db, device, str(transfer_id))


@router.delete("/moves/wait/{transfer_id}", status_code=204)
def quit_wait(transfer_id: uuid.UUID, device: Device = Depends(current_device), db: Session = Depends(get_db)) -> None:
    """새 폰(O03w): 그만두기"""
    moves.quit_ask(db, device, str(transfer_id))
    db.commit()


@router.post("/moves/take/{transfer_id}")
def take_move(
    transfer_id: uuid.UUID,
    body: TakeIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """새 폰: 허락을 받은 다음 받는다"""
    out, phones = transfers.take(db, actor, device, str(transfer_id), two_step=body.two_step)
    _send(db, phones)
    return out


@router.get("/moves/help/{transfer_id}")
def read_help(transfer_id: uuid.UUID, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """번호를 만든 가족: 새 폰이 번호를 넣었나 · 허락했나 · 허락 없이 옮길 수 있는 때인가"""
    return moves.state_for_helper(db, actor, str(transfer_id))


@router.post("/moves/help/{transfer_id}/force", status_code=204)
def force_move(
    transfer_id: uuid.UUID,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> None:
    """X3x [허락 없이 옮기기]"""
    _send(db, moves.force(db, actor, device, str(transfer_id)))


# ── 새 폰의 확인과 마치기(O03v) ────────────────────────────────────────────────


class CheckIn(Counts):
    since: date  # 폰이 갖고 있는 첫날(폰 기록 보관 기간)
    person_id: str | None = Field(default=None, min_length=8, max_length=40)  # 센 사람(보호자면 챙기는 환자)


@router.post("/moves/check")
def check_move(
    body: CheckIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """받은 개수를 서버와 견준다. 다르면 마칠 수 없다([다시 가져오기])"""
    out = moves.check(db, actor, device, body.since, body.model_dump(exclude={"since", "person_id"}), body.person_id)
    db.commit()
    return out


@router.post("/moves/finish")
def finish_move(
    device: Device = Depends(current_device), actor: Actor = Depends(current_actor), db: Session = Depends(get_db)
) -> dict:
    """[옮기기 마치기]: 이전 폰이 풀린다. 다시 불러도 같다"""
    _send(db, moves.finish(db, actor, device))
    return {"done": True}
