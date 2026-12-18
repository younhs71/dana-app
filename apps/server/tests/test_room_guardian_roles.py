"""방 구조 · 보호자 역할 설계 v4.0(희성님 12/19): 보호자 처음 값 · 알림 받기 3수준 · 알림 방식 · 대신 적기 바꾸는 사람 ·
가상 환자에 본인 폰이 붙으면 같은 사람 · 같은 방. 예시 사람 · 약은 지어낸 것."""

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from tests.test_people_sync import (
    Phone,
    add_med_and_schedule,
    consent_all,
    rows_of,
    share_ok,
    up,
)

SEOUL = ZoneInfo("Asia/Seoul")


def _dad(family, perm: str | None = None) -> tuple[Phone, str]:  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    share_ok(mom, kid)
    body = {"person_id": kid, "role": "guardian_phone"} | ({"permission": perm} if perm else {})
    inv = mom.post("/v1/invites", body, 201)
    dad = Phone(family["client"])
    me = dad.post("/v1/invites/accept", {"code": inv["code"], "me": {"display_name": "아빠"}})["me"]
    return dad, me


def test_guardian_defaults_write_on_missed_only_push(family):  # noqa: ANN001
    """AT-GRD-01: 초대로 이은 보호자 처음 값 = 대신 적기 켬 · 놓쳤을 때만(30분) · 매번 끔 · 푸시"""
    consent_all(family["mom"], family["kid"], child=True)
    dad, me = _dad(family)
    got = dad.pull_all()
    link = next(r for r in rows_of(got, "care_link") if r["guardian_id"] == me)
    assert link["permission"] == "manage"
    prefs = {p["kind"]: p for p in rows_of(got, "alert_pref") if p["receiver_id"] == me}
    assert prefs["no_record"]["enabled"] is True and prefs["no_record"]["delay_min"] == 30
    assert prefs["on_time"]["enabled"] is False
    assert "style" not in prefs["no_record"]  # 서버에만 두는 열(폰 DB · APK 그대로)
    r = dad.c.get(f"/v1/people/{family['kid']}/alert-style", headers=dad.h)
    assert r.status_code == 200 and r.json() == {"style": "push"}


def test_alert_style_only_by_receiver(family):  # noqa: ANN001
    """AT-GRD-02: 알림 방식은 받는 보호자 본인이 바꾼다(보기만이어도). 본인 방 · 모르는 사람은 막힘"""
    consent_all(family["mom"], family["kid"], child=True)
    dad, _ = _dad(family, "view")
    kid = family["kid"]
    r = dad.c.put(f"/v1/people/{kid}/alert-style", json={"style": "alarm"}, headers=dad.h)
    assert r.status_code == 204
    assert dad.c.get(f"/v1/people/{kid}/alert-style", headers=dad.h).json() == {"style": "alarm"}
    # 엄마 쪽 값은 그대로(보호자마다 따로)
    mom = family["mom"]
    assert mom.c.get(f"/v1/people/{kid}/alert-style", headers=mom.h).json() == {"style": "push"}
    bad = dad.c.put(f"/v1/people/{kid}/alert-style", json={"style": "loud"}, headers=dad.h)
    assert bad.status_code == 422
    gran = family["gran"]  # 아빠가 볼 수 없는 사람
    assert dad.c.get(f"/v1/people/{gran}/alert-style", headers=dad.h).status_code == 403


def test_write_switch_changed_by_patient_or_guardian_of_phoneless(family):  # noqa: ANN001
    """AT-GRD-03: 대신 적기 켬/끔 — 아이 · 가상 환자는 대신 적기 켠 보호자가, 본인 폰 어른은 본인만"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    dad, dad_id = _dad(family)
    r = mom.c.put(f"/v1/people/{kid}/guardians/{dad_id}", json={"permission": "view"}, headers=mom.h)
    assert r.status_code == 204  # 아이(폰 없음/아이 폰)는 보호자가 바꾼다

    # 본인 폰 어른(엄마 본인)을 아빠가 챙기면, 아빠 · 다른 보호자는 엄마의 대신 적기를 바꿀 수 없다
    me = family["me"]
    share_ok(mom, me)
    inv = mom.post("/v1/invites", {"person_id": me, "role": "guardian_phone"}, 201)
    sis = Phone(family["client"])
    sis_id = sis.post("/v1/invites/accept", {"code": inv["code"], "me": {"display_name": "동생"}})["me"]
    inv2 = mom.post("/v1/invites", {"person_id": me, "role": "guardian_phone"}, 201)
    bro = Phone(family["client"])
    bro.post("/v1/invites/accept", {"code": inv2["code"], "me": {"display_name": "형"}})
    r = bro.c.put(f"/v1/people/{me}/guardians/{sis_id}", json={"permission": "view"}, headers=bro.h)
    assert r.status_code == 403 and r.json()["code"] == "COM0002"
    r = mom.c.put(f"/v1/people/{me}/guardians/{sis_id}", json={"permission": "view"}, headers=mom.h)
    assert r.status_code == 204


def test_virtual_patient_joins_same_room(family):  # noqa: ANN001
    """AT-RMN-01: 보호자만 가입해 만든 가상 환자(폰 없음)에 본인 폰이 붙으면 같은 사람 · 같은 방, 폰 종류는 own"""
    mom, gran = family["mom"], family["gran"]
    rooms = [r for r in rows_of(mom.pull_all(), "chat_room") if r["person_id"] == gran]
    inv = mom.post("/v1/invites", {"person_id": gran, "role": "patient_phone"}, 201)
    phone = Phone(family["client"])
    out = phone.post("/v1/invites/accept", {"link_token": inv["link_token"]})
    assert out["person_id"] == gran and out["me"] == gran
    got = phone.pull_all()
    person = next(p for p in rows_of(got, "person") if p["id"] == gran)
    assert person["phone_kind"] == "own"
    same = [r for r in rows_of(got, "chat_room") if r["person_id"] == gran]
    assert {r["id"] for r in same} == {r["id"] for r in rooms}  # 새 방을 만들지 않음


def test_every_time_alert_and_taken_news(family, monkeypatch):  # noqa: ANN001
    """AT-ALR-01: 매번(on_time)이면 약 시각에 한 번 · 놓쳤을 때만이면 약 시각엔 없음. 약 이름 없음"""
    from dana import alerts, push
    from dana import db as dbm

    monkeypatch.setattr(push, "sender", lambda: lambda t: True)
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    add_med_and_schedule(mom, kid)
    planned = datetime.combine(date.today(), datetime.min.time().replace(hour=8), SEOUL)
    s = dbm.session_factory()()
    try:
        assert alerts.tick(s, planned + timedelta(minutes=1))["no_record"] == 0  # 놓쳤을 때만: 약 시각엔 없음
    finally:
        s.close()
    every = next(p for p in rows_of(mom.pull_all(), "alert_pref") if p["person_id"] == kid and p["kind"] == "on_time")
    assert mom.push(up("alert_pref", {"id": every["id"], "enabled": True}, every["version"]))[0]["status"] == "ok"
    s = dbm.session_factory()()
    try:
        assert alerts.tick(s, planned + timedelta(minutes=2))["no_record"] == 1
        assert alerts.tick(s, planned + timedelta(minutes=10))["no_record"] == 0  # 한 번만
    finally:
        s.close()
    lines = [m for m in rows_of(mom.pull_all(), "chat_message") if str(m["subject_key"]).startswith("alert:on_time:")]
    assert lines and lines[0]["body"].startswith("하늘이의 아침 약 시간이에요\n8:00 약")
    assert "약A" not in lines[0]["body"]
