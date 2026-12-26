"""카카오톡 링크로 가족 초대(명세 v4.54): 수락 → 보낸 쪽 마지막 확인 → 연결. 다시 보내기 · 거절 · 옛 화면.

페르소나 4분기: 환자 혼자 · 환자 + 보호자 · 보호자만(가상 환자) · 아이 폰. 예시 사람: 하늘이(환자), 엄마(서연).
"""

from datetime import date

import pytest

from tests.test_identity_idn1 import call, idn, link, tok  # noqa: F401
from tests.test_invite_account import _age, _confirm, _guardian, _inbox, _live_people, _me, _set_knob, _sql, _state
from tests.test_pair_rule import _invite, _patient
from tests.test_people_sync import NEW_SCREEN, Phone, add_med_and_schedule, join, rows_of, share_ok


def _accept(p: Phone, inv: dict, status: int = 200, **kw) -> dict:  # noqa: ANN003
    return p.post("/v1/invites/accept", NEW_SCREEN | {"link_token": inv["link_token"]} | kw, status)


def _preview(p: Phone, inv: dict, status: int = 200) -> dict:
    return p.post("/v1/invites/preview", {"link_token": inv["link_token"]}, status)


def _patient_and_link(client) -> tuple[Phone, str, dict]:  # noqa: ANN001
    pat, me = _patient(client)
    add_med_and_schedule(pat, me)
    return pat, me, _invite(pat, me)


def test_nothing_opens_until_the_sender_confirms(client):  # noqa: ANN001
    pat, me, inv = _patient_and_link(client)
    mom = Phone(client)
    before = _sql("SELECT count(*) FROM person")[0][0]
    out = _accept(mom, inv)
    assert out == {"state": "waiting", "invite_id": inv["invite_id"]}
    # 확인 전: 사람 · 관계 줄도, 기록도 없다
    assert _sql("SELECT count(*) FROM person")[0][0] == before and _me(mom) is None
    assert call(mom, "GET", "/v1/sync/pull?since=0").status_code == 409
    assert any("초대를 수락했어요" in str(m["body"]) for m in rows_of(pat.pull_all(), "chat_message"))
    sent = _inbox(pat)["sent"][0]
    assert (sent["state"], sent["via"], sent["accepted_name"], sent["hint"]) == ("confirm", "link", "서연", None)
    _confirm(pat, inv["invite_id"])
    st = _state(mom, inv["invite_id"])
    assert (st["state"], st["my_name"], st["relation"]) == ("linked", "서연", "엄마")
    assert _live_people(mom) == {me} and len(rows_of(mom.pull_all(), "medication")) == 1
    # 이름은 사람 줄로 옮겨 갔으니 초대에서 비운다
    assert _sql("SELECT accepted_name FROM invite")[0][0] is None


def test_wrong_person_is_refused_and_leaves_nothing(client):  # noqa: ANN001
    """잘못 보낸 링크: 모르는 사람이 수락해도 '아니에요'면 연결되지 않고 이름도 남지 않는다"""
    pat, _, inv = _patient_and_link(client)
    stranger = Phone(client)
    _accept(stranger, inv, name="모르는 이름")
    assert _sql("SELECT accepted_name FROM invite")[0][0] not in (None, "모르는 이름")  # 암호문
    pat.post(f"/v1/invites/{inv['invite_id']}/cancel", {}, 204)
    assert _state(stranger, inv["invite_id"]) == {"state": "cancelled"}
    assert _me(stranger) is None
    assert _sql("SELECT accepted_name FROM invite")[0][0] is None
    _accept(stranger, inv, 404)


def test_stale_list_cannot_cancel_an_accepted_invite(client):  # noqa: ANN001
    """D-1226-20: 연결 관리의 낡은 목록에서 누른 '취소'는 그새 수락된 초대를 지우지 않는다. 취소는 자리와 함께 남는다"""
    pat, _, inv = _patient_and_link(client)
    mom, iid = Phone(client), inv["invite_id"]
    _accept(mom, inv)
    assert pat.post(f"/v1/invites/{iid}/cancel", {"unaccepted": True}, 404)["code"] == "FAM0003"
    assert _state(mom, iid) == {"state": "waiting"}
    pat.post(f"/v1/invites/{iid}/cancel", {}, 204)
    assert _state(mom, iid) == {"state": "cancelled"}
    assert _sql("SELECT ref FROM event_trace WHERE step = 'invite_cancel'") == [("ack",)]


