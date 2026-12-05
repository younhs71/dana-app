"""MVP 1.5: 몸 상태·물·잠(health_log, C5·S4) · 알림 쉬기(med_pause, M10)."""

import sqlalchemy as sa

from tests.test_family_erase import _dad, nid
from tests.test_people_sync import consent_all, rows_of, up


def _db():  # noqa: ANN202
    from dana.db import session_factory

    return session_factory()()


def test_health_log_encrypted_and_shared(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    hid = nid()
    row = {
        "id": hid,
        "person_id": kid,
        "kind": "body",
        "local_date": "2026-12-05",
        "at": "2026-12-05T10:00:00+00:00",
        "value": "soso",
        "entered_by": family["me"],
        "entered_via": "guardian",
    }
    res = mom.push(up("health_log", row))
    assert res[0]["status"] == "ok", res
    dad, _ = _dad(family)
    got = next(r for r in rows_of(dad.pull_all(), "health_log") if r["id"] == hid)
    assert got["value"] == "soso"
    from dana.access import bypass
    from dana.schema import TABLES

    with _db() as s, bypass(s):
        raw = s.execute(sa.select(TABLES["health_log"].c.value).where(TABLES["health_log"].c.id == hid)).scalar()
    assert raw and b"soso" not in bytes(raw)


def test_health_log_kind_checked(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    row = {
        "id": nid(),
        "person_id": kid,
        "kind": "mood",
        "local_date": "2026-12-05",
        "at": "2026-12-05T10:00:00+00:00",
        "value": "x",
        "entered_by": family["me"],
        "entered_via": "guardian",
    }
    assert mom.push(up("health_log", row))[0]["status"] != "ok"


def test_med_pause_view_guardian_cannot_write(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    row = {"id": nid(), "person_id": kid, "starts_on": "2026-12-06", "ends_on": "2026-12-08", "reason": "여행"}
    assert mom.push(up("med_pause", row))[0]["status"] == "ok"
    dad, _ = _dad(family)  # 보기만
    got = next(r for r in rows_of(dad.pull_all(), "med_pause") if r["id"] == row["id"])
    assert got["reason"] == "여행"
    res = dad.push(up("med_pause", {**row, "id": nid()}))
    assert res[0]["status"] == "forbidden"


def test_paused_bundle_has_no_plan_or_sc03(family):  # noqa: ANN001
    from datetime import date, datetime, timedelta
    from zoneinfo import ZoneInfo

    from dana import alerts, guardian, plan
    from dana.access import bypass
    from dana.schema import TABLES
    from tests.test_people_sync import add_med_and_schedule

    seoul = ZoneInfo("Asia/Seoul")
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    bundle, _, sched = add_med_and_schedule(mom, kid)
    today = date.today()
    pause = {
        "id": nid(),
        "person_id": kid,
        "bundle_id": bundle,
        "starts_on": (today - timedelta(days=3)).isoformat(),
        "ends_on": today.isoformat(),
    }
    assert mom.push(up("med_pause", pause))[0]["status"] == "ok"
    with _db() as s, bypass(s):
        t = TABLES["dose_schedule"]
        s.execute(t.update().where(t.c.id == sched).values(starts_on=today - timedelta(days=5)))
        assert plan.plan(s, kid, today, seoul) == []
        assert len(plan.plan(s, kid, today + timedelta(days=1), seoul)) == 1
        now = datetime.combine(today, datetime.min.time().replace(hour=9), seoul)
        assert guardian.two_days_missing(s, now, alerts.system_device(s)) == 0


def test_phones_linked_flag(family):  # noqa: ANN001
    from tests.test_people_sync import _child_phone

    mom, kid = family["mom"], family["kid"]
    url = f"/v1/people/{kid}/phones"
    assert mom.c.get(url, headers=mom.h).json() == {"patient_phone": False}
    _child_phone(family)
    assert mom.c.get(url, headers=mom.h).json() == {"patient_phone": True}
    other = nid()
    assert mom.c.get(f"/v1/people/{other}/phones", headers=mom.h).status_code == 403
