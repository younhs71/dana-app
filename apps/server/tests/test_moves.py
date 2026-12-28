"""WDR-2 두 단계 옮기기 · 이전 폰의 허락(moves.py, 명세 v4.106 '옮기기의 순서' · v4.116). 예시 이름은 하늘이 · 엄마."""

from datetime import UTC, date, datetime, timedelta
from uuid import UUID

import pytest
import sqlalchemy as sa

from tests.test_handover import _dose, _mom, _phone, _preview, _seen, _yesterday, fcm  # noqa: F401
from tests.test_identity_idn1 import _sql, _sql_exec, call, idn, link, tok  # noqa: F401
from tests.test_pair_rule import _patient
from tests.test_people_sync import Phone, add_med_and_schedule, family, join, rows_of  # noqa: F401

SINCE = (date.today() - timedelta(days=90)).isoformat()
TWO = {"two_step": True, "can_wait": True}


def _me(p: Phone) -> dict:
    r = call(p, "GET", "/v1/me")
    assert r.status_code == 200, r.text
    return r.json()


def _why(p: Phone) -> dict:
    r = call(p, "GET", "/v1/me")
    assert r.status_code == 401 and r.json()["code"] == "DEV0003", r.text
    return r.json()


def _get(p: Phone, path: str) -> dict:
    r = call(p, "GET", path)
    assert r.status_code == 200, r.text
    return r.json()


def _code(p: Phone, method: str, path: str, body: dict | None = None) -> tuple[int, str]:
    r = p.c.request(method, path, json=body, headers=p.h)
    return r.status_code, r.json().get("code", "") if r.content else ""


def _check(p: Phone, **more) -> dict:  # noqa: ANN003
    zero = {"meds": 0, "doses": 0, "symptoms": 0, "visits": 0, "family": 0}
    return p.post("/v1/moves/check", zero | {"since": SINCE} | more)


def _pair(c) -> tuple[Phone, str, Phone, str]:  # noqa: ANN001
    pat, me = _patient(c)
    mom = _mom(c, pat, me)
    return pat, me, mom, _me(mom)["person_id"]


def _view_only(gid: str) -> None:
    from dana.access import bypass
    from dana.db import session_factory
    from dana.rows import TABLES

    links = TABLES["care_link"]
    with session_factory()() as db, bypass(db):
        n = db.execute(sa.update(links).where(links.c.guardian_id == UUID(gid)).values(permission="view")).rowcount
        db.commit()
    assert n == 1


def _ago(minutes: int) -> datetime:
    return datetime.now(UTC) - timedelta(minutes=minutes)


def _tick() -> tuple[int, list]:
    from dana import moves
    from dana.access import bypass
    from dana.db import session_factory

    with session_factory()() as db:
        with bypass(db):
            out = moves.tick(db)
        db.commit()
    return out


def _lines(p: Phone) -> list[str]:
    msgs = rows_of(p.pull_all(), "chat_message")
    return [m["body"] for m in msgs if (m.get("subject_key") or "").startswith("transfer:")]


# ── 받기와 마치기 ───────────────────────────────────────────────────────────────


