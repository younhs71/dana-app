"""모임 들어가기(COM-2 나): 단계 · 모두의 방 · 또래 모임 · 알림 받기 · 한 줄 소개(시나리오 커뮤니티 v4.1).

페르소나: 환자 혼자 · 보호자 · 14~19살 환자 · 14살 미만.
"""

from datetime import UTC, datetime, timedelta

import pytest
import sqlalchemy as sa

from tests.test_admin_a0 import admin  # noqa: F401
from tests.test_community import CM, _adm, _adult, _born, _code, _db, _enter, _groups, _ok, _profile, _run
from tests.test_identity_idn1 import call, idn  # noqa: F401
from tests.test_people_sync import consent_all
from tests.test_settings_s0 import _put

ALL = "c0a10001-0000-4000-8000-000000000002"
TEEN = "c0a10002-0000-4000-8000-000000000002"


def _list(p) -> dict:  # noqa: ANN001
    r = call(p, "GET", f"{CM}/groups")
    assert r.status_code == 200, r.text
    return r.json()


def _kinds(p) -> list[str]:  # noqa: ANN001
    return [g["kind"] for g in _list(p)["groups"]]


def _age(me: str, years: int) -> None:
    _born(me, datetime.now(UTC).astimezone().year - years)


def _peer() -> str:
    """[큰 묶음 1]에 또래 모임을 하나 더 연 상태"""
    from dana.models import CmBoard, CmGroup, CmRoom

    def make(s) -> str:  # noqa: ANN001
        bid = s.scalar(sa.select(CmBoard.id).where(CmBoard.name == "[큰 묶음 1]"))
        g = CmGroup(board_id=bid, kind="peer", age_band="teen", name="[큰 묶음 1] 또래 모임", status="open")
        s.add(g)
        s.flush()
        s.add(CmRoom(group_id=g.id))
        return g.id

    return _run(make)


# ── 단계 ────────────────────────────────────────────────────────


def test_stage_values_follow_stage_then_override(idn):  # noqa: ANN001, F811
    from dana.community import stage

    def at(key: str) -> int:
        with _db() as s:
            return stage.value(s, key)

    keys = ("cm_profile_need", "cm_room_active_max", "cm_repeat_max", "cm_join_days", "cm_peer_linked")
    assert [at(k) for k in keys] == [1, 0, 0, 0, 0]
    _put(idn, "cm_stage", "2")
    assert [at(k) for k in keys] == [2, 30, 3, 0, 0]
    _put(idn, "cm_stage", "3")
    assert [at(k) for k in keys] == [3, 30, 3, 3, 1]
    _put(idn, "cm_room_active_max", "0")  # 따로 고친 값이 먼저
    assert at("cm_room_active_max") == 0


@pytest.mark.scenario("UT-CMA8-01")
def test_admin_stage_up_needs_legal_and_clears_overrides(admin):  # noqa: ANN001, F811
    c, _ = admin
    _put(c, "cm_join_days", "5")
    up = {"value": 2, "reason": "열린 시범", "confirm": True}
    _code(_adm(c, "PUT", "/settings/cm_stage", up), 409, "ADM0091")
    got = _ok(_adm(c, "PUT", "/settings/cm_stage", up | {"legal": True}))
    by = {x["key"]: x for x in got["settings"]}
    assert (by["cm_stage"]["value"], by["cm_join_days"]["value"]) == (1, 5)  # 이레 뒤로 예약
    _week_later()
    by = {x["key"]: x for x in _ok(_adm(c, "GET", "/guard"))["settings"]}
    assert (by["cm_stage"]["value"], by["cm_join_days"]["value"], by["cm_join_days"]["fixed"]) == (2, 0, False)
    assert by["cm_join_days"]["staged"] and not by["cm_show_days"]["staged"]
    assert got["stages"]["cm_room_active_max"] == [0, 30, 30]
    _ok(_adm(c, "PUT", "/settings/cm_stage", {"value": 1, "reason": "되돌림", "confirm": True}))  # 내릴 때는 확인만


def _week_later() -> None:
    """예약한 단계 바꾸기의 날이 되어 정기 작업이 돈다"""
    from dana.community import stage
    from dana.models import CmStageChange

    past = datetime.now(UTC) - timedelta(minutes=1)
    _run(lambda s: (s.execute(sa.update(CmStageChange).values(apply_at=past)), stage.tick(s)))


