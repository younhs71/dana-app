"""D-0101-04(희성님 1/1): 처방이 달라 같은 시각에 회차가 둘이면 보호자 폰 알림이 똑같이 두 번 왔다 → 한 번만.
환자 혼자 · 환자+보호자 · 보호자만(폰 없는 환자) · 아이 폰을 함께 본다. 예시 사람 · 약은 지어낸 것."""

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from dana.sync import occurrence_id
from tests.test_pair_rule import _invite, _patient
from tests.test_people_sync import (
    TODAY,
    Phone,
    _bundle_of,
    _child_phone,
    add_med_and_schedule,
    backdate,
    consent_all,
    iso,
    join,
    rows_of,
    share_ok,
    up,
)

SEOUL = ZoneInfo("Asia/Seoul")
EIGHT = datetime.combine(date.today(), datetime.min.time().replace(hour=8), SEOUL)
S7 = "하늘이의 아침 약 기록이 아직 없어요\n8:00 약 · 30분이 지났어요"


@pytest.fixture(autouse=True)
def _push_on(monkeypatch):  # noqa: ANN001, ANN202
    from dana import push

    monkeypatch.setattr(push, "sender", lambda: lambda t: True)


def _tick(minutes: float) -> dict:
    from dana import alerts
    from dana import db as dbm

    s = dbm.session_factory()()
    try:
        return alerts.tick(s, EIGHT + timedelta(minutes=minutes))
    finally:
        s.close()


def _twins(phone: Phone, pid: str) -> list[str]:
    """처방 둘, 모두 아침 8:00 → 오늘 회차 둘"""
    scheds = [add_med_and_schedule(phone, pid)[2] for _ in range(2)]
    backdate()
    return scheds


def _record(phone: Phone, pid: str, sched: str, status: str, via: str, minutes: float, **more) -> str:  # noqa: ANN003
    occ = occurrence_id(sched, TODAY)
    at = iso(EIGHT + timedelta(minutes=minutes))
    row = {"id": occ, "person_id": pid, "schedule_id": sched, "local_date": TODAY, "planned_at": iso(EIGHT)}
    row["bundle_id"] = _bundle_of(phone, sched)
    row |= {"status": status, "entered_via": via} | ({"taken_at": at} if status == "taken" else {}) | more
    res = phone.push(up("dose_occurrence", row))
    assert res[0]["status"] == "ok", res
    return occ


def _lines(phone: Phone, kind: str, to: str | None = None) -> list[dict]:
    got = [m for m in rows_of(phone.pull_all(), "chat_message") if str(m["subject_key"]).startswith(kind)]
    return [m for m in got if to is None or str(m["subject_key"]).endswith(to)]


def _pref(phone: Phone, pid: str, me: str, kind: str, **v) -> None:  # noqa: ANN003
    rows = rows_of(phone.pull_all(), "alert_pref")
    p = next(r for r in rows if (r["person_id"], r["receiver_id"], r["kind"]) == (pid, me, kind))
    assert phone.push(up("alert_pref", {"id": p["id"], **v}, p["version"]))[0]["status"] == "ok"


@pytest.mark.parametrize("who", ["kid", "gran"])
def test_one_no_record_for_same_time(family, who):  # noqa: ANN001
    """아이(보호자가 챙김) · 폰 없는 환자(보호자만): 같은 시각 회차 둘이면 S7 한 줄, 다음 주기에도 더 오지 않음"""
    mom, pid = family["mom"], family[who]
    consent_all(mom, pid, child=who == "kid")
    scheds = _twins(mom, pid)
    assert _tick(20)["no_record"] == 0
    assert _tick(31)["no_record"] == 1
    assert _tick(51)["no_record"] == 0
    lines = _lines(mom, "alert:no_record:")
    assert len(lines) == 1
    assert lines[0]["body"].endswith("의 아침 약 기록이 아직 없어요\n8:00 약 · 30분이 지났어요")
    # 열쇠에 두 회차가 모두 있고 끝은 받을 보호자(폰 NewsRules.forMe)
    _, _, ids, to = lines[0]["subject_key"].split(":")
    assert set(ids.split(",")) == {occurrence_id(s, TODAY) for s in scheds} and to == family["me"]


@pytest.mark.parametrize("first", [0, 1])
def test_one_left_still_alerts(family, first):  # noqa: ANN001
    """둘 가운데 하나만 적었으면 남은 약을 알린다(어느 쪽이 먼저여도). 둘 다 적었으면 알리지 않는다"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    scheds = _twins(mom, kid)
    _record(mom, kid, scheds[first], "taken", "guardian", 5)
    assert _tick(31)["no_record"] == 1
    assert [m["body"] for m in _lines(mom, "alert:no_record:")] == [S7]
    _record(mom, kid, scheds[1 - first], "taken", "guardian", 35)
    assert _tick(51)["no_record"] == 0


def test_both_recorded_no_alert(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    for s in _twins(mom, kid):
        _record(mom, kid, s, "taken", "guardian", 5)
    assert _tick(31)["no_record"] == 0 and _lines(mom, "alert:no_record:") == []


def test_postponed_one_keeps_its_own_alert(family):  # noqa: ANN001
    """하나만 8:40으로 미뤘으면 남은 것은 8:30에, 미룬 것은 9:10에 따로 알린다"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    scheds = _twins(mom, kid)
    _record(mom, kid, scheds[0], "postponed", "guardian", 5, moved_at=iso(EIGHT + timedelta(minutes=40)))
    assert _tick(31)["no_record"] == 1
    assert _tick(51)["no_record"] == 0
    assert _tick(71)["no_record"] == 1
    assert {m["body"].split("\n")[1] for m in _lines(mom, "alert:no_record:")} == {
        "8:00 약 · 30분이 지났어요",
        "8:40 약 · 30분이 지났어요",
    }