@pytest.mark.scenario("IT-WDR-O03v-01", "IT-WDR-O03v-02", "IT-WDR-O03v-03", "IT-WDR-O03v-04", "IT-WDR-ASK-08")
def test_old_phone_stays_until_the_new_one_finishes(idn, fcm):  # noqa: ANN001, F811
    """환자 혼자, 이전 폰의 번호: 받은 뒤에도 이전 폰은 그대로고 새 폰은 받기만. 마치면 이전 폰만 풀린다"""
    pat, me = _patient(idn)
    bundle, _, sched = add_med_and_schedule(pat, me)
    at = (bundle, sched)
    pat.push(_dose(me, at, _yesterday()))
    assert call(pat, "POST", "/v1/devices/push", {"token": "old-phone-token"}).status_code == 204
    counts = {"meds": 1, "doses": 1, "symptoms": 0, "visits": 0, "family": 0}
    t = pat.post("/v1/transfers", {"counts": counts}, 201)
    new = Phone(idn)
    out = new.post("/v1/transfers/claim", {"code": t["code"]} | TWO)
    assert out == {"person_id": me, "role": "guardian_phone", "moving": True}
    assert _me(new)["moving"] is True and _me(pat)["moving"] is False
    assert len(rows_of(new.pull_all(), "medication")) == 1
    # 이전 폰은 계속 적을 수 있고 새 폰은 적지 못한다. 알림 주소도 아직 안 받는다
    assert pat.push(_dose(me, at, _yesterday(2)))[0]["status"] != "error"
    assert _code(new, "POST", "/v1/sync/push", {"changes": []}) == (409, "DEV0008")
    assert _code(new, "POST", "/v1/devices/push", {"token": "new-phone-token"}) == (409, "DEV0008")

    # 이전 폰이 그 사이 적은 한 줄 때문에 개수가 다르면 마칠 수 없다. 다시 가져오면 된다
    assert _check(new, meds=1, doses=1)["same"] is False
    assert _code(new, "POST", "/v1/moves/finish") == (409, "DEV0009")
    got = _check(new, meds=1, doses=2)
    assert got["same"] is True and got["from_old"] is False and got["counts"]["doses"] == 2
    assert _me(pat)["person_id"] == me and fcm == []

    assert new.post("/v1/moves/finish", {}) == {"done": True}
    assert fcm == ["old-phone-token"]
    assert _me(new)["moving"] is False
    assert _why(pat)["reason"] == "transfer" and _why(pat)["upload"] is True
    # 답이 끊겨 다시 불러도 같다
    assert new.post("/v1/moves/finish", {}) == {"done": True}
    assert new.push(_dose(me, at, _yesterday(3)))[0]["status"] != "error"
    assert _lines(new) == []  # 이어진 가족이 없으면 한 줄도 없다


@pytest.mark.scenario("IT-WDR-O03v-01")
def test_counts_match_the_old_phone(idn):  # noqa: ANN001, F811
    pat, me = _patient(idn)
    add_med_and_schedule(pat, me)
    counts = {"meds": 1, "doses": 0, "symptoms": 0, "visits": 0, "family": 0}
    t = pat.post("/v1/transfers", {"counts": counts}, 201)
    new = Phone(idn)
    new.post("/v1/transfers/claim", {"qr": t["qr"]} | TWO)
    got = _check(new, meds=1)
    assert got["same"] and got["from_old"] and got["counts"] == counts and got["until"]


@pytest.mark.scenario("IT-WDR-O03v-01", "IT-WDR-O03v-02", "UT-WDR-O03v-03", "IT-WDR-ASK-08")
def test_account_login_in_two_steps(idn, fcm):  # noqa: ANN001, F811
    """보호자가 있는 환자, 계정 로그인: 마칠 때 이전 폰이 풀리고 방에 한 줄. 보호자는 챙기는 환자의 개수를 본다"""
    pat, me, mom, gid = _pair(idn)
    add_med_and_schedule(pat, me)
    link(pat, "sub-haneul")
    link(mom, "sub-mom")
    _seen(pat, "SM-S906N")
    _seen(mom, "SM-S906N")
    new = _phone(idn, "SM-S948N")
    out = new.post("/v1/identity/restore", {"ticket": _preview(new, tok("sub-haneul"))["ticket"], "two_step": True})
    assert out["moving"] is True and out["released"] == 0
    assert _me(pat)["person_id"] == me and _lines(mom) == []
    assert _check(new, meds=1, family=1)["same"]
    new.post("/v1/moves/finish", {})
    assert _why(pat)["reason"] == "account" and _lines(mom) == ["하늘이가 새 폰으로 바꿨어요"]

    mom2 = _phone(idn, "SM-S948N")
    mom2.post("/v1/identity/restore", {"ticket": _preview(mom2, tok("sub-mom"))["ticket"], "two_step": True})
    assert _check(mom2, meds=1, family=1)["same"]
    mom2.post("/v1/moves/finish", {})
    assert _why(mom)["reason"] == "account" and _me(mom2)["person_id"] == gid