@pytest.mark.scenario("IT-COM-26")
def test_no_limit_in_stage_one(idn):  # noqa: ANN001, F811
    """한도 0 = 제한 없음: 1단계에는 아무도 기다리지 않는다"""
    gid = _groups()["patient"]
    _put(idn, "cm_open", "1")
    for n in range(3):
        p, _ = _adult(idn, f"n{n}")
        assert _profile(p, f"하늘{n}").status_code == 200
        assert _enter(p, gid).json()["waiting"] is False


# ── 모두의 방 ───────────────────────────────────────────────────


@pytest.mark.scenario("UT-CMG1-01")
def test_everyone_room_without_a_condition(idn):  # noqa: ANN001, F811
    _put(idn, "cm_open", "1")
    p, _ = _adult(idn, "a")
    assert _kinds(p) == []
    _code(call(p, "GET", f"{CM}/groups/{ALL}/entry"), 404, "CMU0001")
    _put(idn, "cm_all_open", "1")
    got = _list(p)["groups"]
    assert [(g["name"], g["kind"], g["conditions"], g["members"]) for g in got] == [("다나 모두의 방", "all", [], 0)]
    e = call(p, "GET", f"{CM}/groups/{ALL}/entry").json()
    assert [c["key"] for c in e["checks"]] == ["account", "adult"] and e["ready"] is True
    assert (e["group"]["kind"], e["keep_days"], e["kick_votes"]) == ("all", 90, 5)
    assert _profile(p, "하늘이").status_code == 200
    assert _enter(p, ALL).json()["waiting"] is False
    g = _list(p)["groups"][0]
    assert (g["members"], g["now"], g["mine"]["seated"]) == (1, 1, True)


def test_guardian_enters_everyone_and_family_only(family):  # noqa: ANN001, F811
    mom = family["mom"]
    _groups()
    _put(mom.c, "cm_open", "1")
    _put(mom.c, "cm_all_open", "1")
    consent_all(mom, family["kid"], child=True)
    assert _kinds(mom) == ["all", "family"]


# ── 또래 ────────────────────────────────────────────────────────


@pytest.mark.scenario("IT-COM-25", "UT-C7c-06")
def test_teen_and_adult_never_mix(idn):  # noqa: ANN001, F811
    adult_groups = _groups()
    peer = _peer()
    for key in ("cm_open", "cm_all_open"):
        _put(idn, key, "1")
    (kid, me), (grown, _) = _adult(idn, "a"), _adult(idn, "b")
    _age(me, 14)
    assert _kinds(kid) == []  # 또래 스위치는 따로
    _code(call(kid, "GET", f"{CM}/groups/{peer}/entry"), 404, "CMU0001")
    _put(idn, "cm_peer", "1")
    assert _list(kid)["band"] == "teen"
    assert [(g["id"], g["kind"]) for g in _list(kid)["groups"]] == [(TEEN, "all"), (peer, "peer")]
    assert {g["id"] for g in _list(grown)["groups"]} == {ALL, *adult_groups.values()}
    for p, others in ((kid, (ALL, *adult_groups.values())), (grown, (TEEN, peer))):
        for gid in others:
            _code(call(p, "GET", f"{CM}/groups/{gid}/entry"), 404, "CMU0001")
            _code(_enter(p, gid), 404, "CMU0001")
            _code(call(p, "POST", f"{CM}/groups/{gid}/want"), 404, "CMU0001")
    # 14 · 19살은 또래, 13살은 아무것도, 20살은 어른
    for age, want in ((19, "teen"), (13, None), (20, "adult")):
        _age(me, age)
        assert _list(kid)["band"] == want
        assert bool(_list(kid)["groups"]) is (want is not None)


@pytest.mark.scenario("UT-CMT1-01")
def test_teen_entry_and_guardian_link_from_stage_three(idn):  # noqa: ANN001, F811
    for key in ("cm_open", "cm_all_open", "cm_peer"):
        _put(idn, key, "1")
    (kid, me), (late, me2) = _adult(idn, "a"), _adult(idn, "b")
    _age(me, 16)
    _age(me2, 16)
    e = call(kid, "GET", f"{CM}/groups/{TEEN}/entry").json()
    assert [(c["key"], c["ok"]) for c in e["checks"]] == [("account", True), ("teen", True)]
    assert _profile(kid, "하늘이", intro="").status_code == 200
    assert _enter(kid, TEEN).status_code == 200
    _put(idn, "cm_peer_linked", "1")
    assert _enter(kid, TEEN).status_code == 200  # 이미 들어온 사람은 그대로
    e = call(late, "GET", f"{CM}/groups/{TEEN}/entry").json()
    assert e["checks"][2] == {"key": "linked", "ok": False} and e["ready"] is False
    _code(_enter(late, TEEN), 403, "CMU0023")


