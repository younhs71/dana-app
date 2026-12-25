"""운영 상태판(SRV-ADM-02 · 화면 A0) · 약 배치 구간 다시 돌리기.

카드: 서버 · tick · 약 배치 · 푸시 실패 · 동기화 지연(426 업데이트 대기 따로) · 정합성 점검 · 미처리 문의 · Azure 비용.
응답에는 가명 ID · 상태 · 건수 · 시각 · 오류 코드만(이름 · 병 · 약 · 증상 · 문의 본문 없음).
"""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import appver, cost, drugs, errors, history, support
from ...access import bypass
from ...code_word import Words
from ...db import get_db, ping
from ...models import AppPolicy, Device, JobRun, PushLog, SupportAttachment, SupportTicket
from ...schema import SYNC_TABLES, TABLES
from .auth import Admin, current_admin, record

router = APIRouter()
SEOUL = ZoneInfo("Asia/Seoul")
LAG = timedelta(hours=2)  # 동기화 지연: 2시간 넘게 새 줄을 받아 가지 않은 폰
CLOSE_LAG = timedelta(minutes=30)  # 정합성 점검: 닫힌 물음이 30분 넘게 상대 폰에 안 감
ROLE_WORD = {"patient_phone": "환자 폰", "guardian_phone": "보호자 폰"}
OPEN = ("received", "checking")


def _iso(t: object) -> str | None:
    return history.as_iso(t)


def _guarded(db: Session, person_id: str) -> set[str]:
    cl = TABLES["care_link"]
    ids = {person_id}
    for (pid,) in db.execute(sa.select(cl.c.person_id).where(cl.c.guardian_id == person_id, cl.c.deleted_at.is_(None))):
        ids.add(str(pid))
    return ids


def newest_seq(db: Session, person_ids: set[str]) -> int:
    """이 사람들(폰이 보는 사람)의 줄 가운데 가장 큰 서버 순번"""
    top = 0
    for table in SYNC_TABLES:
        t = TABLES[table]
        if "person_id" not in t.c or "seq" not in t.c:
            continue
        v = db.execute(sa.select(sa.func.max(t.c.seq)).where(t.c.person_id.in_(person_ids))).scalar()
        top = max(top, int(v or 0))
    return top


def sync_lag(db: Session, at: datetime) -> dict:
    """2시간 넘게 새 줄을 받아 가지 않은 폰. 앱 판이 정책보다 낮아 426을 받는 폰은 '업데이트 대기'로 따로 센다(IX-10)"""
    policy = db.get(AppPolicy, 1)
    min_native = policy.min_native if policy else 1
    lag, wait = [], 0
    for dev in db.scalars(
        sa.select(Device).where(
            Device.revoked_at.is_(None), Device.person_id.is_not(None), Device.last_pull_at.is_not(None)
        )
    ):
        pulled = history.aware(dev.last_pull_at)
        if pulled is None or at - pulled < LAG:
            continue
        if newest_seq(db, _guarded(db, str(dev.person_id))) <= int(dev.last_pull_seq or 0):
            continue  # 받아 갈 것이 없었다
        ver = appver.parse(dev.app_version)
        if ver is not None and ver.native < min_native:
            wait += 1
            continue
        lag.append(dev)
    first = None
    if lag:
        d = lag[0]
        first = {
            "household": history.household(db, str(d.person_id)),
            "device": history.short("D", d.id, 2),
            "role_word": ROLE_WORD.get(d.role or "", "폰"),
        }
    return {"count": len(lag), "upgrade_wait": wait, "first": first}


