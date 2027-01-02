"""묶음 IDN-4: Google 주소로 가족 초대 → 수락(OGA) → 보낸 쪽 마지막 확인(ACK) → 연결, 두 기록 고르기(XM · XMC).

진짜 Google 대신 가짜 검증기('fake:<sub>:<email>'). 예시 사람: 하늘이(환자), 엄마(보호자). 실제 주소는 쓰지 않는다.
페르소나 4분기: 환자 혼자 · 환자 + 보호자 · 보호자만(가상 환자) · 아이 폰.
"""

import logging
from datetime import date, timedelta

import pytest

from tests.test_admin_a0 import get, token
from tests.test_identity_idn1 import call, idn, link, tok  # noqa: F401
from tests.test_pair_rule import _patient
from tests.test_people_sync import Phone, add_med_and_schedule, consent_all, join, rows_of, share_ok

MOM = "seoyeon@example.com"


def _invite(p: Phone, pid: str, email: str = MOM, role: str = "guardian_phone", status: int = 201, **kw) -> dict:
    if role == "guardian_phone":
        share_ok(p, pid)
        kw.setdefault("relation", "엄마")
    return p.post("/v1/invites", {"person_id": pid, "role": role, "target_email": email, **kw}, status)


def _inbox(p: Phone, sub: str | None = None, email: str = "") -> dict:
    return p.post("/v1/invites/inbox", {"id_token": tok(sub, email)} if sub else {})


def _accept(p: Phone, iid: str, sub: str | None = None, email: str = "", status: int = 200, **kw) -> dict:
    return p.post(f"/v1/invites/{iid}/accept", {**({"id_token": tok(sub, email)} if sub else {}), **kw}, status)


def _confirm(p: Phone, iid: str, status: int = 200, **kw) -> dict:
    return p.post(f"/v1/invites/{iid}/confirm", kw, status)


def _state(p: Phone, iid: str) -> dict:
    return call(p, "GET", f"/v1/invites/{iid}/state").json()


def _me(p: Phone) -> str | None:
    return call(p, "GET", "/v1/me").json()["person_id"]


def _guardian(c, sub: str, *, virtual: bool = True, kind: str = "none") -> tuple[Phone, str, str | None]:  # noqa: ANN001
    """Google로 가입한 보호자 폰. virtual이면 폰 없는 환자를 먼저 등록해 둠(보호자만 가입)"""
    p = Phone(c)
    me = p.post("/v1/me/person", {"display_name": "서연"}, 201)["person_id"]
    kid = None
    if virtual:
        born = date.today().year - 10 if kind == "child" else 1990
        body = {"display_name": "하늘이", "birth_year": born, "guardian_name": "엄마", "phone_kind": kind}
        kid = p.post("/v1/people", body, 201)["person_id"]
        share_ok(p, kid)
        consent_all(p, kid)
    link(p, sub)
    return p, me, kid


def _set_knob(key: str, value: int) -> None:
    from dana.db import session_factory
    from dana.models import AdminSetting

    with session_factory()() as db:
        db.merge(AdminSetting(key=key, value=str(value)))
        db.commit()


def _sql(q: str, **kw) -> list:  # noqa: ANN003
    """표를 그대로 본다(PostgreSQL에서는 줄 보안을 넘어서)"""
    import sqlalchemy as sa

    from dana.access import bypass
    from dana.db import session_factory

    with session_factory()() as db, bypass(db):
        return [tuple(r) for r in db.execute(sa.text(q), kw).all()]


def _age(iid: str, days: int) -> None:
    import sqlalchemy as sa

    from dana import rows
    from dana.access import bypass
    from dana.db import session_factory
    from dana.schema import TABLES

    inv = TABLES["invite"]
    with session_factory()() as db, bypass(db):
        db.execute(inv.update().where(inv.c.id == iid).values(link_expires_at=rows.now() - timedelta(days=days)))
        assert db.execute(sa.select(inv.c.id).where(inv.c.id == iid)).first()
        db.commit()


# ── 환자 → 보호자 (F2 → OGA → ACK) ───────────────────────────────────────────


