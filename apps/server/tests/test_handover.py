"""WDR-1: 예전 기록을 붙이기 전에 보여 줄 값(D-1226-57)과 이전 폰 정리(D-1226-58). 계획서 v4.1 · 명세 v4.106.

페르소나: 환자 혼자 · 환자 + 보호자 · 보호자 · 아이 폰. 예시 이름은 하늘이 · 엄마.
"""

import time
from datetime import UTC, datetime, timedelta

import pytest

from tests.test_identity_idn1 import _sql, _sql_exec, call, idn, link, tok  # noqa: F401
from tests.test_identity_kakao import kko  # noqa: F401
from tests.test_pair_rule import _invite, _patient
from tests.test_people_sync import Phone, add_med_and_schedule, join, rows_of

UA = "Dalvik/2.1.0 (Linux; U; Android 14; {} Build/UP1A.231005.007)"
NEW_APP = "n2000.w1200.b6"


def _phone(c, model: str, app: str | None = None) -> Phone:  # noqa: ANN001
    """기종을 아는 폰(등록 때부터 User-Agent를 보냄)"""
    head = {"User-Agent": UA.format(model)} | ({"X-Dana-App": app} if app else {})
    p = Phone(c)
    r = c.post("/v1/devices", headers=head).json()
    p.device_id = r["device_id"]
    p.h = {"Authorization": f"Bearer {r['token']}"} | head
    return p


def _mom(c, pat: Phone, me: str) -> Phone:  # noqa: ANN001
    g = Phone(c)
    join(g, {"link_token": _invite(pat, me)["link_token"]})
    return g


def _seen(p: Phone, model: str) -> None:
    assert p.c.get("/v1/me", headers={**p.h, "User-Agent": UA.format(model)}).status_code == 200


def _preview(p: Phone, token: str) -> dict:
    return p.post("/v1/identity/restore/preview", {"id_token": token})


def _dose(pid: str, at_: tuple[str, str], day: str, status: str = "taken") -> dict:
    from dana.sync import occurrence_id

    bid, sid = at_
    at = f"{day}T00:05:00Z"
    row = {"id": occurrence_id(sid, day), "person_id": pid, "schedule_id": sid, "bundle_id": bid, "local_date": day}
    row |= {"entered_by": pid, "entered_via": "self", "planned_at": at, "status": status}
    row |= {"taken_at": at if status == "taken" else None}
    return {"table": "dose_occurrence", "row": row}


def _yesterday(n: int = 1) -> str:
    return (datetime.now(UTC) - timedelta(days=n)).date().isoformat()


@pytest.fixture()
def fcm(monkeypatch):  # noqa: ANN001, ANN201
    from dana import push

    sent: list[str] = []
    monkeypatch.setattr(push, "sender", lambda: lambda token: sent.append(token) is None)
    return sent


# ── 예전 기록 묻기(D-1226-57) ───────────────────────────────────────────────────


@pytest.mark.scenario("UT-WDR-O03r-02")
def test_preview_shows_the_record_even_when_the_old_phone_is_gone(idn):  # noqa: ANN001, F811
    """이전 폰이 이미 풀렸어도 요약(이름 · 약 · 가족 · 마지막 폰)이 온다. 보는 것만으로는 아무것도 붙지 않는다"""
    pat, me = _patient(idn)
    add_med_and_schedule(pat, me)
    link(pat, "sub-haneul")
    _seen(pat, "SM-S906N")
    _sql_exec("UPDATE device SET revoked_at = :t, revoke_reason = 'admin' WHERE person_id IS NOT NULL", t=_now())
    new = _phone(idn, "SM-S948N")
    pre = _preview(new, tok("sub-haneul"))
    assert pre["found"] == "record" and pre["old_phone"] is None
    assert pre["name"] == "하늘이" and pre["med_count"] == 1 and pre["family_count"] == 0
    assert pre["last_phone"]["last_seen_at"] and pre["last_phone"]["name"]
    assert pre["same_phone"] is False and pre["reauth"] is False
    assert call(new, "GET", "/v1/me").json()["person_id"] is None


