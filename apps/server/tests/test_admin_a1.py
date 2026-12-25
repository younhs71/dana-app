"""관리자 웹 A1(계획서 v4.0): 상태판(SRV-ADM-02) · 사건 따라가기(SRV-ADM-04) ·
조치와 감사(SRV-ADM-03 · 04) · 이력 남기기(15~18).

시험 ID: AT-ADM-A0-01~ · AT-ADM-F1-2-01~ · AT-ADM-F1-3-01~. 예시 사람은 엄마 · 하늘이(실명 · 약 이름 없음).
"""

import json
from datetime import UTC, datetime, timedelta

import sqlalchemy as sa

from dana.sync import occurrence_id
from tests.test_admin_a0 import get, token
from tests.test_people_sync import (
    TODAY,
    _bundle_of,
    _child_phone,
    add_med_and_schedule,
    consent_all,
    iso,
    nid,
    rows_of,
    up,
)

HOST = "dana-admin.example.test"
# SQLite는 uuid를 대시 없이, PostgreSQL은 대시와 함께 — 둘 다 맞게 대시를 빼고 비교
SET_PULLED_AT = "UPDATE device SET last_pull_at = :t WHERE replace(CAST(id AS TEXT), '-', '') = :d"
GET_PULL = "SELECT last_pull_seq, last_pull_at FROM device WHERE replace(CAST(id AS TEXT), '-', '') = :d"


def _nodash(v: str) -> str:
    return v.replace("-", "")


def post(c, path, body, tok=None):
    h = {"host": HOST, "Cf-Access-Jwt-Assertion": tok or token()}
    return c.post(path, json=body, headers=h)


def sql(q, **kw):
    from dana.db import engine

    with engine().begin() as x:
        if x.dialect.name == "postgresql":  # 시험 장면 준비만: RLS를 이 트랜잭션에서만 건너뜀
            x.execute(sa.text("SELECT set_config('dana.bypass', 'on', true)"))
        return x.execute(sa.text(q), kw)