@pytest.mark.scenario("UT-SV-INV-G01", "UT-ACK-G01", "UT-OGA-G01")
def test_nothing_opens_before_the_inviter_confirms(idn):  # noqa: ANN001, F811
    pat, me = _patient(idn)
    link(pat, "haneul")
    add_med_and_schedule(pat, me)
    iid = _invite(pat, me, alert_mode="every")["invite_id"]
    mom = Phone(idn)
    pre = mom.post("/v1/identity/restore/preview", {"id_token": tok("mom", MOM)})
    assert pre["found"] == "invite"
    box = _inbox(mom, "mom", MOM)
    assert [(i["invite_id"], i["from"], i["relation"], i["alert_mode"]) for i in box["incoming"]] == [
        (iid, "하늘이", "엄마", "every")
    ]
    assert _accept(mom, iid, "mom", MOM) == {"state": "waiting"}
    # 확인 전: 사람도 권한도 없다 — 약 · 기록 · 방 요청은 모두 거절, 내용 없음
    assert _me(mom) is None and _state(mom, iid) == {"state": "waiting"}
    for r in (
        call(mom, "GET", "/v1/sync/pull?since=0"),
        call(mom, "GET", f"/v1/sync/pull?since=0&person_id={me}"),
        call(mom, "GET", f"/v1/people/{me}/phones"),
    ):
        assert r.status_code in (403, 409) and "하늘이" not in r.text
    assert _inbox(mom)["waiting"][0]["invite_id"] == iid  # 앱을 다시 열어도 기다리는 화면으로

    ack = _inbox(pat)["sent"][0]
    assert (ack["state"], ack["hint"], ack["accepted_name"]) == ("confirm", "se***@example.com", "")
    out = _confirm(pat, iid)
    assert out["person_id"] == me and out["me"] == me
    got = _state(mom, iid)
    assert (got["state"], got["person_id"], got["relation"], got["changed"]) == ("linked", me, "엄마", False)
    assert got["me"] == _me(mom)
    # 같은 방 · 같은 약, 알림은 고른 값(매번), 대화방에 한 줄
    seen = mom.pull_all()
    assert [m["person_id"] for m in rows_of(seen, "medication")] == [me]
    prefs = {p["kind"]: p["enabled"] for p in rows_of(seen, "alert_pref")}
    assert prefs["on_time"] and prefs["no_record"] and prefs["risk_card"]
    lines = [m["body"] for m in rows_of(pat.pull_all(), "chat_message") if m["kind"] == "recorded_line"]
    assert lines == ["엄마가 함께해요"]
    # 보호자도 그 계정으로 가입된 것(새 폰에서 다시 찾는다)
    assert call(mom, "GET", "/v1/identity").json()["email_hint"] == "se***@example.com"
    # 한 번뿐
    assert _confirm(pat, iid, 404)["code"] == "FAM0003"


@pytest.mark.scenario("UT-ACK-G02")
def test_reject_at_the_last_check_leaves_nothing(idn):  # noqa: ANN001, F811
    pat, me = _patient(idn)
    iid = _invite(pat, me)["invite_id"]
    other = Phone(idn)
    _accept(other, iid, "x", MOM)
    pat.post(f"/v1/invites/{iid}/cancel", {}, 204)
    assert _state(other, iid) == {"state": "cancelled"}
    assert _me(other) is None and _inbox(other)["waiting"] == [] and _inbox(pat)["sent"] == []
    assert _sql("SELECT count(*) FROM account")[0][0] == 0
    assert _confirm(pat, iid, 404)["code"] == "FAM0003"


@pytest.mark.scenario("UT-OGA-G02", "UT-OGA-G03")
def test_decline_one_of_two(idn):  # noqa: ANN001, F811
    pat, me = _patient(idn)
    pat2, me2 = _patient(idn)
    a, b = _invite(pat, me)["invite_id"], _invite(pat2, me2)["invite_id"]
    mom = Phone(idn)
    assert {i["invite_id"] for i in _inbox(mom, "mom", MOM)["incoming"]} == {a, b}
    mom.post(f"/v1/invites/{a}/decline", {"id_token": tok("mom", MOM)}, 204)
    assert [i["invite_id"] for i in _inbox(mom, "mom", MOM)["incoming"]] == [b]
    assert _inbox(pat)["sent"] == []
    assert _accept(mom, a, "mom", MOM, 404)["code"] == "FAM0003"


