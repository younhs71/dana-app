"""Azure 이번 달 비용(관리자 상태판 A1, 희성님 12/13 카드 A · 설계안 v4.2 '더 필요한 것' Azure 비용).

- 서버 관리 ID로 Cost Management API를 읽는다(범위 = 다나 리소스 그룹, 권한 Cost Management Reader만).
- 실제값(MonthToDate)과 이번 달 추정(forecast)을 6시간마다 한 번 job_run(job=cost) 요약에 남긴다.
- Azure 비용 데이터는 8~24시간 늦게 들어오므로 '실제값 기준 날'(마지막 비용이 잡힌 날)을 같이 둔다.
- 학생 크레딧 잔액은 API로 읽히지 않아 손으로 넣은 값('금액@기준일')을 '수동'으로 보여 준다. A6부터 관리자 웹 ⑪에서
  넣고(admin_setting.cost_credit, 감사 남음), 그 값이 없을 때만 서버 설정값 DANA_COST_CREDIT를 예비로 쓴다.
"""

import calendar
import json
import logging
import urllib.request
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import history
from .config import settings
from .models import AdminSetting, JobRun

log = logging.getLogger("dana.cost")
EVERY = timedelta(hours=6)
API = "2023-11-01"
Post = Callable[[str, dict], dict]


def _token() -> str:
    from azure.identity import ManagedIdentityCredential

    cred = ManagedIdentityCredential(client_id=settings().azure_client_id)
    return cred.get_token("https://management.azure.com/.default").token


def http_post(url: str, body: dict) -> dict:
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST")  # noqa: S310 (고정 https 주소)
    req.add_header("Authorization", f"Bearer {_token()}")
    req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=20) as r:  # noqa: S310
        return json.loads(r.read())


def _rows(data: dict) -> tuple[list[str], list[list]]:
    props = data.get("properties") or {}
    cols = [str(c.get("name", "")) for c in props.get("columns") or []]
    return cols, list(props.get("rows") or [])


def _ymd(v: object) -> date | None:
    s = str(v or "")[:8]
    try:
        return date(int(s[:4]), int(s[4:6]), int(s[6:8]))
    except ValueError:
        return None


def read(scope: str, today: date, post: Post = http_post) -> dict:
    """실제값 · 추정 · 통화 · 실제값 기준 날. 숫자만(리소스 이름 없음)"""
    base = f"https://management.azure.com{scope}/providers/Microsoft.CostManagement"
    agg = {"totalCost": {"name": "Cost", "function": "Sum"}}
    actual = post(
        f"{base}/query?api-version={API}",
        {"type": "ActualCost", "timeframe": "MonthToDate", "dataset": {"granularity": "Daily", "aggregation": agg}},
    )
    cols, rows = _rows(actual)
    ci = {c.lower(): i for i, c in enumerate(cols)}
    total, last_day, currency = 0.0, None, None
    for r in rows:
        cost = float(r[ci.get("cost", 0)] or 0)
        total += cost
        d = _ymd(r[ci["usagedate"]]) if "usagedate" in ci else None
        if cost > 0 and d and (last_day is None or d > last_day):
            last_day = d
        if "currency" in ci:
            currency = str(r[ci["currency"]])
    month_end = today.replace(day=calendar.monthrange(today.year, today.month)[1])
    forecast = None
    try:
        fc = post(
            f"{base}/forecast?api-version={API}",
            {
                "type": "ActualCost",
                "timeframe": "Custom",
                "timePeriod": {"from": f"{today.replace(day=1)}T00:00:00Z", "to": f"{month_end}T23:59:59Z"},
                "dataset": {"granularity": "Daily", "aggregation": agg},
                "includeActualCost": True,
                "includeFreshPartialCost": False,
            },
        )
        fcols, frows = _rows(fc)
        fi = {c.lower(): i for i, c in enumerate(fcols)}
        forecast = round(sum(float(r[fi.get("cost", 0)] or 0) for r in frows), 2)
    except Exception as e:  # noqa: BLE001 — 추정이 안 되면(달 초 데이터 부족 등) 실제값만
        log.info("cost forecast skipped %s", type(e).__name__)
    return {
        "actual": round(total, 2),
        "forecast": forecast,
        "currency": currency,
        "asof": last_day.isoformat() if last_day else None,
    }


CREDIT_KEY = "cost_credit"


def parse_credit(raw: str | None) -> dict | None:
    raw = (raw or "").strip()
    if "@" not in raw:
        return None
    amount, _, on = raw.partition("@")
    try:
        return {"amount": float(amount), "on": date.fromisoformat(on.strip()).isoformat()}
    except ValueError:
        return None


def credit(db: Session | None = None) -> dict | None:
    """크레딧 잔액(수동): 관리자 웹에서 넣은 값(admin_setting) → 없으면 서버 설정값. source로 어디서 왔는지 알린다"""
    if db is not None:
        row = db.get(AdminSetting, CREDIT_KEY)
        got = parse_credit(row.value) if row is not None else None
        if row is not None and got is not None:
            return got | {"source": "admin", "updated_at": history.as_iso(row.updated_at)}
    got = parse_credit(settings().cost_credit)
    return got | {"source": "env"} if got is not None else None


def latest(db: Session) -> JobRun | None:
    return db.scalar(sa.select(JobRun).where(JobRun.job == "cost").order_by(JobRun.started_at.desc()).limit(1))


def refresh_if_due(db: Session, at: datetime | None = None, post: Post = http_post) -> JobRun | None:
    scope = settings().cost_scope
    if not scope:
        return None
    at = at or datetime.now(UTC)
    last = latest(db)
    if last is not None and at - (history.aware(last.started_at) or at) < EVERY:
        return None
    run = history.job_begin(db, "cost")
    run.started_at = at
    try:
        out = read(scope, at.date(), post)
        history.job_end(db, run, "ok", summary=out)
    except Exception as e:  # noqa: BLE001 — 권한 · 네트워크 문제는 카드에 '읽기 실패'로만
        history.job_end(db, run, "fail", error_code=type(e).__name__)
    db.commit()
    return run