def test_twice_tapped_and_reopened_link(client):  # noqa: ANN001
    """두 번 눌러도 · 링크를 다시 열어도 기다리는 화면. 같은 링크를 연 다른 폰은 못 쓴다"""
    pat, _, inv = _patient_and_link(client)
    mom, other = Phone(client), Phone(client)
    assert _accept(mom, inv) == _accept(mom, inv)
    assert _preview(mom, inv)["state"] == "waiting"
    assert _accept(other, inv, 404)["code"] == "FAM0003"
    assert _preview(other, inv, 404)["code"] == "FAM0003"
    _confirm(pat, inv["invite_id"])
    _confirm(pat, inv["invite_id"], status=404)
    assert len([c for c in rows_of(pat.pull_all(), "care_link") if c["guardian_name"] == "엄마"]) == 1


def test_sending_again_kills_the_old_link(client):  # noqa: ANN001
    pat, _, inv = _patient_and_link(client)
    new = pat.post(f"/v1/invites/{inv['invite_id']}/link", {})
    assert new["invite_id"] == inv["invite_id"] and new["link_token"] != inv["link_token"]
    mom = Phone(client)
    _accept(mom, inv, 404)
    mom.post("/v1/invites/accept", NEW_SCREEN | {"code": inv["code"]}, 404)
    assert len(_inbox(pat)["sent"]) == 1
    _accept(mom, new)
    pat.post(f"/v1/invites/{inv['invite_id']}/link", {}, 404)  # 수락한 뒤에는 확인이나 취소만
    Phone(client).post("/v1/me/person", {"display_name": "남"}, 201)
    _confirm(pat, inv["invite_id"])


def test_only_the_family_can_send_again_or_confirm(client):  # noqa: ANN001
    _, _, inv = _patient_and_link(client)
    other, _ = _patient(client)
    other.post(f"/v1/invites/{inv['invite_id']}/link", {}, 404)
    other.post(f"/v1/invites/{inv['invite_id']}/cancel", {}, 404)
    _accept(Phone(client), inv)
    _confirm(other, inv["invite_id"], status=404)


def test_unknown_sender_closes_the_link(client):  # noqa: ANN001
    pat, _, inv = _patient_and_link(client)
    Phone(client).post("/v1/invites/decline", {"link_token": inv["link_token"]}, 204)
    assert _inbox(pat)["sent"] == []
    _accept(Phone(client), inv, 404)


def test_expired_link(client):  # noqa: ANN001
    pat, _, inv = _patient_and_link(client)
    mom = Phone(client)
    _accept(mom, inv)
    _age(inv["invite_id"], 8)
    assert _state(mom, inv["invite_id"]) == {"state": "expired"}
    assert _confirm(pat, inv["invite_id"], status=410)["code"] == "FAM0004"
    assert _inbox(pat)["sent"] == []


def test_old_screen_does_not_link(client):  # noqa: ANN001
    """확인 단계를 모르는 옛 화면(첫 실행의 APK 안 화면 등): 연결하지 않고 초대도 그대로 남긴다"""
    _, _, inv = _patient_and_link(client)
    mom = Phone(client)
    r = mom.post("/v1/invites/accept", {"link_token": inv["link_token"]}, 409)
    assert r["code"] == "FAM0016" and _me(mom) is None
    assert _accept(mom, inv)["state"] == "waiting"


def test_name_is_needed_only_on_a_new_phone(idn):  # noqa: ANN001, F811
    pat, me, inv = _patient_and_link(idn)
    _accept(Phone(idn), inv, 422, name=" ")
    mom, gid, _ = _guardian(idn, "mom", virtual=False)
    assert _accept(mom, inv, name=None)["state"] == "waiting"
    assert _inbox(pat)["sent"][0]["accepted_name"] == "서연"
    _confirm(pat, inv["invite_id"])
    assert _me(mom) == gid and _live_people(mom) == {me}


def test_google_sign_up_on_the_way(idn):  # noqa: ANN001, F811
    """수락하며 Google로 가입: 확인하면 계정이 그 사람 것이 되고, 보낸 쪽 ACK에 가린 주소가 보인다"""
    pat, _, inv = _patient_and_link(idn)
    mom = Phone(idn)
    _accept(mom, inv, id_token=tok("mom", "seoyeon@example.com"))
    assert _inbox(pat)["sent"][0]["hint"] == "se***@example.com"
    assert not call(mom, "GET", "/v1/identity").json()["linked"]
    _confirm(pat, inv["invite_id"])
    assert call(mom, "GET", "/v1/identity").json()["linked"]


def test_switch_asks_for_an_account(idn):  # noqa: ANN001, F811
    pat, _, inv = _patient_and_link(idn)
    _set_knob("family_requires_account", 1)
    mom = Phone(idn)
    assert _accept(mom, inv, 409)["code"] == "FAM0012"
    _accept(mom, inv, id_token=tok("mom", "seoyeon@example.com"))
    _confirm(pat, inv["invite_id"])