@pytest.mark.scenario("UT-SV-INV-G02")
def test_cancelled_expired_used_and_other_account_are_refused(idn):  # noqa: ANN001, F811
    pat, me = _patient(idn)
    mom = Phone(idn)
    iid = _invite(pat, me)["invite_id"]
    assert _accept(mom, iid, "eve", "eve@example.com", 404)["code"] == "FAM0003"  # 다른 계정
    assert _accept(mom, iid, status=404)["code"] == "FAM0003"  # 확인 없이
    pat.post(f"/v1/invites/{iid}/cancel", {}, 204)
    assert _accept(mom, iid, "mom", MOM, 404)["code"] == "FAM0003"
    iid = _invite(pat, me)["invite_id"]
    _age(iid, 1)
    assert _accept(mom, iid, "mom", MOM, 410)["code"] == "FAM0004"
    # 수락했어도 7일 안에 마지막 확인이 없으면 만료
    iid = _invite(pat, me)["invite_id"]
    _accept(mom, iid, "mom", MOM)
    _age(iid, 1)
    assert _state(mom, iid) == {"state": "expired"}
    assert _confirm(pat, iid, 410)["code"] == "FAM0004"
    # 쓴 초대. 기존 연결은 그대로
    iid = _invite(pat, me)["invite_id"]
    _accept(mom, iid, "mom", MOM)
    _confirm(pat, iid)
    late = Phone(idn)
    assert _accept(late, iid, "mom", MOM, 404)["code"] == "FAM0003"
    assert call(mom, "GET", f"/v1/people/{me}/phones").status_code == 200


@pytest.mark.scenario("UT-SV-INV-G03")
def test_address_is_never_stored_and_spellings_match(idn, caplog):  # noqa: ANN001, F811
    caplog.set_level(logging.DEBUG)
    pat, me = _patient(idn)
    typed = " Seo.Yeon.Kim+dana@Gmail.com "
    iid = _invite(pat, me, typed)["invite_id"]
    mom = Phone(idn)
    assert _inbox(mom, "mom", "seoyeonkim@gmail.com")["incoming"][0]["invite_id"] == iid
    _accept(mom, iid, "mom", "SeoyeonKim@googlemail.com")
    _confirm(pat, iid)
    from dana.schema import TABLES

    dump = ""
    for t in {*TABLES, "account_identity", "event_trace"}:
        dump += str(_sql(f"SELECT * FROM {t}"))  # noqa: S608
    assert iid in dump or iid.replace("-", "") in dump
    for text in (dump.lower(), caplog.text.lower()):
        assert "seoyeonkim" not in text and "seo.yeon" not in text and "gmail.com" not in text
    # gmail이 아닌 주소의 점은 다른 주소
    from dana.identity import norm_email

    assert norm_email("A.b@Example.com") == "a.b@example.com" != norm_email("ab@example.com")


@pytest.mark.scenario("UT-F2-G03")
def test_sender_cannot_tell_who_has_an_account(idn):  # noqa: ANN001, F811
    pat, me = _patient(idn)
    _guardian(idn, "mom", virtual=False)
    a = _invite(pat, me, "mom@example.com")
    b = _invite(pat, me, "nobody@example.com")
    assert a.keys() == b.keys() == {"invite_id", "expires_at"}
    x, y = _inbox(pat)["sent"]
    drop = ("invite_id", "expires_at", "hint")
    assert {k: v for k, v in x.items() if k not in drop} == {k: v for k, v in y.items() if k not in drop}


@pytest.mark.scenario("UT-F2-G04")
def test_daily_limit_follows_the_setting(idn):  # noqa: ANN001, F811
    pat, me = _patient(idn)
    for i in range(5):
        _invite(pat, me, f"a{i}@example.com")
    r = _invite(pat, me, "a6@example.com", status=429)
    assert (r["code"], r["limit"]) == ("FAM0013", 5)
    _set_knob("account_invite_daily", 6)
    _invite(pat, me, "a6@example.com")
    _invite(pat, me, "a7@example.com", status=429)


