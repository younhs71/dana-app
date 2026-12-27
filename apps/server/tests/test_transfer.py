"""B2: 새 폰으로 옮기기(X7t · O03a, /v1/transfers) · 해제 기기 DEV0003(F-03) · 초대 링크 7일 그대로."""

from datetime import timedelta

import pytest
import sqlalchemy as sa

from dana import rows
from tests.test_admin_a0 import HOST, admin, token  # noqa: F401
from tests.test_people_sync import Phone, join


def _code(c, h):  # noqa: ANN001, ANN202
    r = c.post("/v1/transfers", headers=h)
    assert r.status_code == 201, r.text
    return r.json()


def test_transfer_by_code_moves_person_and_revokes_old(family):  # noqa: ANN001
    mom, c = family["mom"], family["client"]
    t = _code(c, mom.h)
    assert len(t["code"]) == 6 and t["qr"].startswith("dana-transfer:")
    new = Phone(c)
    out = new.post("/v1/transfers/claim", {"code": t["code"]})
    assert out == {"person_id": family["me"], "role": "guardian_phone"}
    me = c.get("/v1/me", headers=new.h).json()
    assert me["person_id"] == family["me"] and me["role"] == "guardian_phone"
    # 새 폰은 예전 폰이 보던 사람을 모두 받는다
    got = {ch["row"]["id"] for ch in new.pull_all() if ch["table"] == "person"}
    assert {family["me"], family["kid"], family["gran"]} <= got
    # 예전 폰은 풀렸다 → DEV0003(앱은 사본 지우고 O00r)
    r = c.get("/v1/me", headers=mom.h)
    assert r.status_code == 401 and r.json()["code"] == "DEV0003"
    # 한 번만
    other = Phone(c)
    r = c.post("/v1/transfers/claim", json={"code": t["code"]}, headers=other.h)
    assert r.status_code == 410 and r.json()["code"] == "DEV0004"


def test_transfer_by_qr_and_new_number_cancels_old(family):  # noqa: ANN001
    mom, c = family["mom"], family["client"]
    first = _code(c, mom.h)
    second = _code(c, mom.h)  # 새 번호 받기: 앞 번호는 바로 못 씀
    new = Phone(c)
    r = c.post("/v1/transfers/claim", json={"qr": first["qr"]}, headers=new.h)
    assert r.status_code == 410 and r.json()["code"] == "DEV0004"
    assert new.post("/v1/transfers/claim", {"qr": second["qr"]})["person_id"] == family["me"]


@pytest.mark.scenario("IT-V4-002E")
def test_transfer_expires(family):  # noqa: ANN001
    mom, c = family["mom"], family["client"]
    t = _code(c, mom.h)
    from dana.db import session_factory
    from dana.models import Transfer

    with session_factory()() as db:
        db.execute(sa.update(Transfer).values(expires_at=rows.now() - timedelta(minutes=1)))
        db.commit()
    new = Phone(c)
    r = c.post("/v1/transfers/claim", json={"code": t["code"]}, headers=new.h)
    assert r.status_code == 410 and r.json()["code"] == "DEV0004"


@pytest.mark.scenario("IT-V4-002E")
def test_transfer_wrong_code_five_times_locks(family):  # noqa: ANN001
    mom, c = family["mom"], family["client"]
    t = _code(c, mom.h)
    new = Phone(c)
    wrong = "000000" if t["code"] != "000000" else "111111"
    for _ in range(5):
        r = c.post("/v1/transfers/claim", json={"code": wrong}, headers=new.h)
        assert r.status_code == 410
    r = c.post("/v1/transfers/claim", json={"code": t["code"]}, headers=new.h)
    assert r.status_code == 429 and r.json()["code"] == "DEV0005"


def test_transfer_needs_person_and_empty_new_phone(family):  # noqa: ANN001
    c = family["client"]
    empty = Phone(c)
    r = c.post("/v1/transfers", headers=empty.h)
    assert r.status_code == 409 and r.json()["code"] == "FAM0001"
    t = _code(c, family["mom"].h)
    # 사람이 이미 있는 폰은 받지 않는다
    r = c.post("/v1/transfers/claim", json={"code": t["code"]}, headers=family["mom"].h)
    assert r.status_code == 409 and r.json()["code"] == "FAM0002"
    # 둘 다 없거나 둘 다 있으면 형식 오류
    r = c.post("/v1/transfers/claim", json={}, headers=empty.h)
    assert r.status_code == 422


def test_unknown_device_is_dev0002(client):  # noqa: ANN001
    r = client.get("/v1/me", headers={"Authorization": "Bearer nope"})
    assert r.status_code == 401 and r.json()["code"] == "DEV0002"


def test_admin_revoke_device(family, admin):  # noqa: ANN001, F811
    """기기 해제(F-03): 옛 /admin에서 /admin/api로 옮김(A4). 이유 필수 · 감사 · 풀린 폰은 DEV0003"""
    mom, c = family["mom"], family["client"]
    h = {"host": HOST, "Cf-Access-Jwt-Assertion": token()}
    # 이유 없이는 풀지 않는다
    r = c.post(f"/admin/api/devices/{mom.device_id}/revoke", json={"reason": "  "}, headers=h)
    assert r.status_code == 422
    r = c.post(f"/admin/api/devices/{mom.device_id}/revoke", json={"reason": "Q-1212-01 분실"}, headers=h)
    assert r.status_code == 200 and r.json()["revoked"] is True
    r = c.get("/v1/me", headers=mom.h)
    assert r.status_code == 401 and r.json()["code"] == "DEV0003"
    from dana.db import session_factory
    from dana.models import AdminAudit, Device

    with session_factory()() as db:
        assert db.get(Device, mom.device_id).revoke_reason == "admin"
        acts = {(x.action, x.reason) for x in db.scalars(sa.select(AdminAudit))}
    assert ("device_revoke", "Q-1212-01 분실") in acts
    # 관리자 로그인 없이는 못 푼다
    other = Phone(c)
    r = c.post(f"/admin/api/devices/{other.device_id}/revoke", json={"reason": "x"}, headers={"host": HOST})
    assert r.status_code == 401


