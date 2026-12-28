"""운영 이력 남기기(관리자 웹 A1 · SRV-ADM-15~18, 데이터 사전 v4.8).

job_run(작업) · push_log(푸시 결과) · event_trace(사건 서버 단계) · device.last_pull_*(받아 감) ·
household_alias(가명 가구) · error_tally(서버 오류 건수). 기록 내용(이름 · 약 · 증상)은 어디에도 넣지 않는다.
이력 남기기가 실패해도 본래 일(알림 · 동기화 · 배치)은 그대로 가야 한다 — 그래서 남기는 쪽은 조용히 실패한다.
"""

import json
import logging
import secrets
from contextvars import ContextVar
from datetime import UTC, datetime, timedelta
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .models import Device, ErrorTally, EventTrace, HouseholdAlias, JobRun, PushLog
from .schema import TABLES

log = logging.getLogger("dana.history")

KEEP = timedelta(days=90)  # 설계안 v4.2 '보관 90일'
PULL_EVERY = timedelta(minutes=10)  # 같은 순번이면 받아 간 때는 10분마다만 고쳐 쓴다(쓰기 줄이기)
# tick 안에서 지금 도는 작업(사건 단계의 참조 'job_run #…')과, 보호자별로 이번에 알릴 사건들
CURRENT_JOB: ContextVar[str | None] = ContextVar("dana_current_job", default=None)
# 약 배치 한 실행 동안 원천별 쪽 범위(drugs.step이 채움)
DRUG_SPANS: ContextVar[dict[str, dict] | None] = ContextVar("dana_drug_spans", default=None)
PENDING: ContextVar[dict[str, list[str]] | None] = ContextVar("dana_pending_events", default=None)


def now() -> datetime:
    return datetime.now(UTC)


def aware(t: datetime | None) -> datetime | None:
    if t is None:
        return None
    return t if t.tzinfo else t.replace(tzinfo=UTC)


# ── 작업 ─────────────────────────────────────────────────────────────


def job_begin(
    db: Session,
    job: str,
    *,
    source: str | None = None,
    run_by: str = "schedule",
    admin_id: str | None = None,
    dedupe_key: str | None = None,
    range_from: int | None = None,
) -> JobRun:
    run = JobRun(
        job=job,
        source=source,
        started_at=now(),
        result="running",
        run_by=run_by,
        admin_id=admin_id,
        dedupe_key=dedupe_key,
        range_from=range_from,
    )
    db.add(run)
    db.flush()
    return run


def job_end(
    db: Session,
    run: JobRun,
    result: str,
    *,
    error_code: str | None = None,
    range_from: int | None = None,
    range_to: int | None = None,
    rows_done: int | None = None,
    summary: dict | None = None,
) -> JobRun:
    run.ended_at = now()
    run.result = result
    run.error_code = (error_code or None) and error_code[:40]
    if range_from is not None:
        run.range_from = range_from
    if range_to is not None:
        run.range_to = range_to
    if rows_done is not None:
        run.rows_done = rows_done
    if summary is not None:
        run.summary = json.dumps(summary, ensure_ascii=False, default=str)[:400]
    return run


def job_summary(run: JobRun | None) -> dict:
    if run is None or not run.summary:
        return {}
    try:
        v = json.loads(run.summary)
    except ValueError:
        return {}
    return v if isinstance(v, dict) else {}


def record_tick(db: Session, out: dict, started: JobRun) -> None:
    """tick 결과 요약을 job_run에 — 숫자만. 모임(cm_) 것은 일이 있던 것만 남겨 칸(400자)을 넘지 않게 한다"""
    keep = {k: v for k, v in out.items() if isinstance(v, int | float) and (v or not k.startswith("cm_"))}
    job_end(db, started, "ok", summary=keep)