def test_same_phone_reinstall_is_one_step(idn):  # noqa: ANN001, F811
    pat, me = _patient(idn)
    link(pat, "sub-haneul")
    _seen(pat, "SM-S906N")
    again = _phone(idn, "SM-S906N")
    out = again.post("/v1/identity/restore", {"ticket": _preview(again, tok("sub-haneul"))["ticket"], "two_step": True})
    assert "moving" not in out and _me(again)["moving"] is False
    assert _why(pat)["reason"] == "account"


@pytest.mark.scenario("IT-WDR-ASK-09")
def test_not_finished_in_a_day(idn, fcm):  # noqa: ANN001, F811
    """하루 안에 마치지 않으면 새 폰만 풀린다(까닭 expired, 올리기 없음). 이전 폰은 그대로고 다시 옮길 수 있다"""
    pat, me = _patient(idn)
    link(pat, "sub-haneul")
    _seen(pat, "SM-S906N")
    new = _phone(idn, "SM-S948N")
    new.post("/v1/identity/restore", {"ticket": _preview(new, tok("sub-haneul"))["ticket"], "two_step": True})
    assert _tick()[0] == 0
    _sql_exec("UPDATE device SET moving_until = :t WHERE moving_until IS NOT NULL", t=_ago(1))
    assert _tick()[0] == 1 and _tick()[0] == 0
    why = _why(new)
    assert why["reason"] == "expired" and why["upload"] is False and why["new_phone"] is None
    assert _me(pat)["person_id"] == me
    assert _sql("SELECT status, fail_step, fail_code FROM transfer")[0] == ("failed", "receive", "expired")
    # 접은 폰은 '마지막으로 쓴 폰'이 아니다
    third = _phone(idn, "SM-S948N")
    pre = _preview(third, tok("sub-haneul"))
    assert pre["same_phone"] is False and pre["old_phone"] is not None
    third.post("/v1/identity/restore", {"ticket": pre["ticket"], "two_step": True})
    third.post("/v1/moves/finish", {})
    assert _why(pat)["reason"] == "account"


def test_finish_after_the_deadline_is_refused(idn):  # noqa: ANN001, F811
    pat, me = _patient(idn)
    t = pat.post("/v1/transfers", {}, 201)
    new = Phone(idn)
    new.post("/v1/transfers/claim", {"code": t["code"]} | TWO)
    _sql_exec("UPDATE device SET moving_until = :t WHERE moving_until IS NOT NULL", t=_ago(1))
    assert _code(new, "POST", "/v1/moves/finish") == (401, "DEV0003")
    assert _why(new)["reason"] == "expired" and _me(pat)["person_id"] == me


def test_only_one_new_phone_at_a_time(idn):  # noqa: ANN001, F811
    """다른 새 폰으로 다시 옮기면 앞서 받던 폰은 접는다. 이전 폰은 두 번째 폰이 마칠 때 풀린다"""
    pat, _ = _patient(idn)
    first, second = Phone(idn), Phone(idn)
    for p in (first, second):
        p.post("/v1/transfers/claim", {"code": pat.post("/v1/transfers", {}, 201)["code"]} | TWO)
    assert _why(first)["reason"] == "expired" and _me(pat)["person_id"]
    second.post("/v1/moves/finish", {})
    assert _why(pat)["reason"] == "transfer"


def test_a_phone_in_use_cannot_finish(idn):  # noqa: ANN001, F811
    pat, _ = _patient(idn)
    assert _code(pat, "POST", "/v1/moves/finish")[0] == 403
    zero = {"meds": 0, "doses": 0, "symptoms": 0, "visits": 0, "family": 0, "since": SINCE}
    assert _code(pat, "POST", "/v1/moves/check", zero)[0] == 403