# ── 알림 받기 ───────────────────────────────────────────────────


def test_want_a_group_not_open_yet(idn):  # noqa: ANN001, F811
    from dana.models import CmGroup, CmRequest

    gid = _groups()["patient"]
    _run(lambda s: s.execute(sa.update(CmGroup).where(CmGroup.id == gid).values(status="ready")))
    _put(idn, "cm_open", "1")
    (a, _), (b, _) = _adult(idn, "a"), _adult(idn, "b")
    url = f"{CM}/groups/{gid}/want"
    assert call(a, "POST", url).json() == {"count": 1, "mine": True}
    assert call(a, "POST", url).json() == {"count": 1, "mine": True}  # 두 번 눌러도 하나
    assert call(b, "POST", url).json() == {"count": 2, "mine": True}
    g = next(x for x in _list(a)["groups"] if x["id"] == gid)
    assert (g["status"], g["want"]) == ("ready", {"count": 2, "mine": True})
    assert call(a, "GET", f"{CM}/requests").json()["requests"] == []  # 한 병만의 모임 요청과 섞이지 않는다
    _code(_enter(a, gid), 404, "CMU0001")
    assert call(b, "DELETE", url).json() == {"count": 1, "mine": False}
    assert _run(lambda s: s.scalar(sa.select(sa.func.count()).select_from(CmRequest))) == 2


def test_admin_board_makes_ready_groups_and_opening_closes_wants(idn, admin):  # noqa: ANN001, F811
    from dana import config
    from dana.models import CmRequest

    c, _ = admin
    config.settings.cache_clear()
    cid = _ok(_adm(c, "POST", "/conditions", {"name": "[병 1]"}))["conditions"][0]["id"]
    body = {"name": "[큰 묶음 1]", "order": 2, "conditions": [{"condition_id": cid}]}
    b = _ok(_adm(c, "POST", "/boards", body))["boards"]
    assert [(x["name"], x["order"]) for x in b] == [("[큰 묶음 1]", 2)]  # 모두의 방 · 또래 방은 이 목록에 없다
    assert [(g["kind"], g["status"], g["want"]) for g in b[0]["groups"]] == [
        ("patient", "ready", 0),
        ("family", "ready", 0),
    ]
    _put(c, "cm_open", "1")
    p, _ = _adult(c, "a")
    gid = b[0]["groups"][0]["id"]
    assert call(p, "POST", f"{CM}/groups/{gid}/want").json()["count"] == 1
    got = _ok(_adm(c, "POST", f"/boards/{b[0]['id']}/open", {"reason": "열 명", "kinds": ["patient"]}))["boards"][0]
    assert [(g["kind"], g["status"]) for g in got["groups"]] == [("patient", "open"), ("family", "ready")]
    assert _run(lambda s: s.scalar(sa.select(CmRequest.status))) == "opened"
    got = _ok(_adm(c, "POST", f"/boards/{b[0]['id']}/open", {"reason": "또래", "kinds": ["peer"]}))["boards"][0]
    assert ("[큰 묶음 1] 또래 모임", "open") in [(g["name"], g["status"]) for g in got["groups"]]


# ── 소개 ────────────────────────────────────────────────────────


@pytest.mark.scenario("UT-CM3-04")
def test_intro_needed_only_from_stage_three(idn):  # noqa: ANN001, F811
    gid = _groups()["patient"]
    _put(idn, "cm_open", "1")
    p, _ = _adult(idn, "a")
    r = _profile(p, "하늘이", intro="")
    assert r.status_code == 200 and r.json()["profile"]["intro"] == ""
    assert call(p, "GET", f"{CM}/profile").json()["need"] == 1
    assert _enter(p, gid).status_code == 200
    _put(idn, "cm_profile_need", "3")
    assert _enter(p, gid).status_code == 200  # 단계가 올라도 들어온 사람은 막지 않는다
    assert _profile(p, "하늘이", intro=" ").status_code == 422  # 다음에 고칠 때 채운다
    assert _profile(p, "하늘이", intro="반가워요").status_code == 200
