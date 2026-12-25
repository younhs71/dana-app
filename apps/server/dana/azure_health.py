"""Azure가 모은 기록 읽기(희성님 12/26 08:23 결정: 숫자 읽기와 로그 보관소). 서버 멈춤 · DB 끊김의 이유를 볼 때 쓴다.

- 숫자(지표, 무료): 다나 앱(재시작 · 응답 시간 · 요청 · 메모리)과 PostgreSQL(살아 있음 · 연결 수 · 실패한 연결)
- 상태 이력(Resource Health): Azure가 DB를 멈추거나 옮긴 적이 있는지
- 글(로그 보관소 dana-logs): Container Apps가 남긴 재시작 · 점검 실패 이유. 앱이 찍은 글은 보관하지 않는다
읽기만 한다. 서버 관리 ID에 세 자원의 Monitoring Reader만 준다(infra/main.bicep). 하나를 못 읽어도 나머지는 보여 준다.
"""

import json
import re
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from functools import partial
from typing import Any
from zoneinfo import ZoneInfo

from . import diag, errors, history
from .config import settings

KST = ZoneInfo("Asia/Seoul")
ARM = "https://management.azure.com"
LOGS = "https://api.loganalytics.azure.com"
# infra/main.bicep의 자원 이름과 같다
APP_NAME, LOGS_NAME = "dana", "dana-logs"
TIMEOUT_S = 15
KEEP = timedelta(days=30)  # 한 번에 볼 수 있는 가장 긴 기간(로그 보관 기간과 같다)

# (자원, 집계, 지표). 지표마다 되는 집계가 달라 나눠 부른다
METRICS = (
    ("app", "Maximum", "RestartCount,Replicas,ResponseTime,CpuPercentage,MemoryPercentage"),
    ("app", "Total", "Requests"),
    ("db", "Maximum", "active_connections,cpu_percent,memory_percent"),
    ("db", "Minimum", "is_db_alive,cpu_credits_remaining"),
    ("db", "Total", "connections_succeeded,connections_failed"),
)
SYSTEM_LOG = (
    "ContainerAppSystemLogs | project TimeGenerated, Reason, EventSource, ContainerAppName, JobName, "
    f"RevisionName, ReplicaName, Count, Log | order by TimeGenerated desc | take {diag.LIMIT}"
)
Call = Callable[[str, dict | None], dict]


def _call() -> Call:
    from azure.identity import ManagedIdentityCredential

    cred = ManagedIdentityCredential(client_id=settings().azure_client_id)

    def call(url: str, body: dict | None = None) -> dict:
        base = LOGS if url.startswith(LOGS) else ARM
        req = urllib.request.Request(url, data=json.dumps(body).encode() if body else None)  # noqa: S310 (고정 https 주소)
        req.add_header("Authorization", f"Bearer {cred.get_token(f'{base}/.default').token}")
        req.add_header("Content-Type", "application/json")
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:  # noqa: S310
            return json.loads(r.read())

    return call


def window(target: str, days: int, now: datetime) -> tuple[datetime, datetime]:
    """'2026-12-26T00:10/00:40'(한국 시각) → 시작 · 끝. 비우면 지금까지 days일"""
    if not target.strip():
        return now - min(timedelta(days=days), KEEP), now
    m = re.fullmatch(r"(\d{4}-\d\d-\d\d)T(\d\d:\d\d)/(\d\d:\d\d)", target.strip())
    if not m:
        raise errors.fail(errors.INVALID_REQUEST)
    try:
        a, b = (datetime.fromisoformat(f"{m[1]}T{t}").replace(tzinfo=KST) for t in (m[2], m[3]))
    except ValueError as e:
        raise errors.fail(errors.INVALID_REQUEST) from e
    if b <= a:  # 자정을 넘김
        b += timedelta(days=1)
    return a, b


def grain(span: timedelta) -> str:
    """줄 수가 LIMIT을 넘지 않는 가장 촘촘한 간격"""
    minutes = span.total_seconds() / 60
    for name, size in (("PT1M", 1), ("PT5M", 5), ("PT15M", 15), ("PT1H", 60)):
        if minutes / size <= diag.LIMIT:
            return name
    return "PT6H"


def _z(at: datetime) -> str:
    return at.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _when(raw: str) -> Any:
    # 소수점 아래 7자리가 오기도 해서 초까지만 읽는다
    return diag.cell(datetime.fromisoformat(raw[:19]).replace(tzinfo=UTC))


