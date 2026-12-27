"""보호자 쪽 소식·시나리오: N3 먹었대요 · S11 부르기 · SC03 이틀째 기록 없음 · SC06 하루 요약 · SC13 초대 안 열림.

문구에 약 이름·아픈 곳 이름이 없는지 함께 본다. 예시 사람·약은 지어낸 것.
"""

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from dana.sync import occurrence_id
from tests.test_people_sync import _child_phone, add_med_and_schedule, consent_all, iso, rows_of, up

SEOUL = ZoneInfo("Asia/Seoul")


def _session():  # noqa: ANN202
    from dana.db import session_factory

    return session_factory()()


def _news(phone, kid: str) -> list[dict]:  # noqa: ANN001
    return [m for m in rows_of(phone.pull_all(), "chat_message") if m["person_id"] == kid]


def test_child_taken_news_and_call(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    bundle, _, sched = add_med_and_schedule(mom, kid)
    # 방 구조 · 보호자 역할 v4.0: '먹었대요'는 알림 받기가 '매번'(on_time)일 때만 — 엄마가 올린다
    every = next(p for p in rows_of(mom.pull_all(), "alert_pref") if p["person_id"] == kid and p["kind"] == "on_time")
    assert every["enabled"] is False  # 처음 값은 '놓쳤을 때만'
    assert mom.push(up("alert_pref", {"id": every["id"], "enabled": True}, every["version"]))[0]["status"] == "ok"
    child = _child_phone(family)
    today = date.today().isoformat()
    now = datetime.now(UTC).replace(microsecond=0)
    res = child.push(
        up(
            "dose_occurrence",
            {
                "id": occurrence_id(sched, today),
                "person_id": kid,
                "schedule_id": sched,
                "bundle_id": bundle,
                "local_date": today,
                "planned_at": iso(now - timedelta(minutes=5)),
                "status": "taken",
                "taken_at": iso(now),
                "entered_via": "child_phone",
            },
        )
    )
    assert res[0]["status"] == "ok"
    taken = [m for m in _news(mom, kid) if str(m["subject_key"]).startswith("news:taken:")]
    assert taken and "약A" not in taken[0]["body"]
    # N3(B4 v4.5) 두 줄: '하늘이가 아침 약을 먹었어요' / '8:41 · 아이 폰에서'(먹은 시각, 그 사람 시간)
    local = now.astimezone(ZoneInfo("Asia/Seoul"))
    assert taken[0]["body"] == f"하늘이가 아침 약을 먹었어요\n{local.hour}:{local.minute:02d} · 아이 폰에서"

    # S11 보호자 부르기는 지움(v4.0 A-19 → X7b 폰 전화). 서버 주소도 없음
    r = mom.c.post(f"/v1/people/{kid}/call", json={}, headers=mom.h)
    assert r.status_code in (404, 405)


def test_two_days_missing_once(family):  # noqa: ANN001
    from dana import alerts, guardian

    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    bundle, med, sched = add_med_and_schedule(mom, kid)
    with _session() as s:
        from dana.access import bypass
        from dana.schema import TABLES

        with bypass(s):
            t = TABLES["dose_schedule"]
            s.execute(t.update().where(t.c.id == sched).values(starts_date=date.today() - timedelta(days=5)))
            now = datetime.combine(date.today(), datetime.min.time().replace(hour=9), SEOUL)
            dev = alerts.system_device(s)
            assert guardian.two_days_missing(s, now, dev) == 1
            assert guardian.two_days_missing(s, now, dev) == 0  # 한 번만
            s.commit()
    cards = [m for m in _news(mom, kid) if m["scenario_code"] == "SC03"]
    assert cards[0]["body"] == "하늘이 · 아침 약 기록이 이틀째 없어요" and cards[0]["state"] == "open"
    assert cards[0]["quiet"] is True


@pytest.mark.scenario("UT-SV-07")
@pytest.mark.scenario("IT-R-037N")
def test_daily_summary_only_when_on(family):  # noqa: ANN001
    from dana import alerts, guardian
    from dana.access import bypass
    from dana.schema import TABLES

    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    add_med_and_schedule(mom, kid)
    evening = datetime.combine(date.today(), datetime.min.time().replace(hour=20, minute=30), SEOUL)
    with _session() as s, bypass(s):
        dev = alerts.system_device(s)
        assert guardian.daily_summary(s, evening, dev) == set()  # 기본 꺼짐
        ap = TABLES["alert_pref"]
        s.execute(ap.update().where(ap.c.person_id == kid, ap.c.kind == "daily_summary").values(enabled=True))
        assert guardian.daily_summary(s, evening - timedelta(hours=2), dev) == set()  # 20시 전
        assert guardian.daily_summary(s, evening, dev) == {family["me"]}
        assert guardian.daily_summary(s, evening, dev) == set()  # 하루 한 번
        s.commit()
    card = next(m for m in _news(mom, kid) if m["scenario_code"] == "SC06")
    assert card["body"].startswith("하늘이 오늘 · 약 1번 중 0번 기록")


@pytest.mark.scenario("IT-R-037N")
def test_invite_unopened(family):  # noqa: ANN001
    from dana import alerts, guardian
    from dana.access import bypass
    from dana.schema import TABLES

    mom = family["mom"]
    from tests.test_people_sync import share_ok

    share_ok(mom, family["kid"])
    inv = mom.post("/v1/invites", {"person_id": family["kid"], "role": "guardian_phone"}, 201)
    now = datetime.now(UTC)
    with _session() as s, bypass(s):
        dev = alerts.system_device(s)
        assert guardian.invite_unopened(s, now, dev) == 0  # 아직 이틀 안 됨
        t = TABLES["invite"]
        s.execute(t.update().where(t.c.id == inv["invite_id"]).values(created_at=now - timedelta(days=3)))
        assert guardian.invite_unopened(s, now, dev) == 1
        assert guardian.invite_unopened(s, now, dev) == 0
        s.commit()
    card = next(m for m in rows_of(mom.pull_all(), "chat_message") if m["scenario_code"] == "SC13")
    assert card["person_id"] == family["me"] and "초대를 열지 않았어요" in card["body"]
