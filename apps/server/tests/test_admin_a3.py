"""관리자 웹 A3 가족 · 기기(계획서 v4.0): 가구 연결 상태(SRV-ADM-03 · F1-1) ·
보호자가 닫은 물음 즉시 신호(와이어프레임 F1-2 ⑧).

시험 ID: AT-ADM-F1-1-01~ · AT-ADM-F1-2-08. 예시 사람은 엄마 · 하늘이(실명 · 약 이름 없음).
"""

from datetime import UTC, datetime, timedelta

import pytest

from dana.sync import occurrence_id
from tests.test_admin_a0 import get, token
from tests.test_admin_a1 import _nodash, post, proxy_close, sql
from tests.test_people_sync import (
    TODAY,
    _bundle_of,
    _child_phone,
    add_med_and_schedule,
    consent_all,
    iso,
    nid,
    rows_of,
    up,
)

NAMES = ("하늘이", "엄마", "할머니", "약A", "소아과")


def _hh(c) -> str:
    items = get(c, "/admin/api/households", token()).json()["items"]
    assert len(items) == 1
    return items[0]["household"]


def test_household_list_search_and_detail(admin, family):
    """AT-ADM-F1-1-01: 가구 목록 · 찾기(H- · D- · 문의번호) · 사람과 권한 · 기기 · 초대. 이름 · 약 이름 없음"""
    c, _ = admin
    s = proxy_close(family)
    r = get(c, "/admin/api/households", token())
    assert r.status_code == 200, r.text
    item = r.json()["items"][0]
    hh = item["household"]
    assert item["lagging"] is True and item["people_count"] == 3 and item["device_count"] == 2
    # 찾기: 가구 ID · 기기 ID 앞 글자 · 모르는 말(이름)은 빈 결과
    assert get(c, f"/admin/api/households?q={hh.lower()}", token()).json()["items"][0]["household"] == hh
    dev = "D-" + _nodash(s["child"].device_id)[:4]
    assert get(c, f"/admin/api/households?q={dev}", token()).json()["items"][0]["household"] == hh
    assert get(c, "/admin/api/households?q=하늘이", token()).json()["items"] == []

    r = get(c, f"/admin/api/households/{hh}", token())
    assert r.status_code == 200, r.text
    j = r.json()
    for word in NAMES:
        assert word not in r.text
    roles = sorted(p["role_word"] for p in j["people"])
    assert roles == ["보호자", "환자", "환자"]
    mom_row = next(p for p in j["people"] if p["role_word"] == "보호자")
    assert mom_row["permission"] == "대신 적기 켬(manage)"  # 설계 v4.0 2장 용어
    kid_row = j["people"][0]  # 기준 사람(챙김 받는 첫 사람)
    assert "같이 보기" in kid_row["consent"]
    child = next(d for d in j["devices"] if d["role_word"].startswith("환자 폰"))
    assert child["role_word"] == "환자 폰 (아이)" and child["lagging"] is True and child["queue"] == "미확인"
    assert j["banner"]["device"] == child["device"] and j["banner"]["seq"]
    assert j["banner"]["event_id"] == f"dose:{s['occ']}"
    assert j["invites"][0]["status"] == "used" and j["invites"][0]["used_device"] == child["device"]


@pytest.mark.scenario("IT-WDR-SRV-01")
def test_released_phone_shows_why_when_and_model(admin, family):
    """이어받아 풀린 폰은 까닭 · 때 · 기종만 보인다(이름 · 약 이름 없음)"""
    c, _ = admin
    dev = family["mom"].device_id
    at = datetime.now(UTC)
    sql(
        "UPDATE device SET revoked_at = :t, revoke_reason = 'account', phone_model = 'SM-S901N', "
        "handover_done_at = :t WHERE id = :d",
        t=at,
        d=dev,
    )
    r = get(c, f"/admin/api/households/{_hh(c)}", token())
    row = next(d for d in r.json()["devices"] if d["device_id"] == dev)
    assert row["model_name"] and row["revoked"] and row["revoke_word"] and row["revoked_at"] and row["handover_done_at"]
    one = get(c, f"/admin/api/devices/{dev}", token())
    assert one.json()["model_name"] == row["model_name"] and one.json()["revoke_word"] == row["revoke_word"]
    for word in NAMES:
        assert word not in r.text and word not in one.text


