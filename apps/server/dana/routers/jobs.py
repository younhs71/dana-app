"""주기 작업(내부). 스케줄러(GitHub Actions 일정·Container Apps Job)가 5분마다 부른다."""

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import alerts, autofix, cost, crypto, drugs, erase, history, idle, moves, push, support, support_files
from ..access import Actor, bypass, current_actor, require_person
from ..community import daily, notify, signals
from ..db import get_db
from ..deps import current_device, require_internal
from ..models import Device, JobRun

router = APIRouter(tags=["jobs"])


@router.post("/internal/jobs/tick", dependencies=[Depends(require_internal)])
def tick(db: Session = Depends(get_db)) -> dict:
    run = history.job_begin(db, "tick")
    run_id = run.id
    db.commit()
    tokens = (history.CURRENT_JOB.set(run_id), history.PENDING.set({}))
    try:
        out = alerts.tick(db)
        with bypass(db):  # 지운 지 30일 지난 사람의 기록·키 파기(보안설계서 10장)
            out["erased"] = erase.purge(db)
            # 오래 안 쓴 기록(FR-PLT-022): 알림 두 번이 닿은 뒤에만 지운다
            idled, phones = idle.tick(db)
            out.update(idled)
            # 하루 안에 마치지 않은 새 폰은 받은 것을 지우게(WDR-2). 이전 폰은 그대로
            out["moves_expired"], stopped = moves.tick(db)
            phones += stopped
            # 같은 병 모임: 오늘의 질문 올리기 · 어제 불빛과 보관 기간이 지난 말 지우기
            out.update(daily.tick(db))
            # 1년 지난 문의 · 오류 신고와 사진(FR-COM-008)
            out["support_purged"] = support.purge(db)
            # 고친 뒤 30일 · 최대 90일 지난 붙인 사진 · 문서(명세 v4.122)
            out["support_files_purged"] = support_files.purge(db)
            # 운영자 묶음 메일(하루 한 번, 9시 뒤)
            out["support_digest"] = support.digest(db)
            # 오류 신고 자동 처리용 메일(설계안 v4.0): 신고마다 한 통
            out["auto_mailed"] = autofix.mail_new_bugs(db)
            # A1: 90일 지난 운영 이력(job_run · push_log · event_trace · error_tally)
            out["history_purged"] = history.purge(db)
        db.commit()
        signals.flush_alerts(db)
        with bypass(db):
            notify.flush(db)
        db.commit()  # push_log
        if phones:
            with bypass(db):
                alerts.signal(db, phones)
            db.commit()  # push_log
    except Exception as e:
        db.rollback()
        failed = db.get(JobRun, run_id)
        if failed is not None:
            history.job_end(db, failed, "fail", error_code=type(e).__name__)
            db.commit()
        raise
    finally:
        history.CURRENT_JOB.reset(tokens[0])
        history.PENDING.reset(tokens[1])
    done = db.get(JobRun, run_id)
    if done is not None:
        history.record_tick(db, out, done)
        db.commit()
    # A1(희성님 12/13 카드 A): Azure 이번 달 비용은 6시간마다 한 번 읽어 job_run(cost)에 남긴다
    cost.refresh_if_due(db)
    return out


@router.post("/internal/jobs/drugs", dependencies=[Depends(require_internal)])
def drug_batch(db: Session = Depends(get_db)) -> dict:
    """약 목록(공공데이터) 밤 배치(Azure 예약 작업 23:00·01:00): 시간 예산 안에서 이어 받기"""
    own = history.DRUG_SPANS.get() is None  # HTTP로 한 번만 부른 것: 이 호출을 job_run에 남긴다
    token = history.DRUG_SPANS.set({}) if own else None
    started = history.now()
    try:
        try:
            out = drugs.step(db)
        except Exception as e:  # noqa: BLE001 — 배치 실패는 다음 호출에 이어 감
            db.rollback()
            out = {"error": type(e).__name__}
        if own:
            history.record_drugs(db, history.DRUG_SPANS.get() or {}, started)
            db.commit()
    finally:
        if token is not None:
            history.DRUG_SPANS.reset(token)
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
    history.push_logged(db, str(device.id), "test", ok, reason)  # A1
    db.commit()
    return {"ok": ok, "step": "fcm", "reason": reason}