def test_bad_address_own_address_and_consent(idn):  # noqa: ANN001, F811
    pat, me = _patient(idn)
    link(pat, "haneul")
    assert _invite(pat, me, "not-an-address", status=422)["code"] == "FAM0015"
    assert _invite(pat, me, "HANEUL@example.com", status=422)["code"] == "FAM0014"
    fresh, mine = _patient(idn)
    body = {"person_id": mine, "role": "guardian_phone", "target_email": MOM}
    assert fresh.post("/v1/invites", body, 409)["code"] == "FAM0010"  # ④ 없이
    # 같은 주소로 다시 보내면 열린 초대는 하나만
    _invite(pat, me)
    _invite(pat, me)
    assert len(_inbox(pat)["sent"]) == 1


@pytest.mark.scenario("IT-AC-014E", "IT-AC-030E")
def test_switch_only_asks_when_making_a_new_invite(idn):  # noqa: ANN001, F811
    """스위치 0: 가입 없이 옛 초대 그대로. 1: 새 초대를 만들 때만 가입을 묻고 이어진 가족은 그대로"""
    pat, me = _patient(idn)
    share_ok(pat, me)
    inv = pat.post("/v1/invites", {"person_id": me, "role": "guardian_phone", "relation": "엄마"}, 201)
    mom = Phone(idn)
    join(mom, {"link_token": inv["link_token"]})
    _set_knob("family_requires_account", 1)
    assert call(mom, "GET", f"/v1/people/{me}/phones").status_code == 200
    share_ok(pat, me)
    assert pat.post("/v1/invites", {"person_id": me, "role": "guardian_phone"}, 409)["code"] == "FAM0012"
    assert _invite(pat, me, "dad@example.com", status=409)["code"] == "FAM0012"
    link(pat, "haneul")
    _invite(pat, me, "dad@example.com")
    pat.post("/v1/invites", {"person_id": me, "role": "guardian_phone"}, 201)  # Google 없는 가족은 링크 · 코드


@pytest.mark.scenario("IT-AC-005N")
def test_child_phone_needs_no_account_even_with_the_switch(idn):  # noqa: ANN001, F811
    _set_knob("family_requires_account", 1)
    mom = Phone(idn)
    mom.post("/v1/me/person", {"display_name": "서연"}, 201)
    kid = mom.post("/v1/people", {"display_name": "하늘이", "birth_year": 2018, "phone_kind": "child"}, 201)[
        "person_id"
    ]
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201)
    phone = Phone(idn)
    assert join(phone, {"code": inv["code"]})["person_id"] == kid
    assert _inbox(phone) == {"incoming": [], "waiting": [], "sent": [], "need_token": False}
    body = {"person_id": kid, "role": "guardian_phone", "target_email": MOM}
    phone.post("/v1/invites", body, 403)


# ── 이미 다나를 쓰는 사람 ─────────────────────────────────────────────────────


def test_existing_guardian_gets_news_and_joins_with_her_name(idn):  # noqa: ANN001, F811
    pat, me = _patient(idn)
    mom, gid, _ = _guardian(idn, "mom", virtual=False)
    iid = _invite(pat, me, "mom@example.com")["invite_id"]
    assert any("하늘이 님이 가족으로 초대했어요" in str(m["body"]) for m in rows_of(mom.pull_all(), "chat_message"))
    assert _inbox(mom)["incoming"][0]["invite_id"] == iid  # 다시 로그인하지 않아도
    assert _accept(mom, iid) == {"state": "waiting"}
    assert _inbox(pat)["sent"][0]["accepted_name"] == "서연"
    _confirm(pat, iid)
    assert _me(mom) == gid
    assert _live_people(mom) == {me}


def test_old_member_without_match_value_is_asked_once(idn):  # noqa: ANN001, F811
    """0057 때 가입한 줄은 맞춤 값이 비어 있다 → need_token, 한 번 확인하면 채워진다"""
    from dana.db import session_factory

    pat, me = _patient(idn)
    mom, _, _ = _guardian(idn, "mom", virtual=False)
    import sqlalchemy as sa

    with session_factory()() as db:
        db.execute(sa.text("UPDATE account_identity SET email_hash = NULL"))
        db.commit()
    _invite(pat, me, "mom@example.com")
    assert _inbox(mom)["need_token"] and _inbox(mom)["incoming"] == []
    assert len(_inbox(mom, "mom")["incoming"]) == 1
    assert len(_inbox(mom)["incoming"]) == 1