def test_household_not_found_and_needs_admin(admin):
    c, _ = admin
    assert get(c, "/admin/api/households/H-ZZZ", token()).status_code == 404
    assert get(c, "/admin/api/households").status_code == 401


def test_household_revoke_shows_in_detail(admin, family):
    """AT-ADM-F1-1-02: 접근 해제 → 기기 줄 '해제됨' + 감사, 다른 가족 기기는 그대로"""
    c, _ = admin
    proxy_close(family)
    hh = _hh(c)
    j = get(c, f"/admin/api/households/{hh}", token()).json()
    child = next(d for d in j["devices"] if d["role_word"].startswith("환자 폰"))
    assert post(c, f"/admin/api/devices/{child['device_id']}/revoke", {"reason": ""}).status_code == 422
    assert post(c, f"/admin/api/devices/{child['device_id']}/revoke", {"reason": "분실 · 문의 Q-1"}).status_code == 200
    j = get(c, f"/admin/api/households/{hh}", token()).json()
    rows = {d["device"]: d for d in j["devices"]}
    assert rows[child["device"]]["revoked"] is True
    assert sum(1 for d in j["devices"] if not d["revoked"]) == 1 and j["device_count"] == 1
    assert j["audit"][0]["action"] == "device_revoke" and j["audit"][0]["target"] == child["device"]


def test_guardian_close_signals_patient_phone(admin, family, monkeypatch):
    """AT-ADM-F1-2-08(⑧): 보호자가 대신 적어 물음이 닫히면 그 사람 폰에 바로 동기화 신호 → 사건 단계 push_patient"""
    from dana import push

    sent: list[str] = []
    monkeypatch.setattr(push, "sender", lambda: lambda t: sent.append(t) or True)
    c, _ = admin
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    _, _, sched = add_med_and_schedule(mom, kid)
    child = _child_phone(family)
    child.post("/v1/devices/push", {"token": "fcm-token-for-kid-phone"}, 204)
    mom.post("/v1/devices/push", {"token": "fcm-token-for-mom-phone"}, 204)
    room = next(r for r in rows_of(child.pull_all(), "chat_room") if r["kind"] == "yeonami")["id"]
    occ = occurrence_id(sched, TODAY)
    planned = datetime.now(UTC).replace(microsecond=0) - timedelta(minutes=20)
    child.push(
        up(
            "chat_message",
            {
                "id": nid(),
                "person_id": kid,
                "room_id": room,
                "sender_kind": "yeonami",
                "kind": "question",
                "subject_key": f"dose:{occ}",
                "body": "q.dose",
                "state": "open",
            },
        )
    )
    sent.clear()
    res = mom.push(
        up(
            "dose_occurrence",
            {
                "id": occ,
                "person_id": kid,
                "schedule_id": sched,
                "bundle_id": _bundle_of(mom, sched),
                "local_date": TODAY,
                "planned_at": iso(planned),
                "status": "taken",
                "taken_at": iso(planned + timedelta(minutes=10)),
                "entered_via": "guardian",
            },
        )
    )
    assert res[0]["status"] == "ok", res
    assert sent == ["fcm-token-for-kid-phone"]  # 적은 엄마 폰에는 보내지 않음, 내용 없이 토큰만
    steps = [s["title"] for s in get(c, f"/admin/api/events/dose:{occ}", token()).json()["steps"]]
    assert any(t.startswith("푸시(FCM) 동기화 신호 → D-") for t in steps), steps
    n = sql("SELECT count(*) FROM event_trace WHERE step = 'push_patient'").scalar()
    assert n == 1


# ── N6 옮기기 이력 · 수동 옮기기(SRV-ADM-06, D-A4) ─────────────────────────


