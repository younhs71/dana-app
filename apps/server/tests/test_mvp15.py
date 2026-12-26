"""MVP 1.5: 몸 상태·물·잠(health_log, C5·S4) · 알림 쉬기(med_pause, M10)."""

import pytest
import sqlalchemy as sa

from tests.test_family_erase import _dad, nid
from tests.test_people_sync import consent_all, join, rows_of, up


def _db():  # noqa: ANN202
    from dana.db import session_factory

    return session_factory()()


@pytest.mark.scenario("UT-SV-23")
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
    row = {"id": nid(), "person_id": kid, "starts_date": "2026-12-06", "ends_date": "2026-12-08", "reason": "여행"}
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
        "starts_date": (today - timedelta(days=3)).isoformat(),
        "ends_date": today.isoformat(),
    }
    assert mom.push(up("med_pause", pause))[0]["status"] == "ok"
    with _db() as s, bypass(s):
        t = TABLES["dose_schedule"]
        s.execute(t.update().where(t.c.id == sched).values(starts_date=today - timedelta(days=5)))
        assert plan.plan(s, kid, today, seoul) == []
        assert len(plan.plan(s, kid, today + timedelta(days=1), seoul)) == 1
        now = datetime.combine(today, datetime.min.time().replace(hour=9), seoul)
        assert guardian.two_days_missing(s, now, alerts.system_device(s)) == 0


def test_phones_linked_flag(family):  # noqa: ANN001
    from tests.test_people_sync import _child_phone

    mom, kid = family["mom"], family["kid"]
    url = f"/v1/people/{kid}/phones"
    assert mom.c.get(url, headers=mom.h).json() == {"patient_phone": False, "linked_at": None, "last_seen_at": None}
    _child_phone(family)
    got = mom.c.get(url, headers=mom.h).json()
    assert got["patient_phone"] is True and got["linked_at"]
    # I-010: '이어짐' 시각은 기기 등록이 아니라 초대를 받은 시각
    from datetime import UTC, datetime

    import sqlalchemy as sa

    from dana import db as dbm
    from dana.access import bypass

    s = dbm.session_factory()()
    try:
        with bypass(s):
            used = s.execute(sa.text("SELECT used_at FROM invite WHERE status = 'used'")).scalar()
    finally:
        s.close()
    used = used if isinstance(used, datetime) else datetime.fromisoformat(str(used))  # SQLite는 글자로 준다
    used = used if used.tzinfo else used.replace(tzinfo=UTC)
    assert datetime.fromisoformat(got["linked_at"].replace("Z", "+00:00")) == used.astimezone(UTC)
    # F4 아이 폰에서 보호자 부르는 말: 챙김 관계에 서버가 채운다
    links = rows_of(mom.pull_all(), "care_link")
    mine = next(r for r in links if r["person_id"] == kid and r["guardian_id"] == family["me"])
    assert mine["guardian_name"]
    other = nid()
    assert mom.c.get(f"/v1/people/{other}/phones", headers=mom.h).status_code == 403


def test_gap_decisions_person_fields_and_room_read(family):  # noqa: ANN001
    """12/5 결정: 성별·전화번호(암호화)·방 읽음(보기만 가족도 내 줄은 씀)"""

    import sqlalchemy as sa

    from dana.access import bypass
    from dana.schema import TABLES

    mom, kid = family["mom"], family["kid"]
    ver = next(r for r in rows_of(mom.pull_all(), "person") if r["id"] == kid)["version"]
    res = mom.push(up("person", {"id": kid, "sex": "female", "phone": "010-0000-0000"}, ver))
    assert res[0]["status"] == "ok", res
    assert mom.push(up("person", {"id": kid, "sex": "x"}, ver + 1))[0]["status"] != "ok"
    with _db() as s, bypass(s):
        raw = s.execute(sa.select(TABLES["person"].c.phone).where(TABLES["person"].c.id == kid)).scalar()
    assert raw and b"010" not in bytes(raw)
    dad, dad_id = _dad(family)
    room = next(r for r in rows_of(mom.pull_all(), "chat_room") if r["person_id"] == kid)
    mine = {
        "id": nid(),
        "person_id": kid,
        "room_id": room["id"],
        "reader_id": dad_id,
        "read_at": "2026-12-05T10:00:00+00:00",
    }
    r = dad.push(up("room_read", mine))
    assert r[0]["status"] == "ok", r
    other = {**mine, "id": nid(), "reader_id": family["me"]}
    assert dad.push(up("room_read", other))[0]["status"] == "forbidden"