def _metrics(call: Call, rid: str, agg: str, names: str, a: datetime, b: datetime) -> dict[str, dict]:
    q = {
        "api-version": "2023-10-01",
        "metricnames": names,
        "aggregation": agg,
        "interval": grain(b - a),
        "timespan": f"{_z(a)}/{_z(b)}",
    }
    out: dict[str, dict] = {}
    got = call(f"{ARM}{rid}/providers/Microsoft.Insights/metrics?{urllib.parse.urlencode(q)}", None)
    for metric in got.get("value") or []:
        for series in metric.get("timeseries") or []:
            for p in series.get("data") or []:
                v = p.get(agg.lower())
                if v is not None:
                    out.setdefault(_when(p["timeStamp"]), {})[metric["name"]["value"]] = round(v, 2)
    return out


def _health(call: Call, rid: str) -> list[dict]:
    got = call(
        f"{ARM}{rid}/providers/Microsoft.ResourceHealth/availabilityStatuses?api-version=2023-07-01-preview", None
    )
    keys = ("availabilityState", "title", "summary", "reasonType", "reasonChronicity")
    out = []
    for row in got.get("value") or []:
        p = row.get("properties") or {}
        at = p.get("occuredTime") or p.get("occurredTime")
        out.append({"at": _when(at) if at else None} | {k: diag.cell(p.get(k)) for k in keys})
    return out[: diag.LIMIT]


def _logs(call: Call, rid: str, a: datetime, b: datetime) -> list[dict]:
    ws = call(f"{ARM}{rid}?api-version=2023-09-01", None)["properties"]["customerId"]
    got = call(f"{LOGS}/v1/workspaces/{ws}/query", {"query": SYSTEM_LOG, "timespan": f"{_z(a)}/{_z(b)}"})
    t = got["tables"][0]
    names = [c["name"] for c in t["columns"]]
    out = []
    for r in t["rows"]:
        d = dict(zip(names, r, strict=True))
        out.append(
            {"at": _when(d.pop("TimeGenerated"))}
            | {k: diag.cell(v[:300] if isinstance(v, str) else v) for k, v in d.items() if v not in (None, "")}
        )
    return out


def read(target: str, days: int, call: Call | None = None) -> dict:
    s = settings()
    if not s.cost_scope or not s.db_host:
        raise errors.fail(errors.NOT_FOUND)
    a, b = window(target, days, history.now())
    call = call or _call()
    base = f"{s.cost_scope}/providers"
    rid = {
        "app": f"{base}/Microsoft.App/containerApps/{APP_NAME}",
        "db": f"{base}/Microsoft.DBforPostgreSQL/flexibleServers/{s.db_host.split('.')[0]}",
        "logs": f"{base}/Microsoft.OperationalInsights/workspaces/{LOGS_NAME}",
    }
    jobs: dict[str, Callable[[], Any]] = {
        f"{kind}:{agg}": partial(_metrics, call, rid[kind], agg, names, a, b) for kind, agg, names in METRICS
    }
    jobs["db_health"] = partial(_health, call, rid["db"])
    jobs["system_log"] = partial(_logs, call, rid["logs"], a, b)
    got: dict[str, Any] = {}
    failed: list[dict] = []
    with ThreadPoolExecutor(4) as pool:
        for name, f in {k: pool.submit(v) for k, v in jobs.items()}.items():
            try:
                got[name] = f.result()
            except Exception as e:  # noqa: BLE001 — 권한 · 아직 없는 자원은 그 줄만 비우고 까닭을 남긴다
                code = e.code if isinstance(e, urllib.error.HTTPError) else None
                failed.append({"read": name, "error": type(e).__name__, "http": code})
    tables: dict[str, list[dict]] = {}
    for kind in ("app", "db"):
        rows: dict[str, dict] = {}
        for k, _agg, _names in METRICS:
            if k == kind:
                for at, v in got.get(f"{k}:{_agg}", {}).items():
                    rows.setdefault(at, {}).update(v)
        tables[f"{kind}_metric"] = [{"at": at} | rows[at] for at in sorted(rows)]
    tables |= {k: got.get(k, []) for k in ("db_health", "system_log")} | {"failed": failed}
    cut = sorted(k for k, v in tables.items() if len(v) >= diag.LIMIT)
    span = f"{diag.cell(a)} ~ {diag.cell(b)} {grain(b - a)}"
    return {"query": "azure", "person": None, "days": days, "window": span, "cut_at_limit": cut, "tables": tables}
