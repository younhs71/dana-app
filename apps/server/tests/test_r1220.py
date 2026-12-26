"""12/20 하늘이 폰 오류 신고 묶음(서버 몫).

- 생활 시간이 새 APK 뒤 기본값으로 돌아감: 폰이 서버 기본 줄을 받기 전에 새 id로 저장하면 UNIQUE(person_id, slot)로
  거절돼 폰에만 남던 것 → 같은 칸 줄을 폰 값으로 고치고 돌려준다.
- R-1220-04 진단 기록: 오류 신고의 '함께 보낼 정보'에 최근 약 시각 바뀜(trail)을 받아 두고 운영자에게 보인다.

예시 사람 · 내용은 지어낸 것.
"""

import pytest

from tests.test_people_sync import Phone, consent_all, nid, rows_of, up
from tests.test_support import _bug


@pytest.mark.scenario("UT-SV-LT-01")
def test_life_time_same_slot_new_id_updates_server_row(family):  # noqa: ANN001
    mom, me = family["mom"], family["me"]
    consent_all(mom, me)
    server = {r["slot"]: r for r in rows_of(mom.pull_all(), "life_time") if r["person_id"] == me}
    assert server["lunch"]["at_time"].startswith("12:30")
    # 폰이 서버 줄을 받기 전에 점심을 11:30으로 새 id 줄로 저장(옛 앱)
    ghost = nid()
    res = mom.push(up("life_time", {"id": ghost, "person_id": me, "slot": "lunch", "at_time": "11:30"}))
    assert res[0]["status"] == "conflict", res
    row = res[0]["row"]
    assert row["id"] == server["lunch"]["id"] and row["at_time"].startswith("11:30")
    # 그 폰 줄을 다시 고쳐도(아직 새 id) 서버 줄이 따라 고쳐진다
    res = mom.push(up("life_time", {"id": ghost, "person_id": me, "slot": "lunch", "at_time": "11:00"}))
    assert res[0]["status"] == "conflict" and res[0]["row"]["at_time"].startswith("11:00")
    # 새로 받는 폰(사본을 비운 새 APK)도 바꾼 값을 받는다
    again = {r["slot"]: r for r in rows_of(mom.pull_all(), "life_time") if r["person_id"] == me}
    assert again["lunch"]["at_time"].startswith("11:00")
    assert len([r for r in rows_of(mom.pull_all(), "life_time") if r["person_id"] == me]) == 5


@pytest.mark.scenario("UT-SV-DIAG-01")
def test_bug_report_keeps_trail(family):  # noqa: ANN001
    mom = family["mom"]
    trail = [
        {
            "at": "2026-12-20T00:04:00.000Z",
            "screen": "TP1",
            "what": "time.pick",
            "from": "08:00",
            "to": "00:00",
            "via": "TP1 open 08:00 > hour 12 tap 00:00 > ok 00:00",
            "web": "685",
        },
        {
            "at": "2026-12-20T00:04:01.000Z",
            "screen": "M7",
            "what": "dose_schedule.fixed_time",
            "row": "ab12cd34",
            "to": "00:00",
        },
    ]
    info = {"app_ver": "0.1.643", "web_ver": "685", "model": "SM-S942N", "os": "Android 17", "trail": trail}
    b = _bug(mom, device_info=info)
    d = mom.c.get(f"/v1/support/tickets/{b['id']}", headers=mom.h).json()
    got = d["device_info"]["trail"]
    assert [e["what"] for e in got] == ["time.pick", "dose_schedule.fixed_time"]
    assert got[0]["from"] == "08:00" and got[0]["via"].endswith("ok 00:00")


@pytest.mark.scenario("UT-SV-DIAG-02")
def test_trail_rejects_free_text(family):  # noqa: ANN001
    mom = family["mom"]
    bad = [{"at": "x", "screen": "M7", "what": "medication.name", "to": "가나정"}]
    body = {
        "id": nid(),
        "kind": "bug",
        "category": "alarm",
        "body": "시험",
        "device_info": {"app_ver": "1", "web_ver": "1", "model": "m", "os": "o", "trail": bad},
    }
    r = mom.c.post("/v1/support/tickets", json=body, headers=mom.h)
    assert r.status_code == 422


@pytest.mark.scenario("UT-SV-LT-02")
def test_life_time_same_slot_keeps_value_other_phone_set(family):  # noqa: ANN001
    """실사용 데이터 보호: 다른 폰(또는 사람)이 이미 고친 서버 값은 새 id 줄이 와도 그대로 둔다"""

    from datetime import time

    from dana import access, db
    from dana.schema import TABLES

    mom, me = family["mom"], family["me"]
    consent_all(mom, me)
    server = {r["slot"]: r for r in rows_of(mom.pull_all(), "life_time") if r["person_id"] == me}
    t = TABLES["life_time"]
    other = Phone(family["client"]).device_id
    with db.session_factory()() as s, access.bypass(s):  # 다른 폰이 07:30으로 고친 것처럼(PostgreSQL RLS 우회)
        done = s.execute(
            t.update()
            .where(t.c.id == server["morning"]["id"])
            .values(at_time=time(7, 30), version=2, updated_device=other)
        )
        assert done.rowcount == 1
        s.commit()
    res = mom.push(up("life_time", {"id": nid(), "person_id": me, "slot": "morning", "at_time": "08:00"}))
    assert res[0]["status"] == "conflict", res
    assert res[0]["row"]["id"] == server["morning"]["id"] and res[0]["row"]["at_time"].startswith("07:30")
    again = {r["slot"]: r for r in rows_of(mom.pull_all(), "life_time") if r["person_id"] == me}
    assert again["morning"]["at_time"].startswith("07:30")