def test_alarm_state_is_kept(idn):  # noqa: ANN001, F811
    pat, _ = _patient(idn)
    t = pat.post("/v1/transfers", {}, 201)
    new = Phone(idn)
    new.post("/v1/transfers/claim", {"code": t["code"]} | TWO)
    new.post("/v1/devices/alarm", {"notify": False, "exact": True, "next": None}, 204)
    q = "SELECT notify_ok, exact_ok, alarm_next_ok FROM device WHERE alarm_checked_at IS NOT NULL"
    assert [tuple(r) for r in _sql(q)] in ([(0, 1, None)], [(False, True, None)])
    _sql_exec("UPDATE device SET moving_until = :t WHERE moving_until IS NOT NULL", t=_ago(1))
    _tick()
    assert _sql("SELECT fail_step FROM transfer")[0][0] == "alarm"


@pytest.mark.scenario("IT-WDR-SRV-03")
def test_family_alert_waits_while_moving(idn):  # noqa: ANN001, F811
    """옮기는 동안 '기록이 아직 없어요'를 미룬다. 한 시간이 지나면 그때 알린다"""
    from dana import moves
    from dana.db import session_factory

    pat, me, _, _ = _pair(idn)
    t = pat.post("/v1/transfers", {}, 201)
    new = Phone(idn)
    now = datetime.now(UTC)
    with session_factory()() as db:
        assert moves.quiet_people(db, now) == set()
    new.post("/v1/transfers/claim", {"code": t["code"]} | TWO)
    with session_factory()() as db:
        assert moves.quiet_people(db, now) == {me}
        assert moves.quiet_people(db, now + timedelta(minutes=61)) == set()
    new.post("/v1/moves/finish", {})
    with session_factory()() as db:
        assert moves.quiet_people(db, now) == set()


# ── 이전 폰의 허락 ──────────────────────────────────────────────────────────────


@pytest.mark.scenario("IT-WDR-ASK-01")
def test_the_old_phone_is_asked_and_allows(idn, fcm):  # noqa: ANN001, F811
    pat, me, mom, _ = _pair(idn)
    assert call(pat, "POST", "/v1/devices/push", {"token": "old-phone-token"}).status_code == 204
    t = mom.post("/v1/transfers/family", {"person_id": me}, 201)
    help_ = f"/v1/moves/help/{t['transfer_id']}"
    assert _get(mom, help_) == {"state": "open", "can_force": False}
    assert _me(pat)["move_ask"] is None
    new = _phone(idn, "SM-S948N")
    fcm.clear()
    out = new.post("/v1/transfers/claim", {"code": t["code"]} | TWO)
    assert out == {"ask": t["transfer_id"]} and fcm == ["old-phone-token"]
    # 허락 전에는 이름도 기록도 없다
    assert _me(new)["person_id"] is None
    wait = f"/v1/moves/wait/{out['ask']}"
    assert _get(new, wait) == {"state": "waiting"}
    assert _code(new, "POST", f"/v1/moves/take/{out['ask']}", TWO)[0] == 410
    assert _code(new, "GET", "/v1/sync/pull")[0] == 409
    # 같은 번호를 다른 폰이 쓸 수 없다. 같은 폰은 다시 물어도 같다
    assert _code(Phone(idn), "POST", "/v1/transfers/claim", {"code": t["code"]} | TWO) == (410, "DEV0004")
    assert new.post("/v1/transfers/claim", {"code": t["code"]} | TWO) == out

    assert _me(pat)["move_ask"] == out["ask"]
    ask = _get(pat, "/v1/moves/ask")["ask"]
    assert ask["by"] == "엄마" and ask["phone"] and ask["at"] and ask["id"] == out["ask"]
    pat.post(f"/v1/moves/ask/{out['ask']}", {"allow": True}, 204)
    assert _get(pat, "/v1/moves/ask") == {"ask": None}
    assert _get(new, wait) == {"state": "allowed"} and _get(mom, help_)["state"] == "allowed"
    assert new.post(f"/v1/moves/take/{out['ask']}", TWO)["moving"] is True
    assert _me(pat)["person_id"] == me and _get(mom, help_)["state"] == "received"
    new.post("/v1/moves/finish", {})
    assert _why(pat)["reason"] == "transfer" and _get(mom, help_)["state"] == "done"
    assert _lines(mom) == ["하늘이가 새 폰으로 바꿨어요"]


