"""주기 작업 진입점(python -m dana.jobs): Azure Container Apps Job이 서버를 깨우지 않고 부르는 길"""

import json

from dana import jobs
from dana.routers import jobs as r


def test_tick_runs_like_internal_route(client, capsys):
    assert jobs.main(["tick"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["job"] == "tick"
    assert "no_record" in out  # alerts.tick 요약 그대로


def test_unknown_job(client):
    assert jobs.main([]) == 2
    assert jobs.main(["nope"]) == 2


def test_failure_exit_code(client, monkeypatch, capsys):
    def boom(_db):
        raise RuntimeError("secret-url-should-not-print")

    monkeypatch.setattr(r, "tick", boom)
    assert jobs.main(["tick"]) == 1
    text = capsys.readouterr().out
    assert "RuntimeError" in text
    assert "secret-url" not in text


def test_drugs_loops_until_done(client, monkeypatch):
    steps = [{"item": {"pages": 3}}, {"pill": {"pages": 2}}, {}]
    calls = []

    def fake(_db):
        calls.append(1)
        return {"step": steps[len(calls) - 1], "status": []}

    monkeypatch.setattr(r, "drug_batch", fake, raising=False)
    out = jobs.run_drugs(limit_s=60)
    assert out["rounds"] == 3
    assert len(calls) == 3


def test_drugs_stops_on_error_or_no_key(client, monkeypatch):
    for step in ({"skipped": "no_key"}, {"error": "OperationalError"}, {"item": "error: 원천 오류"}):
        calls = []

        def fake(_db, step=step, calls=calls):
            calls.append(1)
            return {"step": step, "status": []}

        monkeypatch.setattr(r, "drug_batch", fake, raising=False)
        assert jobs.run_drugs(limit_s=60)["rounds"] == 1


def test_drugs_without_feature(client, monkeypatch):
    monkeypatch.delattr(r, "drug_batch", raising=False)
    assert jobs.run_drugs() == {"skipped": "no_drugs"}


def test_drugs_retries_disconnect_with_cap(client, monkeypatch):
    """연결 끊김('retry: …')은 쉬고 다시 돈다. 끝나면 멈추고, 계속 끊기면 30번에서 멈춘다"""
    monkeypatch.setattr(jobs.time, "sleep", lambda _s: None)
    steps = [{"item": "retry: URLError", "pill": {"pages": 3}}, {"item": {"pages": 5}}, {}]
    calls = []

    def fake(_db):
        calls.append(1)
        return {"step": steps[len(calls) - 1], "status": []}

    monkeypatch.setattr(r, "drug_batch", fake, raising=False)
    out = jobs.run_drugs(limit_s=60)
    assert out["rounds"] == 3 and out["retries"] == 1

    monkeypatch.setattr(r, "drug_batch", lambda _db: {"step": {"item": "retry: URLError"}, "status": []}, raising=False)
    out = jobs.run_drugs(limit_s=60)
    assert out["retries"] == jobs.DRUGS_MAX_RETRY and out["rounds"] == jobs.DRUGS_MAX_RETRY
