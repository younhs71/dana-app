"""Azure가 모은 기록 읽기(희성님 12/26 08:23 결정). 시험 ID: AT-AZH-01~03. 번호는 지어낸 것."""

import urllib.error
from datetime import UTC, datetime, timedelta

import pytest

from tests.conftest import SECRET

WS = "11111111-2222-3333-4444-555555555555"


@pytest.fixture
def azure(client, monkeypatch):  # noqa: ANN001, ANN201
    from dana.config import settings

    monkeypatch.setattr(settings(), "cost_scope", "/subscriptions/s/resourceGroups/g")
    monkeypatch.setattr(settings(), "db_host", "pg1.postgres.database.azure.com")
    return client


def _fake(url: str, body: dict | None) -> dict:
    if "Microsoft.Insights/metrics" in url and "containerApps/dana/" in url and "Maximum" in url:
        assert "interval=PT1M" in url and "2026-12-25T15%3A10%3A00Z%2F2026-12-25T15%3A40%3A00Z" in url
        data = [{"timeStamp": "2026-12-25T15:18:00Z", "maximum": 1.0}, {"timeStamp": "2026-12-25T15:19:00Z"}]
        return {"value": [{"name": {"value": "RestartCount"}, "timeseries": [{"data": data}]}]}
    if "availabilityStatuses" in url:
        assert "flexibleServers/pg1/" in url
        p = {"availabilityState": "Unavailable", "title": "점검", "occuredTime": "2026-12-25T15:17:00.1234567Z"}
        return {"value": [{"properties": p}]}
    if "workspaces/dana-logs" in url:
        return {"properties": {"customerId": WS}}
    if url.endswith(f"/v1/workspaces/{WS}/query"):
        assert body and "ContainerAppSystemLogs" in body["query"]
        cols = [{"name": c} for c in ("TimeGenerated", "Reason", "JobName", "Log")]
        return {"tables": [{"columns": cols, "rows": [["2026-12-25T15:18:01.5Z", "ProbeFailed", "", f"x {WS}"]]}]}
    raise urllib.error.HTTPError(url, 403, "no", None, None)  # type: ignore[arg-type]


def test_reads_what_it_can_and_names_what_failed(azure):  # noqa: ANN001
    """AT-AZH-01: 한국 시각으로 모아 보이고, 못 읽은 것은 까닭을 남기며 나머지는 보인다. 온전한 번호는 가린다"""
    from dana import azure_health

    t = azure_health.read("2026-12-26T00:10/00:40", 7, _fake)["tables"]
    assert t["app_metric"] == [{"at": "2026-12-26 00:18:00", "RestartCount": 1.0}]
    assert t["db_health"][0]["at"] == "2026-12-26 00:17:00" and t["db_health"][0]["title"] == "점검"
    assert t["system_log"] == [{"at": "2026-12-26 00:18:01", "Reason": "ProbeFailed", "Log": "x 11111111"}]
    assert {(f["read"], f["http"]) for f in t["failed"]} == {
        ("app:Total", 403),
        ("db:Maximum", 403),
        ("db:Minimum", 403),
        ("db:Total", 403),
    }


def test_window_and_grain():
    """AT-AZH-02: 자정을 넘는 때 · 기간 한도 · 줄 수 한도"""
    from dana import azure_health as z

    a, b = z.window("2026-12-25T23:50/00:20", 7, datetime.now(UTC))
    assert b - a == timedelta(minutes=30)
    now = datetime(2026, 12, 26, tzinfo=UTC)
    assert z.window("", 90, now) == (now - z.KEEP, now)
    assert [z.grain(timedelta(hours=h)) for h in (1, 12, 48, 24 * 7, 24 * 30)] == [
        "PT1M",
        "PT5M",
        "PT15M",
        "PT1H",
        "PT6H",
    ]


def test_route(azure, monkeypatch):  # noqa: ANN001
    """AT-AZH-03: 내부 주소로 부르고, 때가 아닌 대상 · 설정이 없는 서버는 거절한다"""
    from dana import azure_health
    from dana.config import settings

    monkeypatch.setattr(azure_health, "_call", lambda: _fake)

    def go(target: str) -> int:
        body = {"query": "azure", "target": target, "reason": "시험"}
        return azure.post("/internal/diag", headers={"X-Dana-Internal": SECRET}, json=body).status_code

    assert go("2026-12-26T00:10/00:40") == 200
    assert go("R-1220-04") == 422 and go("2026-13-40T00:10/00:40") == 422
    monkeypatch.setattr(settings(), "cost_scope", None)
    assert go("2026-12-26T00:10/00:40") == 404