@pytest.mark.scenario("IT-WDR-ASK-02")
def test_the_old_phone_refuses(idn, fcm):  # noqa: ANN001, F811
    pat, me, mom, _ = _pair(idn)
    t = mom.post("/v1/transfers/family", {"person_id": me}, 201)
    new = Phone(idn)
    tid = new.post("/v1/transfers/claim", {"code": t["code"]} | TWO)["ask"]
    pat.post(f"/v1/moves/ask/{tid}", {"allow": False}, 204)
    assert _get(new, f"/v1/moves/wait/{tid}") == {"state": "refused"}
    assert _get(mom, f"/v1/moves/help/{tid}") == {"state": "refused", "can_force": False}
    assert _lines(mom) == ["하늘이가 이전 폰에서 옮기지 않기로 했어요"]
    assert _code(new, "POST", "/v1/transfers/claim", {"code": t["code"]} | TWO)[0] == 410
    assert _code(pat, "POST", f"/v1/moves/ask/{tid}", {"allow": True})[0] == 410
    assert _me(pat)["person_id"] == me


@pytest.mark.scenario("IT-WDR-ASK-05")
def test_view_only_guardian_cannot_make_a_number(idn):  # noqa: ANN001, F811
    pat, me, mom, gid = _pair(idn)
    _view_only(gid)
    assert _code(mom, "POST", "/v1/transfers/family", {"person_id": me}) == (403, "COM0002")


@pytest.mark.scenario("IT-WDR-ASK-03", "IT-WDR-ASK-04")
def test_without_the_old_phone(idn, fcm):  # noqa: ANN001, F811
    """10분 동안 답이 없으면 보호자가 허락 없이 옮긴다. 방에 한 줄, 이전 폰은 마치기 전까지 멈출 수 있다"""
    pat, me, mom, _ = _pair(idn)
    assert call(pat, "POST", "/v1/devices/push", {"token": "old-phone-token"}).status_code == 204
    t = mom.post("/v1/transfers/family", {"person_id": me}, 201)
    new = Phone(idn)
    tid = new.post("/v1/transfers/claim", {"code": t["code"]} | TWO)["ask"]
    help_ = f"/v1/moves/help/{tid}"
    assert _get(mom, help_)["can_force"] is False
    assert _code(mom, "POST", f"{help_}/force", {})[0] == 403
    _sql_exec("UPDATE transfer SET asked_at = :t", t=_ago(11))
    assert _get(mom, help_) == {"state": "waiting", "can_force": True}
    fcm.clear()
    mom.post(f"{help_}/force", {}, 204)
    assert fcm == ["old-phone-token"]
    assert _lines(mom) == ["엄마가 이전 폰의 허락 없이 하늘이의 새 폰을 연결하고 있어요"]
    new.post(f"/v1/moves/take/{tid}", TWO)
    assert _me(pat)["move_ask"] == tid  # 이전 폰이 켜지면 아직 멈출 수 있다
    pat.post(f"/v1/moves/ask/{tid}", {"allow": False}, 204)
    assert _why(new)["reason"] == "refused" and _why(new)["upload"] is False
    assert _me(pat)["person_id"] == me
    assert _code(new, "POST", "/v1/moves/finish")[0] == 401


def test_nobody_answers_for_an_hour(idn):  # noqa: ANN001, F811
    pat, me, mom, _ = _pair(idn)
    t = mom.post("/v1/transfers/family", {"person_id": me}, 201)
    new = Phone(idn)
    tid = new.post("/v1/transfers/claim", {"code": t["code"]} | TWO)["ask"]
    _sql_exec("UPDATE transfer SET expires_at = :t", t=_ago(1))
    assert _get(new, f"/v1/moves/wait/{tid}") == {"state": "expired"}
    assert _get(pat, "/v1/moves/ask") == {"ask": None}
    _tick()
    assert _get(mom, f"/v1/moves/help/{tid}")["state"] == "expired"