def test_both_postponed_together_or_after_alert(family):  # noqa: ANN001
    """한 번에 미뤄 시각이 몇 초 어긋나도 한 줄. 알린 뒤에 미룬 것은 전처럼 다시 알리지 않는다"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    scheds = _twins(mom, kid)
    for i, s in enumerate(scheds):
        _record(mom, kid, s, "postponed", "guardian", 5, moved_at=iso(EIGHT + timedelta(minutes=40, seconds=3 * i)))
    assert _tick(31)["no_record"] == 0
    assert _tick(70)["no_record"] == 1  # 두 번째는 아직 3초 모자라지만 함께
    assert _tick(90)["no_record"] == 0
    assert len(_lines(mom, "alert:no_record:")) == 1


def test_postpone_after_shared_alert(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    scheds = _twins(mom, kid)
    assert _tick(31)["no_record"] == 1
    _record(mom, kid, scheds[1], "postponed", "guardian", 35, moved_at=iso(EIGHT + timedelta(minutes=60)))
    assert _tick(95)["no_record"] == 0


def test_old_single_keys_are_respected(family):  # noqa: ANN001
    """배포 앞에 회차마다 알린 줄(옛 열쇠)이 있으면 배포 뒤 다시 알리지 않는다"""
    from dana import alerts
    from dana import db as dbm
    from dana.access import bypass

    mom, kid, me = family["mom"], family["kid"], family["me"]
    consent_all(mom, kid, child=True)
    scheds = _twins(mom, kid)
    s = dbm.session_factory()()
    try:
        with bypass(s):
            for x in scheds:
                key = f"alert:no_record:{occurrence_id(x, TODAY)}:{me}"
                assert alerts._post(s, kid, key, S7, alerts.system_device(s))
            s.commit()
    finally:
        s.close()
    assert _tick(31)["no_record"] == 0


def test_two_guardians_each_get_one(family):  # noqa: ANN001
    """보호자 둘(간격 30분 · 60분): 저마다 제 간격에 한 줄"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    share_ok(mom, kid)
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "guardian_phone"}, 201)
    dad = Phone(family["client"])
    dad_id = join(dad, {"code": inv["code"], "name": "아빠"})["me"]
    _pref(dad, kid, dad_id, "no_record", delay_min=60)
    _twins(mom, kid)
    assert [_tick(m)["no_record"] for m in (31, 45, 61, 75)] == [1, 0, 1, 0]
    assert len(_lines(mom, "alert:no_record:", family["me"])) == 1
    assert len(_lines(mom, "alert:no_record:", dad_id)) == 1


def test_every_time_and_taken_news_once(family, monkeypatch):  # noqa: ANN001
    """'매번' 보호자: 약 시각 알림도, 아이 폰이 한 번에 적은 '먹었어요'도 한 번. 따로 먹으면 따로"""
    from dana import guardian

    monkeypatch.setattr(guardian, "past_day", lambda *a: False)  # 시험 기계 시계가 한국 자정을 넘긴 때에도 같게
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    scheds = _twins(mom, kid) + _twins(mom, kid)[:1]
    _pref(mom, kid, family["me"], "on_time", enabled=True)
    assert _tick(1)["no_record"] == 1 and _tick(11)["no_record"] == 0
    assert [m["body"] for m in _lines(mom, "alert:on_time:")] == ["하늘이의 아침 약 시간이에요\n8:00 약"]
    child = _child_phone(family)
    now = (datetime.now(UTC) - EIGHT).total_seconds() / 60  # 앞날 시각은 서버가 받지 않는다
    for s, m in ((scheds[0], now - 20), (scheds[1], now - 19.95)):
        _record(child, kid, s, "taken", "child_phone", m)
    assert len(_lines(mom, "news:taken:")) == 1
    _record(child, kid, scheds[2], "taken", "child_phone", now - 5)
    assert len(_lines(mom, "news:taken:")) == 2


def test_patient_alone_then_guardian(client):  # noqa: ANN001
    """환자 혼자면 알림 줄이 없고, 어른 환자에게 보호자가 이어지면 그 보호자에게 한 줄"""
    pat, me = _patient(client)
    _twins(pat, me)
    assert _tick(31)["no_record"] == 0 and _lines(pat, "alert:") == []
    mom = Phone(client)
    mom_id = join(mom, {"link_token": _invite(pat, me)["link_token"]})["me"]
    backdate()
    assert _tick(31)["no_record"] == 1
    assert len(_lines(mom, "alert:no_record:", mom_id)) == 1