def _family_ticket(family, **over):
    from tests.test_support import _ask

    return _ask(family["mom"], category="family", title="예전 폰 분실", body="아이 폰을 잃어버렸어요", **over)


def _setup_manual(admin, family):
    c, _ = admin
    family["_child_h"] = proxy_close(family)["child"].h
    hh = _hh(c)
    ticket = _family_ticket(family)
    lst = get(c, f"/admin/api/households/{hh}/transfers", token()).json()
    kid = next(p for p in lst["people"] if p["role_word"] == "환자 폰")
    return c, hh, ticket, kid


def test_manual_transfer_two_steps_alone_waits_10_minutes(admin, family):
    """AT-ADM-N6-01: 관리자 1명 — 1단계 → 10분 전 2단계 막힘 → 10분 뒤 같은 사람 승인 + 사후 검토 →
    번호가 문의 답으로 감 → 새 폰이 O03a 번호로 받음 → 예전 폰 풀림 · 문의 해결됨"""
    from tests.test_people_sync import Phone

    c, hh, ticket, kid = _setup_manual(admin, family)
    ref = ticket["ref_no"]
    chk = post(c, f"/admin/api/households/{hh}/transfers/check", {"ref_ticket": ref, "person_id": kid["person_id"]})
    assert chk.json() == {"household_ok": True, "permission_ok": True, "sender": chk.json()["sender"]}
    body = {"ref_ticket": ref, "person_id": kid["person_id"], "reason": ""}
    assert post(c, f"/admin/api/households/{hh}/transfers/manual", body).status_code == 422
    body["reason"] = "예전 폰 분실 · 보호자 확인"
    r = post(c, f"/admin/api/households/{hh}/transfers/manual", body)
    assert r.status_code == 201, r.text
    t = r.json()
    assert t["status"] == "pending" and t["result"] == "2단계 승인 대기" and t["step2_after"]
    r = post(c, f"/admin/api/transfers/{t['id']}/approve", {"reason": "다시 확인"})
    assert r.status_code == 409 and r.json()["code"] == "ADM0012"
    old = datetime.now(UTC) - timedelta(minutes=11)
    sql("UPDATE transfer SET step1_at = :t", t=old)
    r = post(c, f"/admin/api/transfers/{t['id']}/approve", {"reason": "10분 뒤 다시 확인"})
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "open" and r.json()["review_needed"] is True
    assert "code" not in r.text  # 번호는 관리자 화면에도 없다
    # 예전 아이 폰은 바로 풀림
    child = family["client"].get("/v1/me", headers=_child_headers(family))
    assert child.status_code == 401 and child.json()["code"] == "DEV0003"
    # 보호자 문의 답에 번호
    d = family["mom"].c.get(f"/v1/support/tickets/{ticket['id']}", headers=family["mom"].h).json()
    reply = [m["body"] for m in d["messages"] if m["author"] == "operator"][-1]
    import re

    code = re.search(r"옮기기 번호: (\d{6})", reply).group(1)
    new = Phone(family["client"])
    out = new.post("/v1/transfers/claim", {"code": code})
    assert out["person_id"] == family["kid"] and out["role"] == "patient_phone"
    lst = get(c, f"/admin/api/households/{hh}/transfers", token()).json()
    done = lst["items"][0]
    assert done["status"] == "used" and done["method"] == "manual" and done["to_device"].startswith("D-")
    assert done["ref_ticket"] == ref and "(없음 · 분실)" in done["from_device"]
    d = family["mom"].c.get(f"/v1/support/tickets/{ticket['id']}", headers=family["mom"].h).json()
    assert d["status"] == "resolved"
    # 사후 검토
    r = post(c, f"/admin/api/transfers/{t['id']}/review", {"reason": "사후 검토 · 문의와 맞음"})
    assert r.status_code == 200 and r.json()["review_needed"] is False
    n = sql("SELECT count(*) FROM admin_audit WHERE action LIKE 'transfer_%'").scalar()
    assert n == 3