def record_drugs(
    db: Session,
    spans: dict,
    started_at: datetime,
    *,
    run_by: str = "schedule",
    admin_id: str | None = None,
    dedupe_key: str | None = None,
) -> list[JobRun]:
    """약 배치 한 실행(DRUG_SPANS에 모은 원천별 범위)을 원천마다 한 줄로.

    범위: {'from': 첫 쪽, 'to': 마지막으로 받은 쪽, 'added': 반영 줄, 'last': 마지막 쪽, 'done': 한 바퀴 끝,
    'error': 멈춘 이유(있으면), 'stopped_at': 멈춘 쪽}. 멈췄으면 그 쪽부터 끝까지가 '하루 전 값 그대로'.
    """
    made: list[JobRun] = []
    for i, (src, v) in enumerate(sorted(spans.items())):
        if not isinstance(v, dict):
            continue
        run = JobRun(
            job="drugs",
            source=src,
            started_at=started_at,
            run_by=run_by,
            admin_id=admin_id,
            dedupe_key=dedupe_key if i == 0 else None,
        )
        db.add(run)
        failed = v.get("error")
        stopped = v.get("stopped_at")
        result = ("partial" if v.get("to") else "fail") if failed else "ok"
        summary: dict[str, Any] = {"last": v.get("last"), "done": bool(v.get("done"))}
        if stopped:
            summary["stopped_at"] = stopped
        job_end(
            db,
            run,
            result,
            error_code=str(failed) if failed else None,
            range_from=v.get("from"),
            range_to=v.get("to"),
            rows_done=v.get("added"),
            summary=summary,
        )
        made.append(run)
    db.flush()
    return made


# ── 푸시 · 사건 ──────────────────────────────────────────────────────


def push_logged(
    db: Session, device_id: str, kind: str, ok: bool, reason: str | None, event_id: str | None = None
) -> PushLog:
    row = PushLog(
        at=now(), device_id=device_id, kind=kind[:20], ok=ok, reason=(reason or "")[:60] or None, event_id=event_id
    )
    db.add(row)
    db.flush()
    return row


def trace(
    db: Session,
    event_id: str,
    step: str,
    *,
    device_id: str | None = None,
    ok: bool = True,
    ref: str | None = None,
    late_min: int | None = None,
    at: datetime | None = None,
) -> None:
    # 가입 · 불러오기 · 탈퇴(identity:…)는 어느 기종에서 했는지도 남긴다(명세 v4.106 '함께 지키는 규칙')
    dev = db.get(Device, device_id) if device_id and event_id.startswith("identity:") else None
    db.add(
        EventTrace(
            event_id=event_id[:80],
            step=step[:30],
            device_id=device_id,
            at=at or now(),
            result="ok" if ok else "fail",
            ref=(ref or None) and ref[:80],
            late_min=late_min,
            phone_model=dev.phone_model if dev is not None else None,
        )
    )


def pending_add(guardian: str, event_id: str) -> None:
    """tick이 보호자에게 알릴 사건을 모아 둔다(ping이 그 보호자 폰에 보낸 결과를 사건에 잇는다)"""
    p = PENDING.get()
    if p is not None:
        p.setdefault(guardian, []).append(event_id)


def pending_for(guardian: str) -> list[str]:
    p = PENDING.get()
    return list(p.get(guardian, [])) if p else []


def pulled(db: Session, device_id: str, next_seq: int) -> None:
    """폰이 받아 간 순번(sync pull의 next). 순번이 같으면 10분마다만 때를 고친다"""
    dev = db.get(Device, device_id)
    if dev is None:
        return
    t = now()
    last = aware(dev.last_pull_at)
    if dev.last_pull_seq == next_seq and last is not None and t - last < PULL_EVERY:
        return
    if dev.last_pull_seq is None or next_seq >= dev.last_pull_seq:
        dev.last_pull_seq = next_seq
    dev.last_pull_at = t
    db.commit()


# ── 가명 가구 ─────────────────────────────────────────────────────────

_ALPHA = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"  # 헷갈리는 0 · O · 1 · I 뺌


def anchor(db: Session, person_id: str) -> str:
    """가구의 기준 사람: 누가 챙기는 사람이면 그 사람, 남을 챙기는 보호자면 처음 이은 사람, 아니면 자기"""
    cl = TABLES["care_link"]
    cared = db.execute(
        sa.select(cl.c.id).where(cl.c.person_id == person_id, cl.c.guardian_id != person_id, cl.c.deleted_at.is_(None))
    ).first()
    if cared is not None:
        return person_id
    first = db.execute(
        sa.select(cl.c.person_id)
        .where(cl.c.guardian_id == person_id, cl.c.person_id != person_id, cl.c.deleted_at.is_(None))
        .order_by(cl.c.created_at)
        .limit(1)
    ).scalar()
    return str(first) if first else person_id


