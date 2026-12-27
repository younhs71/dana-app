"""설정값 서버 전환 S3 — 알림 값 · 선택지(데이터 사전 v4.20 S3 키, 아키텍처 P-6, 희성님 12/20 '둘다').

- 서버 동작이 설정 키를 따른다: 정시 알림 폭(on_time_window_min) · 지난 약 한계(alert_lookback_hours) ·
  초대 안 열림 알림(invite_unopened_days) · '나중에 적음'(late_record_hours)
- 줄이 없으면 기본값 = 지금까지 박혀 있던 값(동작 같음)
- 관리자 ⑪에서 목록 키(snooze_choices)를 범위 · 저장 전 확인을 거쳐 바꾸면 앱 settings 블록에 실린다
시험 ID: AT-CFG-S3-01~06. 예시 사람 · 약은 지어낸 것.
"""

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from dana import knobs
from tests.test_admin_codes import put
from tests.test_people_sync import add_med_and_schedule, backdate, consent_all, rows_of, up
from tests.test_settings_s0 import _put

SEOUL = ZoneInfo("Asia/Seoul")


def _session():  # noqa: ANN202
    from dana.db import session_factory

    return session_factory()()


def _eight() -> datetime:
    return datetime.combine(date.today(), datetime.min.time().replace(hour=8), SEOUL)


def test_invite_unopened_follows_days(family):  # noqa: ANN001
    """AT-CFG-S3-01: 기본 2일 → 3일 지난 초대는 알림. 4일로 바꾸면 3일 지난 초대는 아직, 5일 지나면 알림"""
    from dana import alerts, guardian
    from dana.access import bypass
    from dana.schema import TABLES
    from tests.test_people_sync import share_ok

    mom = family["mom"]
    share_ok(mom, family["kid"])
    inv = mom.post("/v1/invites", {"person_id": family["kid"], "role": "guardian_phone"}, 201)
    now = datetime.now(UTC)
    _put(None, "invite_unopened_days", "4")
    t = TABLES["invite"]
    with _session() as s, bypass(s):
        dev = alerts.system_device(s)
        s.execute(t.update().where(t.c.id == inv["invite_id"]).values(created_at=now - timedelta(days=3)))
        assert guardian.invite_unopened(s, now, dev) == 0  # 4일 기준: 아직
        s.execute(t.update().where(t.c.id == inv["invite_id"]).values(created_at=now - timedelta(days=5)))
        assert guardian.invite_unopened(s, now, dev) == 1
        s.commit()


def test_on_time_window_follows_minutes(family, monkeypatch):  # noqa: ANN001
    """AT-CFG-S3-02: '매번' 알림 — 기본 40분이면 약 시각 30분 뒤에도 보냄, 20분으로 줄이면 30분 뒤엔 안 보냄"""
    from dana import alerts, push
    from dana.access import bypass

    monkeypatch.setattr(push, "sender", lambda: lambda t: True)
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    add_med_and_schedule(mom, kid)
    backdate()
    every = next(p for p in rows_of(mom.pull_all(), "alert_pref") if p["person_id"] == kid and p["kind"] == "on_time")
    assert mom.push(up("alert_pref", {"id": every["id"], "enabled": True}, every["version"]))[0]["status"] == "ok"
    with _session() as s:
        assert knobs.value(s, "on_time_window_min") == 40
    _put(None, "on_time_window_min", "20")
    with _session() as s, bypass(s):
        alerts.on_time(s, _eight() + timedelta(minutes=30), alerts.system_device(s))
        s.commit()
    lines = rows_of(mom.pull_all(), "chat_message")
    assert not [m for m in lines if str(m["subject_key"]).startswith("alert:on_time:")]
    _put(None, "on_time_window_min", "40")
    with _session() as s, bypass(s):
        assert alerts.on_time(s, _eight() + timedelta(minutes=30), alerts.system_device(s))
        s.commit()