def test_google_account_with_its_own_record_is_not_taken_over(idn):  # noqa: ANN001, F811
    _, _, inv = _patient_and_link(idn)
    _guardian(idn, "mom", virtual=False)
    assert _accept(Phone(idn), inv, 409, id_token=tok("mom", "seoyeon@example.com"))["code"] == "IDN0002"


def test_alert_choice_travels_with_the_link(client):  # noqa: ANN001
    pat, me = _patient(client)
    share_ok(pat, me)
    body = {"person_id": me, "role": "guardian_phone", "relation": "엄마", "alert_mode": "every"}
    inv = pat.post("/v1/invites", body, 201)
    mom = Phone(client)
    assert _preview(mom, inv)["alert_mode"] == "every"
    gid = join(mom, {"link_token": inv["link_token"]})["me"]
    prefs = [p for p in rows_of(mom.pull_all(), "alert_pref") if p["receiver_id"] == gid and p["kind"] == "on_time"]
    assert [p["enabled"] for p in prefs] == [True]


# ── 페르소나 ──────────────────────────────────────────────────────────────────


def test_guardian_only_calls_the_grown_up_patient(idn):  # noqa: ANN001, F811
    """보호자만 가입 → 등록해 둔 어른 환자 폰도 확인을 거쳐 같은 사람이 된다"""
    mom, _, kid = _guardian(idn, "mom")
    add_med_and_schedule(mom, kid)
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201)
    phone = Phone(idn)
    pv = _preview(phone, inv)
    assert (pv["from"], pv["person_name"], pv["at_once"]) == ("엄마(서연)", "하늘이", False)
    _accept(phone, inv, name="하늘")
    assert _me(phone) is None
    assert _inbox(mom)["sent"][0]["accepted_name"] == "하늘"
    _confirm(mom, inv["invite_id"])
    assert _me(phone) == kid and len(rows_of(phone.pull_all(), "medication")) == 1


def test_patient_with_own_record_chooses(idn):  # noqa: ANN001, F811
    """혼자 쓰던 환자가 보호자의 링크를 받으면 두 기록 중 고른다(Google 주소 초대와 같은 규칙)"""
    mom, _, virtual = _guardian(idn, "mom")
    add_med_and_schedule(mom, virtual)
    pat, me = _patient(idn)
    add_med_and_schedule(pat, me)
    inv = mom.post("/v1/invites", {"person_id": virtual, "role": "patient_phone"}, 201)
    assert _accept(pat, inv, name=None)["state"] == "choose"
    assert _accept(pat, inv, name=None, pick="theirs")["state"] == "waiting"
    assert _me(pat) == me  # 확인 전에는 쓰던 기록 그대로
    _confirm(mom, inv["invite_id"])
    assert _me(pat) == virtual


@pytest.mark.parametrize("key", ["link_token", "code"])
def test_child_phone_joins_at_once(idn, key):  # noqa: ANN001, F811
    """아이 폰은 예전 그대로: 옛 화면에서도, 가입 스위치가 켜져도 바로 이어진다"""
    _, _, other = _patient_and_link(idn)
    _set_knob("family_requires_account", 1)
    mom, _, kid = _guardian(idn, "mom", kind="child")
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201)
    phone = Phone(idn)
    assert phone.post("/v1/invites/preview", {key: inv[key]})["at_once"]
    out = phone.post("/v1/invites/accept", {key: inv[key]})
    assert (out["person_id"], out["me"], out["guardian_name"]) == (kid, kid, "엄마")
    # 아이 폰은 다른 초대를 받지 않는다
    assert _accept(phone, other, 403)["code"] == "IDN0007"


def test_patient_alone_is_not_touched(client):  # noqa: ANN001
    """환자 혼자: 초대를 만들고 취소해도 내 기록 · 관계는 그대로"""
    pat, _, inv = _patient_and_link(client)
    before = {(r["table"], str(r["row"].get("id"))) for r in pat.pull_all()}
    pat.post(f"/v1/invites/{inv['invite_id']}/cancel", {}, 204)
    assert {(r["table"], str(r["row"].get("id"))) for r in pat.pull_all()} == before


def test_teenager_phone_waits_for_the_guardian(idn):  # noqa: ANN001, F811
    """'아이'로 등록했어도 14세부터는 어른과 같이 보낸 쪽이 확인한다"""
    mom = Phone(idn)
    mom.post("/v1/me/person", {"display_name": "서연"}, 201)
    body = {"display_name": "하늘이", "birth_year": date.today().year - 14, "phone_kind": "child"}
    kid = mom.post("/v1/people", body, 201)["person_id"]
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201)
    phone = Phone(idn)
    assert not _preview(phone, inv)["at_once"]
    _accept(phone, inv)
    _confirm(mom, inv["invite_id"])
    assert _me(phone) == kid