def test_role_conflicts_keep_the_invite_open(idn):  # noqa: ANN001, F811
    pat, me = _patient(idn)
    # X3 이미 환자로 쓰는 사람
    other, _ = _patient(idn)
    link(other, "p2")
    iid = _invite(pat, me, "p2@example.com")["invite_id"]
    r = _accept(other, iid, status=409)
    assert (r["code"], r["role"]) == ("FAM0011", "환자")
    # X4 이미 다른 환자를 챙기는 보호자(그 환자는 아이 폰)
    mom, _, _ = _guardian(idn, "mom", kind="child")
    iid = _invite(pat, me, "mom@example.com")["invite_id"]
    r = _accept(mom, iid, status=409)
    assert (r["code"], r["role"], r["cared_name"]) == ("FAM0011", "보호자", "하늘이")
    assert _inbox(mom)["incoming"][0]["invite_id"] == iid
    # 기록이 있는 계정을 사람 없는 폰에서 쓰면 그 기록으로 들어가야 한다
    assert _accept(Phone(idn), iid, "mom", status=409)["code"] == "IDN0002"


def test_erase_closes_waiting_invites(idn):  # noqa: ANN001, F811
    pat, me = _patient(idn)
    mom = Phone(idn)
    iid = _invite(pat, me)["invite_id"]
    _accept(mom, iid, "mom", MOM)
    pat.post(f"/v1/people/{me}/erase", {"confirm": True})
    assert _state(mom, iid) == {"state": "cancelled"}


# ── 보호자 → 등록해 둔 환자 본인 폰 (OF1 → OGA → ACK) ─────────────────────────


@pytest.mark.scenario("IT-AC-027N")
def test_virtual_patient_becomes_the_same_person(idn):  # noqa: ANN001, F811
    mom, _, kid = _guardian(idn, "mom")
    add_med_and_schedule(mom, kid)
    iid = _invite(mom, kid, "haneul@example.com", role="patient_phone")["invite_id"]
    phone = Phone(idn)
    got = _inbox(phone, "haneul")["incoming"][0]
    assert (got["role"], got["from"], got["person_name"]) == ("patient_phone", "엄마(서연)", "하늘이")
    assert _accept(phone, iid, "haneul") == {"state": "waiting"}
    before = _sql("SELECT count(*) FROM person")[0][0]
    _confirm(mom, iid)
    assert _me(phone) == kid and _sql("SELECT count(*) FROM person")[0][0] == before
    seen = phone.pull_all()
    assert len(rows_of(seen, "medication")) == 1
    assert [p["phone_kind"] for p in rows_of(seen, "person") if p["id"] == kid] == ["own"]
    assert call(phone, "GET", "/v1/identity").json()["linked"]


# ── 양쪽에 같은 환자의 기록 (XM · XMC) ────────────────────────────────────────


def _both(idn, sub_p: str = "haneul", sub_g: str = "mom"):  # noqa: ANN001, ANN202, F811
    """환자는 자기 폰에, 보호자는 가상 환자로 따로 적어 둔 두 기록"""
    pat, me = _patient(idn)
    link(pat, sub_p)
    add_med_and_schedule(pat, me)
    mom, gid, virtual = _guardian(idn, sub_g)
    assert virtual
    add_med_and_schedule(mom, virtual)
    add_med_and_schedule(mom, virtual)
    return pat, me, mom, gid, virtual


def _live_people(p: Phone) -> set[str]:
    out = {str(r["person_id"]) for r in rows_of(p.pull_all(), "care_link") if not r["deleted_at"] and r["guardian_id"]}
    return out - {str(_me(p))}


@pytest.mark.scenario("UT-XM-G01", "UT-XM-G02")
def test_guardian_side_chooses_and_nothing_merges(idn):  # noqa: ANN001, F811
    pat, me, mom, _, virtual = _both(idn)
    iid = _invite(pat, me, "mom@example.com")["invite_id"]
    assert _accept(mom, iid) == {"state": "ask_same", "cared_name": "하늘이"}
    ask = _accept(mom, iid, same_person=True)
    assert (ask["state"], ask["mine"]["meds"], ask["theirs"]["meds"]) == ("choose", 2, 1)
    # 취소하고 다시 열어도 초대는 열려 있고 두 기록 그대로
    assert _inbox(mom)["incoming"][0]["invite_id"] == iid and _inbox(pat)["sent"][0]["state"] == "waiting"
    assert _live_people(mom) == {virtual}