def test_weekend_life_time(family):  # noqa: ANN001
    from datetime import date, time
    from zoneinfo import ZoneInfo

    from dana import plan
    from dana.access import bypass
    from dana.schema import TABLES
    from tests.test_people_sync import add_med_and_schedule

    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    _, _, sched = add_med_and_schedule(mom, kid)
    with _db() as s, bypass(s):
        t = TABLES["dose_schedule"]
        s.execute(
            t.update().where(t.c.id == sched).values(starts_date=date(2026, 12, 1), fixed_time=None, slot="morning")
        )
        lt = TABLES["life_time"]
        s.execute(lt.update().where(lt.c.person_id == kid, lt.c.slot == "morning").values(weekend_time=time(10, 0)))
        sat = plan.plan(s, kid, date(2026, 12, 5), ZoneInfo("Asia/Seoul"))
        fri = plan.plan(s, kid, date(2026, 12, 4), ZoneInfo("Asia/Seoul"))
    assert sat and sat[0].at.hour == 10
    assert fri and fri[0].at.hour != 10


def test_guardian_name_backfill(family):  # noqa: ANN001
    """F4: 이름 칸이 비어 있던 챙김 관계는 tick이 채운다"""

    import sqlalchemy as sa

    from dana import alerts
    from dana.access import bypass
    from dana.schema import TABLES

    cl = TABLES["care_link"]
    with _db() as s, bypass(s):
        s.execute(sa.update(cl).values(guardian_name=None))
        s.commit()
        alerts.backfill_guardian_names(s, alerts.system_device(s))
        s.commit()
        left = s.execute(sa.select(sa.func.count()).select_from(cl).where(cl.c.guardian_name.is_(None))).scalar()
    assert left == 0


def test_schedule_time_change_is_logged(family):  # noqa: ANN001
    """I-019: 시각을 '이후 모두' 바꾸면(생활 시간 칸 → 직접 시각) 바뀐 이력에 '시간 바뀜'(time)"""
    from tests.test_people_sync import add_med_and_schedule

    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    bundle, _, sched = add_med_and_schedule(mom, kid)
    row = next(r for r in rows_of(mom.pull_all(), "dose_schedule") if r["id"] == sched)
    res = mom.push(up("dose_schedule", {"id": sched, "slot": None, "fixed_time": "13:30"}, row["version"]))
    assert res[0]["status"] == "ok", res
    kinds = [c["kind"] for c in rows_of(mom.pull_all(), "med_change") if c["bundle_id"] == bundle]
    assert "time" in kinds and "start" in kinds
    # 시각이 그대로면(알림 방식만 바꿈) 남기지 않는다
    row = next(r for r in rows_of(mom.pull_all(), "dose_schedule") if r["id"] == sched)
    mom.push(up("dose_schedule", {"id": sched, "alert_mode": "quiet"}, row["version"]))
    kinds = [c["kind"] for c in rows_of(mom.pull_all(), "med_change") if c["bundle_id"] == bundle]
    assert kinds.count("time") == 1