def household(db: Session, person_id: str | None) -> str | None:
    """가명 가구 ID(H-xxx). 처음 물을 때 정하고 그 뒤로 바꾸지 않는다"""
    if not person_id:
        return None
    root = anchor(db, str(person_id))
    found = db.scalar(sa.select(HouseholdAlias.alias).where(HouseholdAlias.person_id == root))
    if found:
        return found
    for _ in range(20):
        alias = "H-" + "".join(secrets.choice(_ALPHA) for _ in range(3))
        if db.scalar(sa.select(HouseholdAlias.id).where(HouseholdAlias.alias == alias)) is None:
            db.add(HouseholdAlias(alias=alias, person_id=root))
            db.flush()
            return alias
    raise RuntimeError("가명 가구 ID를 만들지 못함")  # pragma: no cover


def short(kind: str, ident: str | None, n: int = 3) -> str:
    """가명 표시(화면 alias.ts와 같은 규칙): 사람 P-xxx · 기기 D-xx · 회차 O-xxxx"""
    clean = "".join(ch for ch in str(ident or "") if ch.isalnum()).upper()
    return f"{kind}-{clean[:n]}" if clean else f"{kind}-?"


# ── 서버 오류 건수 ────────────────────────────────────────────────────


def route_group(path: str) -> str:
    parts = [p for p in path.split("/") if p][:2]
    return ("/" + "/".join(parts))[:40] if parts else "/"


def tally(db: Session, status: int | str, path: str) -> None:
    """5xx 하나(code = '500') 또는 업무 오류 코드 하나('FAM0004', A6 ⑫)를 시간 칸에 더한다(같은 칸이면 +1)"""
    hour = now().replace(minute=0, second=0, microsecond=0)
    key = {"hour": hour, "code": str(status)[:20], "route": route_group(path)}
    n = db.execute(
        sa.update(ErrorTally)
        .where(ErrorTally.hour == hour, ErrorTally.code == key["code"], ErrorTally.route == key["route"])
        .values(count=ErrorTally.count + 1)
    ).rowcount
    if not n:
        db.add(ErrorTally(**key, count=1))
    db.commit()


def errors_since(db: Session, since: datetime, route_prefix: str | None = None) -> int:
    q = sa.select(sa.func.coalesce(sa.func.sum(ErrorTally.count), 0)).where(
        ErrorTally.hour >= since, ErrorTally.code.like("5%")
    )
    if route_prefix:
        q = q.where(ErrorTally.route.like(f"{route_prefix}%"))
    return int(db.execute(q).scalar_one())


def codes_since(db: Session, since: datetime) -> dict[str, int]:
    """업무 오류 코드별 건수(A6 ⑫ 7일 건수). 5xx 칸(숫자 코드)은 뺀다"""
    q = (
        sa.select(ErrorTally.code, sa.func.sum(ErrorTally.count))
        .where(ErrorTally.hour >= since, ~ErrorTally.code.like("5%"))
        .group_by(ErrorTally.code)
    )
    return {c: int(n) for c, n in db.execute(q)}


# ── 정리 ─────────────────────────────────────────────────────────────


def purge(db: Session, at: datetime | None = None) -> int:
    """90일 지난 이력 지우기(tick)"""
    cut = (at or now()) - KEEP
    n = 0
    for model, col in (
        (JobRun, JobRun.started_at),
        (PushLog, PushLog.at),
        (EventTrace, EventTrace.at),
        (ErrorTally, ErrorTally.hour),
    ):
        n += db.execute(sa.delete(model).where(col < cut)).rowcount or 0
    return n


def as_iso(t: Any) -> str | None:
    t = aware(t) if isinstance(t, datetime) else t
    return t.isoformat().replace("+00:00", "Z") if isinstance(t, datetime) else None