@pytest.mark.scenario("IT-WDR-ASK-06")
def test_child_phone_is_not_asked(family):  # noqa: ANN001, F811
    """아이 폰: 이전 폰에 묻지 않고 바로 받는다. 두 단계는 같다"""
    c, mom, kid = family["client"], family["mom"], family["kid"]
    kid = kid if isinstance(kid, str) else kid["person_id"]
    old = Phone(c)
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201)
    join(old, {"link_token": inv["link_token"]})
    t = mom.post("/v1/transfers/family", {"person_id": kid}, 201)
    new = Phone(c)
    out = new.post("/v1/transfers/claim", {"code": t["code"]} | TWO)
    assert out == {"person_id": kid, "role": "patient_phone", "moving": True}
    assert _get(mom, f"/v1/people/{kid}/phones")  # 옮기는 중인 폰은 아직 아이의 폰이 아니다
    assert _me(old)["move_ask"] is None
    new.post("/v1/moves/finish", {})
    assert _why(old)["reason"] == "transfer"


@pytest.mark.scenario("IT-WDR-ASK-07")
def test_patient_helps_the_guardian(idn):  # noqa: ANN001, F811
    """환자가 보호자의 새 폰을 도움: 보호자의 이전 폰에 묻고, 답이 없어도 허락 없이 옮길 수는 없다"""
    pat, _, mom, gid = _pair(idn)
    t = pat.post("/v1/transfers/family", {"person_id": gid}, 201)
    new = Phone(idn)
    tid = new.post("/v1/transfers/claim", {"code": t["code"]} | TWO)["ask"]
    assert _get(mom, "/v1/moves/ask")["ask"]["by"] == "하늘이"
    _sql_exec("UPDATE transfer SET asked_at = :t", t=_ago(30))
    assert _get(pat, f"/v1/moves/help/{tid}") == {"state": "waiting", "can_force": False}
    assert _code(pat, "POST", f"/v1/moves/help/{tid}/force", {})[0] == 403
    mom.post(f"/v1/moves/ask/{tid}", {"allow": False}, 204)
    assert _lines(pat) == ["엄마가 이전 폰에서 옮기지 않기로 했어요"]


def test_new_phone_quits_waiting(idn):  # noqa: ANN001, F811
    pat, me, mom, _ = _pair(idn)
    t = mom.post("/v1/transfers/family", {"person_id": me}, 201)
    new = Phone(idn)
    tid = new.post("/v1/transfers/claim", {"code": t["code"]} | TWO)["ask"]
    assert _code(new, "DELETE", f"/v1/moves/wait/{tid}")[0] == 204
    assert _get(pat, "/v1/moves/ask") == {"ask": None}


def test_others_cannot_answer_or_look(idn):  # noqa: ANN001, F811
    """묻는 옮기기는 이전 폰만 답하고, 새 폰 · 만든 가족만 볼 수 있다. 기다리는 화면이 없는 옛 앱은 업데이트"""
    pat, me, mom, _ = _pair(idn)
    t = mom.post("/v1/transfers/family", {"person_id": me}, 201)
    assert _code(Phone(idn), "POST", "/v1/transfers/claim", {"code": t["code"]}) == (426, "APP0001")
    new, other = Phone(idn), _patient(idn)[0]
    tid = new.post("/v1/transfers/claim", {"code": t["code"]} | TWO)["ask"]
    for p in (new, mom, other):
        assert _code(p, "POST", f"/v1/moves/ask/{tid}", {"allow": True})[0] == 404
    for p in (pat, new, other):
        assert _code(p, "GET", f"/v1/moves/help/{tid}")[0] == 404
    for p in (pat, mom, other):
        assert _code(p, "GET", f"/v1/moves/wait/{tid}")[0] == 404


def test_migration_checks_hold(idn):  # noqa: ANN001, F811
    """새 값만 받는다(옛 값은 그대로)"""
    pat, me = _patient(idn)
    pat.post("/v1/transfers", {}, 201)
    with pytest.raises(sa.exc.IntegrityError):
        _sql_exec("UPDATE transfer SET fail_step = 'nope'")