def test_schedule_split_is_logged_as_time(family):  # noqa: ANN001
    """D-056: 오늘 이미 적은 뒤 '이후 모두'면 일정을 나눈다(앞 일정 오늘까지 + 새 일정 내일부터) → 시각 바뀜"""
    from datetime import date, timedelta

    from tests.test_people_sync import add_med_and_schedule

    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    bundle, _, sched = add_med_and_schedule(mom, kid)
    row = next(r for r in rows_of(mom.pull_all(), "dose_schedule") if r["id"] == sched)
    today = date.fromisoformat(str(row["starts_date"])[:10])
    res = mom.push(up("dose_schedule", {"id": sched, "ends_date": today.isoformat()}, row["version"]))
    assert res[0]["status"] == "ok", res
    new = {
        "id": nid(),
        "person_id": kid,
        "bundle_id": bundle,
        "slot": None,
        "fixed_time": "14:00",
        "meal": "any",
        "alert_mode": "sound",
        "starts_date": (today + timedelta(days=1)).isoformat(),
    }
    res = mom.push(up("dose_schedule", new))
    assert res[0]["status"] == "ok", res
    kinds = [c["kind"] for c in rows_of(mom.pull_all(), "med_change") if c["bundle_id"] == bundle]
    assert kinds.count("time") == 1


def test_bundle_end_is_logged(family):  # noqa: ANN001
    """I-041: 묶음을 그만 먹으면 바뀐 이력에 '그만 먹음'(end) 한 줄 — 보여 줄 한 장에 그만 먹은 날"""
    from tests.test_people_sync import add_med_and_schedule

    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    bundle, _, _ = add_med_and_schedule(mom, kid)
    row = next(r for r in rows_of(mom.pull_all(), "med_bundle") if r["id"] == bundle)
    res = mom.push(up("med_bundle", {"id": bundle, "status": "ended"}, row["version"]))
    assert res[0]["status"] == "ok", res
    kinds = [c["kind"] for c in rows_of(mom.pull_all(), "med_change") if c["bundle_id"] == bundle]
    assert kinds.count("end") == 1


@pytest.mark.scenario("UT-SV-10")
def test_child_phone_gets_guardian_name_on_link(family):  # noqa: ANN001
    """R6 확인(K1 '가족이'): 관계의 부르는 말이 비어 있어도 아이 폰을 이을 때 채워 아이 폰이 바로 '엄마가'"""
    from dana.access import bypass
    from dana.schema import TABLES
    from tests.test_people_sync import _child_phone

    cl = TABLES["care_link"]
    with _db() as s, bypass(s):
        s.execute(sa.update(cl).where(cl.c.person_id == family["kid"]).values(guardian_name=None))
        s.commit()
    child = _child_phone(family)
    links = [r for r in rows_of(child.pull_all(), "care_link") if r["person_id"] == family["kid"]]
    assert links and all(r.get("guardian_name") for r in links)


def test_view_only_change_is_restored(family):  # noqa: ANN001
    """D-072 · D-076: 보기만 보호자가 고친 줄은 거절 + 서버 줄(폰이 되돌림), 새 줄은 missing"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    dad, _ = _dad(family, "view")
    place = next(r for r in rows_of(dad.pull_all(), "symptom_place") if r["person_id"] == kid)
    res = dad.push(up("symptom_place", {"id": place["id"], "important": not place["important"]}, place["version"]))
    assert res[0]["status"] == "forbidden" and res[0]["row"]["important"] == place["important"]
    res = dad.push(up("symptom_place", {"id": nid(), "person_id": kid, "name": "새 곳", "sort_order": 99}))
    assert res[0]["status"] == "forbidden" and res[0].get("missing") is True


def test_important_symptom_without_severity(family):  # noqa: ANN001
    """검수 t1808 ①: 중요 증상은 세기 없이(둘 다 null) 적을 수 있고, 한쪽만 비면 거절"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    place = next(r for r in rows_of(mom.pull_all(), "symptom_place") if r["person_id"] == kid)
    base = {
        "person_id": kid,
        "place_id": place["id"],
        "place_name": "머리",
        "started_at": "2026-12-06T01:00:00Z",
        "timer_started_at": "2026-12-06T01:00:00Z",
        "local_date": "2026-12-06",
        "entered_via": "guardian",
    }
    ok = mom.push(up("symptom_record", {"id": nid(), **base, "severity": None, "severity_word": None}))
    assert ok[0]["status"] == "ok", ok
    bad = mom.push(up("symptom_record", {"id": nid(), **base, "severity": 3, "severity_word": None}))
    assert bad[0]["status"] == "invalid"