def unsynced_closes(db: Session, at: datetime) -> list[dict]:
    """정합성 점검: 보호자가 대신 적어 닫힌 물음(closed_silent)을 30분 넘게 그 사람 폰이 받아 가지 않은 것(7일 안)"""
    cm = TABLES["chat_message"]
    out = []
    since = at - timedelta(days=7)
    for q in db.execute(
        sa.select(cm.c.id, cm.c.person_id, cm.c.subject_key, cm.c.seq, cm.c.updated_at)
        .where(cm.c.state == "closed_silent", cm.c.updated_at >= since, cm.c.updated_at <= at - CLOSE_LAG)
        .order_by(cm.c.updated_at.desc())
    ):
        for dev in db.scalars(
            sa.select(Device).where(
                Device.person_id == q.person_id, Device.revoked_at.is_(None), Device.last_pull_seq.is_not(None)
            )
        ):
            if int(dev.last_pull_seq or 0) < int(q.seq):
                out.append(
                    {
                        "event_id": q.subject_key,
                        "household": history.household(db, str(q.person_id)),
                        "device_id": str(dev.id),
                        "device": history.short("D", dev.id, 2),
                        "closed_at": _iso(q.updated_at),
                        "pulled_at": _iso(dev.last_pull_at),
                    }
                )
                break
    return out


def _tick(db: Session) -> dict | None:
    run = db.scalar(sa.select(JobRun).where(JobRun.job == "tick").order_by(JobRun.started_at.desc()).limit(1))
    if run is None:
        return None
    s = history.job_summary(run)
    return {
        "at": _iso(run.started_at),
        "result": run.result,
        "error": run.error_code,
        "no_record": s.get("no_record", 0),
        "sc03": s.get("sc03", 0),
        "sc13": s.get("sc13", 0),
    }


def drug_runs(db: Session, at: datetime, limit: int = 3) -> list[dict]:
    """약 배치 최근 실행(원천마다 한 줄). 멈춘 구간이 있으면 '그 구간만 다시'"""
    out = []
    words = Words(db)
    today = at.astimezone(SEOUL).date().isoformat()
    for run in db.scalars(
        sa.select(JobRun).where(JobRun.job == "drugs").order_by(JobRun.started_at.desc()).limit(limit)
    ):
        s = history.job_summary(run)
        stopped = s.get("stopped_at")
        key = f"drugs:{run.source}:{stopped}:{today}" if stopped else None
        rerun_done = key is not None and db.scalar(sa.select(JobRun.id).where(JobRun.dedupe_key == key)) is not None
        out.append(
            {
                "id": run.id,
                "started_at": _iso(run.started_at),
                "source": run.source,
                "source_word": words.word("job_run.source", run.source),
                "range_from": run.range_from,
                "range_to": run.range_to,
                "rows": run.rows_done,
                "result": run.result,
                "error": run.error_code,
                "error_word": words.reason("job_run.error_code", run.error_code),
                "last": s.get("last"),
                "stopped_at": stopped,
                "run_by": run.run_by,
                "can_rerun": bool(stopped) and not rerun_done,
            }
        )
    return out


def _drugs_card(runs: list[dict]) -> dict:
    bad = [r for r in runs if r["result"] in ("partial", "fail")]
    if not runs:
        return {"result": None, "failed": 0, "first": None}
    first = None
    if bad:
        r = bad[0]
        first = {"source_word": r["source_word"], "stopped_at": r["stopped_at"], "last": r["last"]}
    return {"result": "partial" if bad else "ok", "failed": len(bad), "first": first}


def _cost(db: Session) -> dict:
    run = cost.latest(db)
    credit = cost.credit(db)
    if run is None:
        return {"state": "none", "credit": credit}
    s = history.job_summary(run)
    return {
        "state": "ok" if run.result == "ok" else "fail",
        "read_at": _iso(run.started_at),
        "actual": s.get("actual"),
        "forecast": s.get("forecast"),
        "currency": s.get("currency"),
        "asof": s.get("asof"),
        "credit": credit,
    }


def _tickets(db: Session) -> dict:
    q = sa.select(SupportTicket).where(SupportTicket.status.in_(OPEN)).order_by(SupportTicket.created_at)
    items = list(db.scalars(q))
    first = None
    if items:
        t = items[0]
        photos = db.execute(
            sa.select(sa.func.count()).select_from(SupportAttachment).where(SupportAttachment.ticket_id == t.id)
        ).scalar_one()
        first = {
            "ref_no": t.ref_no,
            "kind": t.kind,
            "category_word": Words(db).word("support_ticket.category", t.category),
            "photos": int(photos),
            "urgent": support.urgent(t.kind, t.category),
        }
    return {"open": len(items), "first": first}