def _now() -> datetime:
    return datetime.now(UTC)


@pytest.mark.scenario("UT-WDR-O03r-03")
def test_guardian_preview_counts_the_patients_meds(idn):  # noqa: ANN001, F811
    pat, me = _patient(idn)
    add_med_and_schedule(pat, me)
    g = _mom(idn, pat, me)
    link(g, "sub-mom")
    pre = _preview(_phone(idn, "SM-S948N"), tok("sub-mom"))
    assert pre["as"] == "guardian" and pre["med_count"] == 1 and pre["family_count"] == 1
    assert call(g, "GET", "/v1/me").status_code == 200  # 아직 풀리지 않음


@pytest.mark.scenario("UT-WDR-O03g-02")
def test_same_phone_after_reinstall(idn, fcm):  # noqa: ANN001, F811
    """앱을 다시 깐 폰: 기종이 같고 앞 기기가 그 뒤로 닿지 않음 → 묻지 않아도 되는 폰. 가족 방에도 줄이 없다"""
    pat, me = _patient(idn)
    link(pat, "sub-haneul")
    g = _mom(idn, pat, me)
    _seen(pat, "SM-S906N")
    again = _phone(idn, "SM-S906N")
    pre = _preview(again, tok("sub-haneul"))
    assert pre["same_phone"] is True
    assert _preview(_phone(idn, "SM-S948N"), tok("sub-haneul"))["same_phone"] is False
    again.post("/v1/identity/restore", {"ticket": pre["ticket"]})
    assert not [m for m in rows_of(g.pull_all(), "chat_message") if "새 폰으로" in (m.get("body") or "")]
    # 기종이 같아도 앞 폰이 그 뒤에 닿았으면 다른 폰이다
    _sql_exec("UPDATE device SET last_seen_at = :t WHERE phone_model = 'SM-S906N'", t=_now() + timedelta(minutes=1))
    assert _preview(_phone(idn, "SM-S906N"), tok("sub-haneul"))["same_phone"] is False


# ── 이어받기: 신호 · 가족 한 줄 · 까닭 ────────────────────────────────────────────


@pytest.mark.scenario("UT-WDR-O03r2-02")
def test_restore_signals_the_old_phone_and_tells_the_family_once(idn, fcm):  # noqa: ANN001, F811
    pat, me = _patient(idn)
    link(pat, "sub-haneul")
    g = _mom(idn, pat, me)
    _seen(pat, "SM-S906N")
    assert call(pat, "POST", "/v1/devices/push", {"token": "old-phone-token"}).status_code == 204
    assert call(g, "POST", "/v1/devices/push", {"token": "mom-phone-token"}).status_code == 204
    new = _phone(idn, "SM-S948N")
    pre = _preview(new, tok("sub-haneul"))
    fcm.clear()
    assert new.post("/v1/identity/restore", {"ticket": pre["ticket"]})["released"] == 1
    assert fcm == ["old-phone-token"]
    lines = [m["body"] for m in rows_of(g.pull_all(), "chat_message") if "새 폰으로" in (m.get("body") or "")]
    assert lines == ["하늘이가 새 폰으로 바꿨어요"]

    r = call(pat, "GET", "/v1/me")
    body = r.json()
    assert r.status_code == 401 and body["code"] == "DEV0003" and body["message"]
    assert body["reason"] == "account" and body["upload"] is True and body["revoked_at"]
    assert body["new_phone"] == "Galaxy S26 Ultra"
    assert [x[0] for x in _sql("SELECT phone_model FROM event_trace WHERE step = 'identity_restore'")] == ["SM-S948N"]