def test_invite_link_stays_7_days(family):  # noqa: ANN001
    """F-08 취소(희성님 12/12 23:10): 초대 링크는 7일 · 한 번 그대로."""
    from datetime import datetime

    mom, kid = family["mom"], family["kid"]
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201)
    exp = datetime.fromisoformat(inv["link_expires_at"].replace("Z", "+00:00"))
    assert timedelta(days=6, hours=23) < exp - rows.now() <= timedelta(days=7)


def test_invite_new_code_keeps_link(family):  # noqa: ANN001
    """희성님 12/12 23:14: 코드가 지나면 '새 코드 받기' — 같은 초대에 새 코드, 링크 그대로."""
    mom, c, kid = family["mom"], family["client"], family["kid"]
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201)
    new = mom.post(f"/v1/invites/{inv['invite_id']}/code", {})
    assert new["invite_id"] == inv["invite_id"] and new["code"] != "" and len(new["code"]) == 6
    kidphone = Phone(c)
    if new["code"] != inv["code"]:  # 앞 코드는 더 못 씀
        r = c.post("/v1/invites/accept", json={"code": inv["code"]}, headers=kidphone.h)
        assert r.status_code == 404
    assert join(kidphone, {"code": new["code"]})["person_id"] == kid
    # 쓴 초대는 새 코드를 받지 않는다 · 남의 초대도
    r = c.post(f"/v1/invites/{inv['invite_id']}/code", headers=mom.h)
    assert r.status_code == 404
    stranger = Phone(c)
    stranger.post("/v1/me/person", {"display_name": "남"}, 201)
    inv2 = mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201)
    r = c.post(f"/v1/invites/{inv2['invite_id']}/code", headers=stranger.h)
    assert r.status_code == 404


def _set(key: str, value: str) -> None:
    from dana.db import session_factory
    from dana.models import AdminSetting

    with session_factory()() as db:
        db.merge(AdminSetting(key=key, value=value))
        db.commit()


def test_transfer_code_lives_one_hour(family):  # noqa: ANN001
    from datetime import datetime

    t = _code(family["client"], family["mom"].h)
    left = datetime.fromisoformat(t["expires_at"].replace("Z", "+00:00")) - rows.now()
    assert timedelta(minutes=59) < left <= timedelta(hours=1)


def test_wrong_codes_are_counted_over_all_phones(family):  # noqa: ANN001
    """틀린 수를 모든 폰을 합쳐서도 센다. 옮기기 번호 · 초대 코드가 같은 셈을 쓰고, QR은 그대로 된다"""
    mom, c = family["mom"], family["client"]
    _set("code_tries_all", "10")
    t = _code(c, mom.h)
    wrong = f"{(int(t['code']) + 1) % 10**6:06d}"
    for _ in range(5):
        p = Phone(c)
        for _ in range(2):
            assert c.post("/v1/transfers/claim", json={"code": wrong}, headers=p.h).status_code == 410
    new = Phone(c)
    r = c.post("/v1/transfers/claim", json={"code": t["code"]}, headers=new.h)
    assert r.status_code == 429 and r.json()["code"] == "DEV0005"
    r = c.post("/v1/invites/accept", json={"code": wrong}, headers=new.h)
    assert r.status_code == 429 and r.json()["code"] == "FAM0005"
    assert new.post("/v1/transfers/claim", {"qr": t["qr"]})["person_id"] == family["me"]


def test_wrong_codes_forgotten_after_window(family):  # noqa: ANN001
    from dana.db import session_factory
    from dana.models import Device

    mom, c = family["mom"], family["client"]
    _set("code_tries_all", "10")
    t = _code(c, mom.h)
    with session_factory()() as db:
        old = db.get(Device, Phone(c).device_id)
        old.code_fail_count, old.code_fail_since = 50, rows.now() - timedelta(minutes=11)
        db.commit()
    assert Phone(c).post("/v1/transfers/claim", {"code": t["code"]})["person_id"] == family["me"]


def test_new_phones_from_one_place_are_limited(client, monkeypatch):  # noqa: ANN001
    from dana import newcomers

    monkeypatch.setattr(newcomers, "_seen", {})
    _set("device_new_max", "5")

    def reg(where: str) -> int:
        return client.post("/v1/devices", headers={"X-Forwarded-For": where}).status_code

    # 앞쪽 값을 바꿔 보내도 맨 끝(입구가 붙인 값)으로 센다
    assert [reg(f"198.51.100.{i}, 203.0.113.7") for i in range(6)] == [201] * 5 + [429]
    assert reg("203.0.113.8") == 201
    # IPv6는 앞 64비트로 묶는다
    assert [reg(f"2001:db8:1:2::{i:x}") for i in range(1, 7)] == [201] * 5 + [429]
    # 10분이 지나면 다시
    for times in newcomers._seen.values():
        for i in range(len(times)):
            times[i] -= newcomers.WINDOW_S
    assert reg("203.0.113.7") == 201