@router.get("/status")
def status(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    at = datetime.now(UTC)
    day = at - timedelta(hours=24)
    with bypass(db):  # 운영 집계(사람 표는 건수 · 순번만 읽는다)
        pushes = db.execute(sa.select(PushLog.ok, sa.func.count()).where(PushLog.at >= day).group_by(PushLog.ok)).all()
        push_total = sum(int(n) for _, n in pushes)
        push_fail = sum(int(n) for ok, n in pushes if not ok)
        lag = sync_lag(db, at)
        closes = unsynced_closes(db, at)
        tickets = _tickets(db)
        runs = drug_runs(db, at)
        out = {
            "now": _iso(at),
            "server": {"ok": ping(), "errors_24h": history.errors_since(db, day)},
            "er14_24h": history.errors_since(db, day, "/v1/drugs"),
            "tick": _tick(db),
            "drugs": _drugs_card(runs),
            "push": {"failed": push_fail, "total": push_total},
            "sync_lag": lag,
            "consistency": {"count": len(closes), "first": closes[0] if closes else None},
            "tickets": tickets,
            "cost": _cost(db),
            "drug_runs": runs,
        }
        db.commit()  # 처음 물은 가구의 가명(household_alias)
    return out


class RerunIn(BaseModel):
    source: str = Field(pattern="^(item|pill|easy)$")
    reason: str = Field(default="", max_length=500)


@router.post("/jobs/drugs/rerun")
def rerun(body: RerunIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """멈춘 구간만 다시(그 원천만, 멈춘 쪽부터). 중복 방지 키 = 원천 · 멈춘 쪽 · 서울 날짜. 이유 필수 → 감사"""
    if not body.reason.strip():
        raise errors.fail(errors.ADMIN_NEED_REASON)
    at = datetime.now(UTC)
    runs = [r for r in drug_runs(db, at, limit=10) if r["source"] == body.source and r["stopped_at"]]
    if not runs:
        raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
    stopped = runs[0]["stopped_at"]
    key = f"drugs:{body.source}:{stopped}:{at.astimezone(SEOUL).date().isoformat()}"
    target = f"{Words(db).word('job_run.source', body.source)} {stopped}쪽~"
    if db.scalar(sa.select(JobRun.id).where(JobRun.dedupe_key == key)) is not None:
        record(db, admin, action="drugs_rerun", target=target, reason=body.reason, ok=False)
        db.commit()
        raise errors.fail(errors.ADMIN_ALREADY_RERUN)
    token = history.DRUG_SPANS.set({})
    try:
        try:
            step = drugs.step(db, only=body.source)
        except Exception as e:  # noqa: BLE001 — 원천 실패는 결과로 돌려준다
            db.rollback()
            step = {"error": type(e).__name__}
        spans = history.DRUG_SPANS.get() or {}
    finally:
        history.DRUG_SPANS.reset(token)
    made = history.record_drugs(db, spans, at, run_by="admin", admin_id=admin.id, dedupe_key=key)
    if not made:  # 받을 쪽이 없었거나(키 없음 등) 아무것도 못 함 — 그래도 키는 잡아 두어 두 번 돌지 않게
        run = history.job_begin(
            db, "drugs", source=body.source, run_by="admin", admin_id=admin.id, dedupe_key=key, range_from=stopped
        )
        skipped = "skipped" in step
        history.job_end(
            db,
            run,
            "skipped" if skipped else "fail",
            error_code=str(step.get("skipped") or step.get("error") or "")[:40] or None,
        )
        made = [run]
    ok = all(r.result == "ok" for r in made)
    record(db, admin, action="drugs_rerun", target=target, reason=body.reason, ok=ok)
    db.commit()
    return {
        "ok": ok,
        "runs": [
            {
                "id": r.id,
                "result": r.result,
                "range_from": r.range_from,
                "range_to": r.range_to,
                "rows": r.rows_done,
                "error": r.error_code,
            }
            for r in made
        ],
    }