def test_transfer_by_code_signals_and_leaves_no_line_when_alone(idn, fcm):  # noqa: ANN001, F811
    pat, _ = _patient(idn)
    assert call(pat, "POST", "/v1/devices/push", {"token": "old-phone-token"}).status_code == 204
    code = pat.post("/v1/transfers", {}, 201)["code"]
    new = _phone(idn, "SM-S948N")
    new.post("/v1/transfers/claim", {"code": code})
    assert fcm == ["old-phone-token"]
    assert not [m for m in rows_of(new.pull_all(), "chat_message") if "새 폰으로" in (m.get("body") or "")]
    assert call(pat, "GET", "/v1/me").json()["reason"] == "transfer"


@pytest.mark.scenario("IT-WDR-O00r-02")
def test_why_the_phone_was_released(idn):  # noqa: ANN001, F811
    """탈퇴 · 보호자가 지움 · 오래 안 씀 · 운영팀 · 모름. 새 폰 이름과 마지막 올리기는 이어받았을 때만"""
    pat, _ = _patient(idn)
    other = _phone(idn, "SM-S948N")
    _sql_exec(
        "UPDATE device SET role = 'patient_phone', person_id = "
        "(SELECT person_id FROM device WHERE person_id IS NOT NULL LIMIT 1) WHERE phone_model = 'SM-S948N'"
    )
    assert call(pat, "POST", "/v1/me/reset", {"confirm": True, "together": []}).status_code in (200, 204)

    def why() -> dict:
        r = call(other, "GET", "/v1/me")
        assert r.status_code == 401
        return r.json()

    assert (why()["reason"], why()["upload"], why()["new_phone"]) == ("erase", False, None)
    for method in ("guardian", "idle"):
        _sql_exec("UPDATE person_erase SET method = :m", m=method)
        assert why()["reason"] == method
    for reason, want in (("admin", "admin"), (None, "unknown")):
        _sql_exec("UPDATE device SET revoke_reason = :r WHERE phone_model = 'SM-S948N'", r=reason)
        assert why()["reason"] == want and why()["upload"] is False


# ── 마지막 올리기(FR-PLT-027) ───────────────────────────────────────────────────


def _moved(c) -> tuple[Phone, Phone, str, tuple[str, str]]:  # noqa: ANN001
    pat, me = _patient(c)
    bid, _, sid = add_med_and_schedule(pat, me)
    link(pat, "sub-haneul")
    new = _phone(c, "SM-S948N")
    new.post("/v1/identity/restore", {"ticket": _preview(new, tok("sub-haneul"))["ticket"]})
    return pat, new, me, (bid, sid)


@pytest.mark.scenario("IT-WDR-AOS-01")
def test_last_upload_once_only(idn):  # noqa: ANN001, F811
    old, new, me, sid = _moved(idn)
    days = [_yesterday(1), _yesterday(2)]
    first = call(old, "POST", "/v1/devices/handover", {"changes": [_dose(me, sid, days[0])]}).json()
    assert first["results"][0]["status"] == "ok" and first["done"] is False
    last = call(old, "POST", "/v1/devices/handover", {"changes": [_dose(me, sid, days[1])], "done": True}).json()
    assert last["results"][0]["status"] == "ok" and last["done"] is True
    got = {d["local_date"] for d in rows_of(new.pull_all(), "dose_occurrence")}
    assert got == set(days)
    # 답이 끊겨 다시 보내도 끝난 것만 알리고 더 넣지 않는다. 받기는 여전히 안 된다
    more = call(old, "POST", "/v1/devices/handover", {"changes": [_dose(me, sid, _yesterday(3))], "done": True})
    assert more.json() == {"results": [], "done": True}
    assert call(old, "GET", "/v1/me").json()["upload"] is False
    assert call(old, "GET", "/v1/sync/pull").status_code == 401
    assert len(rows_of(new.pull_all(), "dose_occurrence")) == 2


