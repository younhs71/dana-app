"""MVP1 나머지: 병 이름 암호화(OP7·OP8) · 지표 이벤트(FR-PLT-002) · 받는 사람의 알림 설정(GM8) · 새 폰으로 옮기기."""

import json

import pytest
import sqlalchemy as sa

from tests.test_family_erase import _dad
from tests.test_people_sync import Phone, join, rows_of, up


def _db():  # noqa: ANN202
    from dana.db import session_factory

    return session_factory()()


@pytest.mark.scenario("IT-R-094N")
def test_conditions_encrypted(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    person = next(p for p in rows_of(mom.pull_all(), "person") if p["id"] == kid)
    value = json.dumps([{"name": "병A", "year": 2025}], ensure_ascii=False)
    res = mom.push(up("person", {"id": kid, "conditions": value}, base=person["version"]))
    assert res[0]["status"] == "ok"
    got = next(p for p in rows_of(mom.pull_all(), "person") if p["id"] == kid)
    assert json.loads(got["conditions"])[0]["name"] == "병A"
    from dana.access import bypass
    from dana.schema import TABLES

    with _db() as s, bypass(s):
        raw = s.execute(sa.select(TABLES["person"].c.conditions).where(TABLES["person"].c.id == kid)).scalar()
    assert raw and "병A".encode() not in bytes(raw)  # DB에는 암호문만


@pytest.mark.scenario("UT-SV-16")
def test_metrics_keep_allowed_props_only(family):  # noqa: ANN001
    mom = family["mom"]
    mom.post("/v1/metrics", {"name": "person_added", "props": {"relation": "child", "name": "하늘이"}}, 204)
    mom.post("/v1/metrics", {"name": "scenario_answered", "props": {"code": "SC01", "answer": "0"}}, 204)
    r = mom.c.post("/v1/metrics", json={"name": "symptom", "props": {}}, headers=mom.h)
    assert r.status_code == 422
    from dana.schema import TABLES

    with _db() as s:
        rows = s.execute(sa.select(TABLES["metric_event"])).all()
    props = sorted((r.name, json.dumps(r.props, sort_keys=True)) for r in rows)
    assert props == [
        ("person_added", '{"relation": "child"}'),
        ("scenario_answered", '{"answer": "0", "code": "SC01"}'),
    ]
    assert all(r.at.minute == 0 for r in rows)


def test_view_guardian_edits_own_alerts_only(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    dad, dad_id = _dad(family)  # 보기만
    prefs = [p for p in rows_of(dad.pull_all(), "alert_pref") if p["person_id"] == kid]
    mine = next(p for p in prefs if p["receiver_id"] == dad_id and p["kind"] == "daily_summary")
    res = dad.push(up("alert_pref", {"id": mine["id"], "enabled": True}, base=mine["version"]))
    assert res[0]["status"] == "ok"
    moms = next(p for p in prefs if p["receiver_id"] == family["me"])
    res = dad.push(up("alert_pref", {"id": moms["id"], "enabled": False}, base=moms["version"]))
    assert res[0]["status"] == "forbidden"
    res = dad.push(up("alert_pref", {"id": mine["id"], "receiver_id": family["me"]}, base=mine["version"] + 1))
    assert res[0]["status"] == "forbidden"
    assert mom


def test_move_to_new_phone(client):  # noqa: ANN001
    old = Phone(client)
    me = old.post("/v1/me/person", {"display_name": "민지", "birth_year": 1995, "relation": "self"}, 201)["person_id"]
    inv = old.post("/v1/invites", {"person_id": me, "role": "patient_phone"}, 201)
    new = Phone(client)
    out = join(new, {"code": inv["code"]})
    assert out["person_id"] == me and out["me"] == me
    assert me in {p["id"] for p in rows_of(new.pull_all(), "person")}