def test_child_accept_returns_guardian_name(family):  # noqa: ANN001
    """I-047: 아이 폰 받기 응답에 보호자 부르는 말 — K1이 처음부터 "엄마가"로"""
    from tests.test_people_sync import Phone

    inv = family["mom"].post("/v1/invites", {"person_id": family["kid"], "role": "patient_phone"}, 201)
    child = Phone(family["client"])
    out = join(child, {"link_token": inv["link_token"]})
    assert out["role"] == "patient_phone" and out.get("guardian_name")


def test_d112_partial_edit_of_unknown_row_keeps_phone_row(family):  # noqa: ANN001
    """D-112: 서버에 없는 기록(이 폰에서만 쓰는 사람)을 일부 칸만 고쳐 보내면 거절하되 missing은 주지 않음"""
    mom = family["mom"]
    res = mom.push(up("symptom_record", {"id": nid(), "duration_min": 30, "duration_unknown": False}, 1))
    assert res[0]["status"] == "forbidden"
    assert res[0].get("message") == "not_on_server" and "missing" not in res[0]


def test_time_cell_pause_across_bundles(family):  # noqa: ANN001
    """M10 '아침 묶음' 쉬기: 처방 묶음이 달라도 같은 때 약은 모두 쉬고, 저녁은 그대로. 칸이 둘 다/하나도 없으면 거절"""
    from datetime import date, timedelta
    from zoneinfo import ZoneInfo

    from dana.access import bypass
    from dana.plan import plan

    today, day = date.today(), date.today().isoformat()
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    for slot, fixed in (("morning", None), ("morning", None), ("dinner", None), (None, "13:30")):
        b = nid()
        mom.push(up("med_bundle", {"id": b, "person_id": kid, "kind": "bundle", "name": "묶음", "status": "active"}))
        row = {"id": nid(), "person_id": kid, "bundle_id": b, "slot": slot, "fixed_time": fixed, "meal": "any"}
        res = mom.push(up("dose_schedule", {**row, "alert_mode": "sound", "starts_date": day}))
        assert res[0]["status"] == "ok", res

    def left(on: date) -> list[str]:
        with _db() as s, bypass(s):
            return [p.slot or "13:30" for p in plan(s, kid, on, ZoneInfo("Asia/Seoul"))]

    assert left(today) == ["morning", "morning", "13:30", "dinner"]
    base = {"person_id": kid, "starts_date": day, "ends_date": day, "reason": "검사 전 금식"}
    pause = {"id": nid(), **base, "slot": "morning", "fixed_time": None}
    assert mom.push(up("med_pause_time", pause))[0]["status"] == "ok"
    assert left(today) == ["13:30", "dinner"]
    assert left(today + timedelta(days=1)) == ["morning", "morning", "13:30", "dinner"]
    at = {"id": nid(), **base, "slot": None, "fixed_time": "13:30"}
    assert mom.push(up("med_pause_time", at))[0]["status"] == "ok"
    assert left(today) == ["dinner"]
    got = next(r for r in rows_of(mom.pull_all(), "med_pause_time") if r["id"] == at["id"])
    assert got["fixed_time"] == "13:30" and got["reason"] == "검사 전 금식"
    for bad in ({"slot": None, "fixed_time": None}, {"slot": "dinner", "fixed_time": "13:30"}):
        assert mom.push(up("med_pause_time", {"id": nid(), **base, **bad}))[0]["status"] == "invalid"
    dad, _ = _dad(family, "view")
    assert dad.push(up("med_pause_time", {**pause, "id": nid()}))[0]["status"] == "forbidden"