@pytest.mark.scenario("UT-XMC-G01", "IT-AC-012N", "IT-AC-024N")
@pytest.mark.parametrize("final", ["agree", "change"])
def test_patient_has_the_last_word(idn, final):  # noqa: ANN001, F811
    """보호자가 '내가 적은 기록'을 고름 → 환자가 맞다고 하거나 환자 폰의 기록으로 바꾼다"""
    pat, me, mom, gid, virtual = _both(idn)
    iid = _invite(pat, me, "mom@example.com")["invite_id"]
    assert _accept(mom, iid, same_person=True, pick="mine") == {"state": "waiting"}
    ch = _inbox(pat)["sent"][0]["choice"]
    assert (ch["pick"], ch["mine"]["meds"], ch["theirs"]["meds"], ch["can_change"]) == ("theirs", 1, 2, True)
    kept, drop = (virtual, me) if final == "agree" else (me, virtual)
    out = _confirm(pat, iid, **({} if final == "agree" else {"pick": "mine"}))
    assert (out["person_id"], out["me"]) == (kept, kept)
    st = _state(mom, iid)
    assert (st["person_id"], st["changed"]) == (kept, final == "change")
    # 살아 있는 기록은 하나, 두 폰이 같은 약
    assert _me(pat) == kept and _live_people(mom) == {kept}
    want = {r["id"] for r in rows_of(pat.pull_all(person_id=kept), "medication")}
    assert len(want) == (2 if final == "agree" else 1)
    assert want == {r["id"] for r in rows_of(mom.pull_all(person_id=kept), "medication")}
    # 고르지 않은 기록은 지워지지 않고, 그쪽 보호자 알림은 멈춘다
    hexed = (drop, drop.replace("-", ""))
    q = "SELECT deleted_at FROM {} WHERE CAST(person_id AS TEXT) IN (:a, :b)"
    meds = _sql(q.format("medication"), a=hexed[0], b=hexed[1])
    assert meds and all(r[0] is None for r in meds)
    assert all(r[0] is not None for r in _sql(q.format("alert_pref"), a=hexed[0], b=hexed[1]))
    # 환자의 Google 계정은 살아 있는 기록을 따라간다
    again = Phone(idn).post("/v1/identity/restore/preview", {"id_token": tok("haneul")})
    assert again["person_id"] == kept
    assert call(pat, "GET", "/v1/identity").json()["email_hint"] == "ha***@example.com"


@pytest.mark.parametrize("pick", ["mine", "theirs"])
def test_patient_accepts_and_chooses(idn, pick):  # noqa: ANN001, F811
    """보호자가 환자 주소로 초대했는데 그 계정에 본인 기록이 있음: 환자가 고른 것이 곧 결정(보호자는 확인만)"""
    pat, me, mom, gid, virtual = _both(idn)
    dad = Phone(idn)  # 환자와 먼저 이어져 있던 다른 보호자
    share_ok(pat, me)
    inv = pat.post("/v1/invites", {"person_id": me, "role": "guardian_phone", "relation": "아빠"}, 201)
    join(dad, {"link_token": inv["link_token"]})
    iid = _invite(mom, virtual, "haneul@example.com", role="patient_phone")["invite_id"]
    assert _accept(pat, iid)["state"] == "choose"
    if pick == "mine":
        share_ok(pat, me)  # 내 기록을 엄마와 나눈다는 ④
    _accept(pat, iid, pick=pick)
    ch = _inbox(mom)["sent"][0]["choice"]
    assert (ch["pick"], ch["can_change"]) == ("theirs" if pick == "mine" else "mine", False)
    kept = me if pick == "mine" else virtual
    _confirm(mom, iid, pick="mine")  # 보호자가 바꾸려 해도 환자가 고른 쪽
    assert _me(pat) == kept
    assert _live_people(mom) == _live_people(dad) == {kept}
    names = {r["guardian_name"] for r in rows_of(pat.pull_all(person_id=kept), "care_link") if not r["deleted_at"]}
    assert {"엄마", "아빠"} <= names