def test_lookback_follows_hours(family, monkeypatch):  # noqa: ANN001
    """AT-CFG-S3-03: '놓쳤을 때만'(30분) — 1시간으로 줄이면 2시간 지난 약은 거슬러 알리지 않음, 기본 6시간이면 알림"""
    from dana import alerts, push
    from dana.access import bypass

    monkeypatch.setattr(push, "sender", lambda: lambda t: True)
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    add_med_and_schedule(mom, kid)
    backdate()
    at = _eight() + timedelta(hours=2)
    _put(None, "alert_lookback_hours", "1")
    with _session() as s, bypass(s):
        assert alerts.no_record(s, at, alerts.system_device(s)) == set()
        s.commit()
    _put(None, "alert_lookback_hours", "6")
    with _session() as s, bypass(s):
        assert alerts.no_record(s, at, alerts.system_device(s))
        s.commit()


@pytest.mark.scenario("UT-C10-06")
def test_late_entry_follows_hours(client):  # noqa: ANN001
    """AT-CFG-S3-04: 예정과 3시간 차이 — 기본 2시간이면 '나중에 적음', 4시간으로 늘리면 아님"""
    from dana import sync

    planned = datetime(2026, 12, 20, 8, 0, tzinfo=UTC)
    row = {"planned_at": planned, "taken_at": planned + timedelta(hours=3)}
    with _session() as s:
        assert sync.derive(s, "dose_occurrence", row, None, new=False)["late_entry"] is True  # type: ignore[arg-type]
    _put(client, "late_record_hours", "4")
    with _session() as s:
        assert sync.derive(s, "dose_occurrence", row, None, new=False)["late_entry"] is False  # type: ignore[arg-type]


def test_snooze_default_rule():
    """AT-CFG-S3-05: 미루기 처음 고름 = 30분, 없으면 가장 가까운 것(같으면 작은 것) — 앱 snoozeDefault와 같은 규칙"""
    assert knobs.snooze_default([10, 20, 30, 60]) == 30
    assert knobs.snooze_default([15, 45]) == 15
    assert knobs.snooze_default([5, 40, 90]) == 40


def test_admin_list_setting_range_confirm_and_app_block(admin):  # noqa: ANN001
    """AT-CFG-S3-06: 관리자 ⑪ '미루기 선택지' — 항목 수 · 범위 · 겹침 검사, 저장 전 확인, 저장하면 앱 settings에"""
    c, _ = admin
    path = "/admin/api/config/settings/reask"
    meta = {"name_ko": "미루기 · 다시 묻는 간격 선택지"}
    for bad in ([30], [10, 10], [0, 30], [10, 20, 30, 40, 50, 60, 70], 30):
        r = put(c, path, {**meta, "values": {"snooze_choices": bad}})
        assert r.status_code == 422 and r.json()["code"] == "ADM0086", bad
    r = put(c, path, {**meta, "values": {"snooze_choices": [45, 15, 30]}})
    assert r.status_code == 409 and r.json()["code"] == "ADM0081"
    assert r.json()["changes"][0]["before"] == "10 · 20 · 30 · 60" and r.json()["changes"][0]["after"] == "15 · 30 · 45"
    r = put(c, path, {**meta, "values": {"snooze_choices": [45, 15, 30]}, "reason": "시험", "confirm": True})
    assert r.status_code == 200, r.text
    row = next(s for s in r.json()["settings"] if s["key"] == "reask")
    assert row["fields"][0]["value"] == [15, 30, 45] and row["fields"][0]["list"] is True
    assert "처음 값 30분 (15 · 30 · 45)" in row["value"]
    s = c.get("/v1/app/version").json()["settings"]
    assert s["snooze_choices"] == [15, 30, 45]
    # 정수 키에 목록을 보내면 거절
    body = {"name_ko": "기록 시각 기준", "values": {"late_record_hours": [2]}}
    r = put(c, "/admin/api/config/settings/record_window", body)
    assert r.status_code == 422