def test_manual_transfer_second_admin_needed_when_two(admin, family):
    """AT-ADM-N6-02: 관리자 2명이면 같은 사람은 2단계를 못 하고 다른 관리자는 바로 된다(사후 검토 없음)"""
    c, hh, ticket, kid = _setup_manual(admin, family)
    get(c, "/admin/api/me", token("second@example.test"))
    body = {"ref_ticket": ticket["ref_no"], "person_id": kid["person_id"], "reason": "분실"}
    t = post(c, f"/admin/api/households/{hh}/transfers/manual", body).json()
    r = post(c, f"/admin/api/transfers/{t['id']}/approve", {"reason": "확인"})
    assert r.status_code == 409 and r.json()["code"] == "ADM0013"
    r = post(c, f"/admin/api/transfers/{t['id']}/approve", {"reason": "확인"}, token("second@example.test"))
    assert r.status_code == 200 and r.json()["review_needed"] is False and r.json()["step2"]["by"] != t["step1"]["by"]


def test_manual_transfer_rejects_wrong_ticket(admin, family):
    """AT-ADM-N6-03: 가족 연결 문의가 아니거나 없는 번호면 막힘, 취소는 이유 필수"""
    c, hh, _, kid = _setup_manual(admin, family)
    from tests.test_support import _ask

    other = _ask(family["mom"])  # 약 알림 문의
    for ref in (other["ref_no"], "Q-0000-99"):
        body = {"ref_ticket": ref, "person_id": kid["person_id"], "reason": "분실"}
        r = post(c, f"/admin/api/households/{hh}/transfers/manual", body)
        assert r.status_code == 422 and r.json()["code"] == "ADM0011"
    t = _family_ticket(family)
    body = {"ref_ticket": t["ref_no"], "person_id": kid["person_id"], "reason": "분실"}
    tr = post(c, f"/admin/api/households/{hh}/transfers/manual", body).json()
    assert post(c, f"/admin/api/transfers/{tr['id']}/cancel", {"reason": ""}).status_code == 422
    r = post(c, f"/admin/api/transfers/{tr['id']}/cancel", {"reason": "보호자가 예전 폰 찾음"})
    assert r.status_code == 200 and r.json()["result"] == "취소"
    assert post(c, f"/admin/api/transfers/{tr['id']}/approve", {"reason": "x"}).status_code == 409


def _child_headers(family):
    return family["_child_h"]


@pytest.mark.scenario("IT-WDR-ADM-01")
@pytest.mark.scenario("IT-WDR-SRV-05")
def test_transfer_summary_by_method_and_alarm_state(admin, family):
    """ADM-WDR-02 · 03: 방법별 옮김 · 옮기는 중 · 실패와 멈춘 단계, 기기 줄의 약 알림 상태"""
    from tests.test_people_sync import Phone

    c, _ = admin
    mom = family["mom"]
    move = {"two_step": True, "can_wait": True}
    first, second = Phone(c), Phone(c)
    for p in (first, second):  # 앞 폰은 두 번째 폰이 받을 때 접힌다
        p.post("/v1/transfers/claim", {"code": mom.post("/v1/transfers", {}, 201)["code"]} | move)
    second.post("/v1/devices/alarm", {"notify": True, "exact": False}, 204)
    out = get(c, "/admin/api/transfers/summary", token()).json()
    by = {m["method"]: (m["done"], m["moving"], m["failed"]) for m in out["methods"]}
    assert by["code"] == (0, 1, 1) and by["account"] == (0, 0, 0)
    assert {t["result"] for t in out["stuck"]} == {"새 폰이 받음 · 마치기 전", "실패 · 받기 · 기한이 지남"}
    assert all(t["household"] == _hh(c) for t in out["stuck"])
    devices = get(c, f"/admin/api/households/{_hh(c)}", token()).json()["devices"]
    row = next(d for d in devices if d["device_id"] == second.device_id)
    assert row["moving_until"] and row["alarm"]["notify"] is True and row["alarm"]["exact"] is False
    second.post("/v1/moves/finish", {})
    out = get(c, "/admin/api/transfers/summary", token()).json()
    assert next(m for m in out["methods"] if m["method"] == "code")["done"] == 1