def proxy_close(family):
    """보호자가 대신 적어 아이 폰의 열린 물음이 닫혔는데, 아이 폰은 그 전 순번에서 멈춘 장면(와이어프레임 흐름 ①)"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    _, _, sched = add_med_and_schedule(mom, kid)
    child = _child_phone(family)
    room = next(r for r in rows_of(child.pull_all(), "chat_room") if r["kind"] == "yeonami")["id"]
    occ = occurrence_id(sched, TODAY)
    planned = datetime.now(UTC).replace(microsecond=0) - timedelta(minutes=20)
    q = nid()
    child.push(
        up(
            "chat_message",
            {
                "id": q,
                "person_id": kid,
                "room_id": room,
                "sender_kind": "yeonami",
                "kind": "question",
                "subject_key": f"dose:{occ}",
                "body": "q.dose",
                "state": "open",
            },
        )
    )
    child.pull_all()  # 닫히기 전까지 받아 감
    res = mom.push(
        up(
            "dose_occurrence",
            {
                "id": occ,
                "person_id": kid,
                "schedule_id": sched,
                "bundle_id": _bundle_of(mom, sched),
                "local_date": TODAY,
                "planned_at": iso(planned),
                "status": "taken",
                "taken_at": iso(planned + timedelta(minutes=10)),
                "entered_via": "guardian",
            },
        )
    )
    assert res[0]["status"] == "ok", res
    # 3시간 전 일로 옮긴다(닫힘 30분 · 받아 감 2시간 기준을 넘김)
    old = datetime.now(UTC) - timedelta(hours=3)
    sql("UPDATE chat_message SET updated_at = :t WHERE state = 'closed_silent'", t=old)
    sql(SET_PULLED_AT, t=old, d=_nodash(child.device_id))
    return {"child": child, "occ": occ, "q": q}


def test_pull_records_last_seq(admin, family):
    """SRV-ADM-17: 폰이 받아 가면 device.last_pull_seq · last_pull_at"""
    mom = family["mom"]
    mom.pull_all()
    row = sql(GET_PULL, d=_nodash(mom.device_id)).first()
    assert row[0] and row[0] > 0 and row[1] is not None


def test_status_cards_without_names(admin, family):
    """AT-ADM-A0-01: 동기화 지연 · 정합성 점검이 잡히고, 응답에 이름 · 약 이름이 없다(가명 H- · D-만)"""
    c, _ = admin
    proxy_close(family)
    r = get(c, "/admin/api/status", token())
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["consistency"]["count"] == 1
    assert j["sync_lag"]["count"] == 1 and j["sync_lag"]["first"]["role_word"] == "환자 폰"
    hh = j["sync_lag"]["first"]["household"]
    assert hh.startswith("H-") and len(hh) == 5
    assert j["consistency"]["first"]["household"] == hh  # 같은 가구는 같은 가명
    for word in ("하늘이", "엄마", "약A", "소아과"):
        assert word not in r.text
    assert j["server"]["ok"] is True and j["tickets"]["open"] == 0
    assert j["cost"]["state"] == "none"  # 범위 설정이 없으면 '연결 전'
    # 가명은 바뀌지 않는다
    assert get(c, "/admin/api/status", token()).json()["sync_lag"]["first"]["household"] == hh


def test_status_needs_admin(admin):
    c, _ = admin
    assert get(c, "/admin/api/status").status_code == 401
    assert get(c, "/admin/api/status", token("stranger@example.test")).status_code == 403


def test_event_trace_finds_break_and_audits_view(admin, family):
    """AT-ADM-F1-2-01: 서버 단계(저장 · 닫힘) 확인됨, 아이 폰 받아 감 끊김, 폰 알람 미확인. 열람은 감사에 남음"""
    c, _ = admin
    s = proxy_close(family)
    r = get(c, f"/admin/api/events/dose:{s['occ']}?from=status", token())
    assert r.status_code == 200, r.text
    j = r.json()
    titles = [x["title"] for x in j["steps"]]
    assert "회차 예정 생성" in titles
    assert any(t.startswith("보호자 대신 적기 저장 (먹였어요)") for t in titles)
    assert any("조용히 닫음" in t for t in titles)
    broken = [x for x in j["steps"] if x["state"] == "break"]
    assert len(broken) == 1 and "멈춤" in broken[0]["sub"] and broken[0]["at"] is None
    assert j["counts"]["break"] == 1 and j["counts"]["unknown"] >= 1
    assert j["scenario"] == "SC10" and j["slot_word"] == "아침"
    assert j["alias"].startswith("dose:O-") and j["device"].startswith("D-")
    assert "하늘이" not in r.text and "약A" not in r.text
    assert "끊겼어요" in j["judgement"] and len(j["causes"]) == 3
    audit = sql("SELECT action, target, reason, result FROM admin_audit").all()
    assert audit == [("event_view", j["alias"], "상태판 정합성 점검", "ok")]
    assert get(c, "/admin/api/events/dose:nope", token()).status_code == 404


def test_actions_need_reason_and_leave_audit(admin, family):
    """AT-ADM-F1-3-01: 신호 다시 보내기 · SC12 다시 허용 · 개선 등록 — 이유 없으면 422, 결과까지 감사"""
    c, _ = admin
    s = proxy_close(family)
    dev = s["child"].device_id
    ev = f"dose:{s['occ']}"
    assert post(c, f"/admin/api/devices/{dev}/resync", {"reason": " "}).status_code == 422
    r = post(c, f"/admin/api/devices/{dev}/resync", {"reason": "닫힌 물음 미반영", "event_id": ev})
    assert r.status_code == 200 and r.json()["ok"] is False and r.json()["reason"] == "no_fcm"  # FCM 설정 없음
    assert sql("SELECT kind, ok, reason, event_id FROM push_log").all() == [("resync", False, "no_fcm", ev)]
    # SC12: 아이 폰이 '나중에'로 남긴 같은 일 키를 비운다 → 폰이 받아 가면 다시 뜰 수 있음
    kid = family["kid"]
    sid = nid()
    res = family["mom"].push(
        up("scenario_state", {"id": sid, "person_id": kid, "scenario_code": "SC12", "last_key": "SC12:2026-12"})
    )
    assert res[0]["status"] == "ok", res
    r = post(c, f"/admin/api/people/{kid}/scenario-reset", {"reason": "폰이 깨지 않음"})
    assert r.status_code == 200 and r.json() == {"ok": True}
    states = rows_of(s["child"].pull_all(), "scenario_state")
    assert [x["last_key"] for x in states if x["id"] == sid] == [None]
    r = post(c, f"/admin/api/devices/{dev}/improve", {"reason": "예약 알람 전 확인 없음", "event_id": ev})
    assert r.status_code == 200 and r.json() == {"ok": True, "mailed": False}
    page = get(c, f"/admin/api/devices/{dev}?event={ev}", token()).json()
    assert page["role_word"] == "환자 폰" and page["household"].startswith("H-")
    acts = [(a["action"], a["result"]) for a in page["audit"]]
    assert acts == [("improve_register", "ok"), ("scenario_reset", "ok"), ("resync", "fail")]
    assert all(a["who"] == "운영자 A" and a["role_word"] == "기술운영" for a in page["audit"])
    assert get(c, f"/admin/api/devices/{dev}/pull", token()).json()["last_pull_seq"] > 0
    assert get(c, "/admin/api/devices/not-a-uuid", token()).status_code == 404


def test_drug_rerun_once_per_range(admin, client):
    """AT-ADM-A0-02: 멈춘 구간만 다시 — 이유 필수, 같은 원천 · 쪽 · 날짜는 한 번만(중복 방지 키), 감사에 남음"""
    c, _ = admin
    from dana import history
    from dana.db import session_factory

    db = session_factory()()
    history.record_drugs(
        db,
        {"easy": {"from": 1, "to": 30, "added": 2900, "last": 48, "error": "HTTP 503", "stopped_at": 31}},
        datetime.now(UTC),
    )
    db.commit()
    db.close()
    runs = get(c, "/admin/api/status", token()).json()["drug_runs"]
    assert runs[0]["result"] == "partial" and runs[0]["stopped_at"] == 31 and runs[0]["can_rerun"] is True
    assert post(c, "/admin/api/jobs/drugs/rerun", {"source": "easy", "reason": ""}).status_code == 422
    r = post(c, "/admin/api/jobs/drugs/rerun", {"source": "easy", "reason": "31쪽부터 받지 못함"})
    assert r.status_code == 200, r.text  # 시험에는 공공데이터 키가 없어 '건너뜀'으로 끝남
    assert r.json()["runs"][0]["result"] == "skipped"
    again = post(c, "/admin/api/jobs/drugs/rerun", {"source": "easy", "reason": "다시"})
    assert again.status_code == 409 and again.json()["code"] == "ADM0004"
    assert post(c, "/admin/api/jobs/drugs/rerun", {"source": "pill", "reason": "x"}).status_code == 404
    audit = sql("SELECT action, target, result FROM admin_audit ORDER BY at").all()
    # 첫 번째는 키가 없어 건너뜀(성공 아님), 두 번째는 중복이라 막힘 — 둘 다 결과 fail로 남는다
    assert audit == [("drugs_rerun", "e약은요(easy) 31쪽~", "fail")] * 2
    runs = get(c, "/admin/api/status", token()).json()["drug_runs"]
    assert any(x["run_by"] == "admin" for x in runs) and not any(x["can_rerun"] for x in runs)


def test_tick_and_batch_leave_job_run(client):
    """SRV-ADM-16: tick · 약 배치(HTTP)가 job_run에 남는다(숫자 요약만)"""
    h = {"X-Dana-Internal": "test-internal"}
    out = client.post("/internal/jobs/tick", headers=h).json()
    assert "history_purged" in out
    row = sql("SELECT job, result, summary FROM job_run WHERE job = 'tick'").first()
    assert row[0] == "tick" and row[1] == "ok" and json.loads(row[2])["no_record"] == 0
    assert client.post("/internal/jobs/drugs", headers=h).status_code == 200


def test_drug_spans_merge_and_record(client):
    """drugs.step이 남긴 원천별 범위가 한 실행으로 모여 job_run 한 줄씩(멈춘 쪽 · 반영 줄)"""
    from dana import drugs, history
    from dana.db import session_factory

    token_ = history.DRUG_SPANS.set({})
    try:
        drugs._note("item", {"from": 1, "to": 10, "added": 1000, "done": False, "last": 427})
        drugs._note(
            "item", {"from": 11, "to": 30, "added": 2000, "done": False, "last": 427, "error": "x", "stopped_at": 31}
        )
        drugs._note("item", {"from": 31, "to": 427, "added": 30, "done": True, "last": 427})
        spans = history.DRUG_SPANS.get()
    finally:
        history.DRUG_SPANS.reset(token_)
    assert spans["item"]["from"] == 1 and spans["item"]["to"] == 427 and spans["item"]["added"] == 3030
    assert "error" not in spans["item"]
    drugs._note("pill", {"from": 1})  # 모으는 곳이 없으면 아무 일 없음
    db = session_factory()()
    made = history.record_drugs(db, spans, datetime.now(UTC))
    db.commit()
    assert made[0].result == "ok" and made[0].rows_done == 3030
    db.close()


def test_error_tally_and_purge(client):
    """희성님 12/13 카드 A: 5xx를 시간 · 경로 묶음으로 센다. 90일 지난 이력은 지운다"""
    from dana import history
    from dana.db import session_factory

    db = session_factory()()
    history.tally(db, 500, "/v1/drugs/search")
    history.tally(db, 500, "/v1/drugs/identify")
    history.tally(db, 503, "/v1/sync/pull")
    since = datetime.now(UTC) - timedelta(hours=24)
    assert history.errors_since(db, since) == 3
    assert history.errors_since(db, since, "/v1/drugs") == 2
    assert history.route_group("/") == "/"
    old = datetime.now(UTC) - timedelta(days=91)
    history.job_begin(db, "tick").started_at = old
    db.commit()
    assert history.purge(db) == 1
    db.commit()
    db.close()


def test_cost_read_and_refresh(client, monkeypatch):
    """Azure 비용: 실제값(MonthToDate) · 추정 · 기준 날을 6시간마다 한 번. 크레딧은 수동 값"""
    from dana import config, cost
    from dana.db import session_factory

    calls = []

    def fake(url, body):
        calls.append(url)
        if "/forecast" in url:
            return {"properties": {"columns": [{"name": "Cost"}], "rows": [[4.0], [5.8]]}}
        cols = [{"name": "Cost"}, {"name": "UsageDate"}, {"name": "Currency"}]
        return {
            "properties": {
                "columns": cols,
                "rows": [[2.4, 20261205, "USD"], [4.0, 20261206, "USD"], [0, 20261207, "USD"]],
            }
        }

    monkeypatch.setenv("DANA_COST_SCOPE", "/subscriptions/s/resourceGroups/rg")
    monkeypatch.setenv("DANA_COST_CREDIT", "87@2026-12-01")
    config.settings.cache_clear()
    db = session_factory()()
    at = datetime(2026, 12, 7, 3, 0, tzinfo=UTC)
    run = cost.refresh_if_due(db, at, fake)
    assert run is not None and run.result == "ok"
    s = json.loads(run.summary)
    assert s == {"actual": 6.4, "forecast": 9.8, "currency": "USD", "asof": "2026-12-06"}
    assert cost.refresh_if_due(db, at + timedelta(hours=1), fake) is None  # 6시간 안
    assert cost.credit() == {"amount": 87.0, "on": "2026-12-01", "source": "env"}

    def broken(url, body):
        raise OSError("권한 없음")

    failed = cost.refresh_if_due(db, at + timedelta(hours=7), broken)
    assert failed is not None and failed.result == "fail" and failed.error_code == "OSError"
    assert len(calls) == 2
    db.close()
    monkeypatch.setenv("DANA_COST_CREDIT", "모름")
    config.settings.cache_clear()
    assert cost.credit() is None
    config.settings.cache_clear()


def test_history_overview_lists_broken_first(admin, family):
    """AT-ADM-HIS-01: 희성님 12/13 개선 ①·②: 실행 이력 첫 화면 = 최근 7일 사건 목록(끊김 먼저) 외"""
    c, _ = admin
    s = proxy_close(family)
    from dana import history
    from dana.db import session_factory

    db = session_factory()()
    history.tally(db, 500, "/v1/sync/pull")
    history.push_logged(db, s["child"].device_id, "sync", False, "HTTP 404 UNREGISTERED")
    db.commit()
    db.close()
    j = get(c, "/admin/api/history", token()).json()
    assert j["events"][0]["event_id"] == f"dose:{s['occ']}" and j["events"][0]["broken"] is True
    assert j["events"][0]["household"].startswith("H-")
    assert j["push_failures"][0]["reason"] == "HTTP 404 UNREGISTERED"
    assert j["errors"][0]["code"] == "500" and j["errors"][0]["route"] == "/v1/sync"
    assert "하늘이" not in json.dumps(j, ensure_ascii=False)