def test_empty_own_record_is_not_a_choice(idn):  # noqa: ANN001, F811
    mom, _, kid = _guardian(idn, "mom")
    pat, _ = _patient(idn)
    link(pat, "haneul")
    iid = _invite(mom, kid, "haneul@example.com", role="patient_phone")["invite_id"]
    assert _accept(pat, iid) == {"state": "waiting"}
    assert "choice" not in _inbox(mom)["sent"][0]
    _confirm(mom, iid)
    assert _me(pat) == kid


@pytest.mark.scenario("ADM-IDN-02")
def test_admin_household_shows_masked_account_and_invite(idn, admin):  # noqa: ANN001, F811
    c, _ = admin
    pat, me = _patient(idn)
    link(pat, "haneul")
    mom = Phone(idn)
    iid = _invite(pat, me)["invite_id"]
    _accept(mom, iid, "mom", MOM)

    def seen() -> dict:
        hh = get(c, "/admin/api/households", token()).json()["items"][0]["household"]
        r = get(c, f"/admin/api/households/{hh}", token())
        assert "하늘이" not in r.text and MOM not in r.text
        return r.json()

    inv = seen()["invites"][0]
    assert (inv["method"], inv["status_word"]) == ("Google 주소 (7일 · 1회)", "수락함(accepted)")
    _confirm(pat, iid)
    assert {p["account"] for p in seen()["people"]} == {"ha***@example.com", "se***@example.com"}


# ── 누가 초대하나(명세 v4.152) ────────────────────────────────────────────────


def _both_ways(p: Phone, pid: str, status: int) -> list[dict]:
    """가족 초대 두 길(카톡 링크 · QR · 코드 / Google 주소)"""
    share_ok(p, pid)
    link_way = p.post("/v1/invites", {"person_id": pid, "role": "guardian_phone"}, status)
    return [link_way, _invite(p, pid, "dad@example.com", status=status, relation="아빠")]


def _revoke_patient_phone(pid: str) -> None:
    import sqlalchemy as sa

    from dana import rows
    from dana.access import bypass
    from dana.db import session_factory
    from dana.models import Device

    mine = (Device.person_id == pid, Device.role == "patient_phone")
    with session_factory()() as db, bypass(db):
        db.execute(sa.update(Device).where(*mine).values(revoked_at=rows.now()))
        db.commit()


@pytest.mark.scenario("IT-FAM-019N")
def test_only_the_patient_invites_while_their_phone_is_connected(idn):  # noqa: ANN001, F811
    mom, _, kid = _guardian(idn, "mom")
    _both_ways(mom, kid, 201)  # 보호자만: 환자 폰이 없으면 챙기는 가족이
    phone = Phone(idn)
    join(phone, mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201))
    assert [r["code"] for r in _both_ways(mom, kid, 409)] == ["FAM0019", "FAM0019"]
    consent_all(phone, kid)
    link(phone, "haneul")
    _both_ways(phone, kid, 201)  # 환자 본인은 그대로
    _revoke_patient_phone(kid)
    _both_ways(mom, kid, 201)  # 환자 폰이 끊기면 다시 챙기는 가족이


@pytest.mark.scenario("IT-FAM-022N")
def test_patient_who_started_alone_counts_as_connected(idn):  # noqa: ANN001, F811
    """D-0102-05: 혼자 시작한 환자가 가족을 부른 경우. 환자 폰의 device.role은 guardian_phone이다"""
    phone, mom = Phone(idn), Phone(idn)
    kid = phone.post("/v1/me/person", {"display_name": "하늘이"}, 201)["person_id"]
    consent_all(phone, kid)
    share_ok(phone, kid)
    sent = phone.post("/v1/invites", {"person_id": kid, "role": "guardian_phone", "permission": "manage"}, 201)
    mom.post("/v1/me/person", {"display_name": "서연"}, 201)
    join(mom, sent)
    link(mom, "mom")
    got = mom.c.get(f"/v1/people/{kid}/phones", headers=mom.h).json()
    assert got["patient_phone"] is True and got["linked_at"]
    assert [r["code"] for r in _both_ways(mom, kid, 409)] == ["FAM0019", "FAM0019"]


@pytest.mark.scenario("IT-FAM-020N")
def test_child_phone_connected_still_lets_the_guardian_invite(idn):  # noqa: ANN001, F811
    mom, _, kid = _guardian(idn, "mom", kind="child")
    join(Phone(idn), mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201))
    _both_ways(mom, kid, 201)