@pytest.mark.scenario("IT-WDR-AOS-02")
def test_first_come_wins_between_two_phones(idn):  # noqa: ANN001, F811
    old, new, me, sid = _moved(idn)
    day = _yesterday()
    res = new.push(_dose(me, sid, day, "not_taken"))
    assert res[0]["status"] == "ok", res
    res = call(old, "POST", "/v1/devices/handover", {"changes": [_dose(me, sid, day)], "done": True}).json()
    assert res["results"][0]["status"] == "conflict"
    rows = rows_of(new.pull_all(), "dose_occurrence")
    assert [r["status"] for r in rows] == ["not_taken"]


@pytest.mark.scenario("IT-WDR-AOS-03")
def test_no_upload_after_withdrawal_or_operator(idn):  # noqa: ANN001, F811
    """이어받은 새 폰에서 탈퇴했거나 운영팀이 푼 폰의 기록은 받지 않는다. 살아 있는 폰은 이 길을 못 쓴다"""
    old, new, me, sid = _moved(idn)
    assert call(new, "POST", "/v1/devices/handover", {"done": True}).status_code == 403
    assert call(new, "POST", "/v1/me/reset", {"confirm": True, "together": []}).status_code in (200, 204)
    r = call(old, "POST", "/v1/devices/handover", {"changes": [_dose(me, sid, _yesterday())], "done": True})
    assert r.status_code == 401 and r.json()["code"] == "DEV0003" and r.json()["upload"] is False
    assert _sql("SELECT count(*) FROM dose_occurrence")[0][0] == 0

    pat, _ = _patient(idn)
    _sql_exec("UPDATE device SET revoked_at = :t, revoke_reason = 'admin' WHERE revoked_at IS NULL", t=_now())
    assert call(pat, "POST", "/v1/devices/handover", {"done": True}).status_code == 401


# ── 카카오 비밀번호 다시 확인(FR-PLT-020) ──────────────────────────────────────────


def _ktok(sub: str, ago: int | None) -> str:
    return f"fake-kakao:{sub}:{'' if ago is None else int(time.time()) - ago}"


def _kakao_patient(c) -> Phone:  # noqa: ANN001
    pat, _ = _patient(c)
    assert call(pat, "POST", "/v1/identity/kakao", {"id_token": _ktok("7001", None)}).status_code == 200
    _seen(pat, "SM-S906N")
    return pat


def test_new_app_must_confirm_kakao_again(kko):  # noqa: ANN001, F811
    _kakao_patient(kko)
    new = _phone(kko, "SM-S948N", NEW_APP)
    pre = _preview(new, _ktok("7001", None))
    assert pre["reauth"] is True
    ask = lambda t: call(new, "POST", "/v1/identity/restore", {"ticket": pre["ticket"]} | t)  # noqa: E731
    # 안 보냄 · 오래된 확인 · 때를 모르는 확인 · 다른 계정은 안 된다. 표는 그대로 남아 다시 할 수 있다
    for bad in ({}, {"id_token": _ktok("7001", 3600)}, {"id_token": _ktok("7001", None)}, {"id_token": _ktok("9", 1)}):
        r = ask(bad)
        assert r.status_code == 409 and r.json()["code"] == "IDN0008", bad
    assert ask({"id_token": _ktok("7001", 5)}).status_code == 200


@pytest.mark.scenario("IT-WDR-SRV-02")
def test_old_app_and_same_phone_are_not_asked(kko):  # noqa: ANN001, F811
    _kakao_patient(kko)
    old_app = _phone(kko, "SM-S948N", "n1000.w1100.b5")
    pre = _preview(old_app, _ktok("7001", None))
    assert pre["reauth"] is False
    old_app.post("/v1/identity/restore", {"ticket": pre["ticket"]})
    again = _phone(kko, "SM-S948N", NEW_APP)  # 같은 폰에 새 앱을 다시 깖
    pre = _preview(again, _ktok("7001", None))
    assert pre["same_phone"] is True and pre["reauth"] is False
    again.post("/v1/identity/restore", {"ticket": pre["ticket"]})
