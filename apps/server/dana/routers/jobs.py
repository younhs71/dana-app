"""주기 작업(내부). 스케줄러(GitHub Actions 일정·Container Apps Job)가 5분마다 부른다."""

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import alerts, crypto, drugs, erase, push, support
from ..access import Actor, bypass, current_actor, require_person
from ..db import get_db
from ..deps import current_device, require_internal
from ..models import Device

router = APIRouter(tags=["jobs"])


@router.post("/internal/jobs/tick", dependencies=[Depends(require_internal)])
def tick(db: Session = Depends(get_db)) -> dict:
    out = alerts.tick(db)
    with bypass(db):  # 지운 지 30일 지난 사람의 기록·키 파기(보안설계서 10장)
        out["erased"] = erase.purge(db)
        # 1년 지난 문의 · 오류 신고와 사진(FR-COM-008)
        out["support_purged"] = support.purge(db)
        # 운영자 묶음 메일(하루 한 번, 9시 뒤)
        out["support_digest"] = support.digest(db)
    db.commit()
    return out


@router.post("/internal/jobs/drugs", dependencies=[Depends(require_internal)])
def drug_batch(db: Session = Depends(get_db)) -> dict:
    """약 목록(공공데이터) 밤 배치(Azure 예약 작업 23:00·01:00): 시간 예산 안에서 이어 받기"""
    try:
        out = drugs.step(db)
    except Exception as e:  # noqa: BLE001 — 배치 실패는 다음 호출에 이어 감
        db.rollback()
        out = {"error": type(e).__name__}
    return {"step": out, "status": drugs.status(db)}


@router.get("/internal/jobs/drugs/status", dependencies=[Depends(require_internal)])
def drug_status(db: Session = Depends(get_db)) -> dict:
    """약 목록 배치 상태만 읽기(원천을 부르지 않음). batch-status 작업이 아침에 본다"""
    return {"status": drugs.status(db)}


class PushIn(BaseModel):
    token: str = Field(min_length=10, max_length=4096)


@router.post("/v1/devices/push", status_code=204)
def set_push_token(
    body: PushIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> None:
    """FCM 토큰(사람 키로 암호화해 저장, 보안설계서 4장)"""
    me = require_person(actor)
    keys = crypto.keys_for(db, me)
    device.push_token = crypto.encrypt(keys, "device", "push_token", str(device.id), body.token)
    db.commit()


@router.post("/v1/devices/push/test")
def push_test(
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """더보기 › 알림 › '알림 시험 보내기': 이 폰으로 시험 신호 하나. 어느 단계에서 막혔는지만 돌려준다"""
    me = require_person(actor)
    fcm = push.tester()
    if fcm is None:
        return {"ok": False, "step": "server"}
    if not device.push_token:
        return {"ok": False, "step": "token"}
    try:
        keys = crypto.keys_for(db, me, create=False)
        token = crypto.decrypt(keys, "device", "push_token", str(device.id), bytes(device.push_token))
    except Exception:  # noqa: BLE001
        return {"ok": False, "step": "token"}
    ok, reason = fcm.try_send(token, "test")
    return {"ok": ok, "step": "fcm", "reason": reason}
