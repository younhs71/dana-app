"""1.5: 가족 권한 바꾸기·빼기, 동의 거두기, 기록 모두 지우기(보안설계서 10장).

예시 사람: 엄마·아빠(보호자), 하늘이(아이), 할머니(폰 없음). 실명·약 이름은 쓰지 않는다.
"""

from datetime import UTC, datetime, timedelta

import pytest
import sqlalchemy as sa

from tests.test_people_sync import (
    Phone,
    _child_phone,
    add_med_and_schedule,
    consent_all,
    iso,
    join,
    nid,
    rows_of,
    share_ok,
    up,
)


def _dad(fam: dict, permission: str = "view") -> tuple[Phone, str]:
    share_ok(fam["mom"], fam["kid"])
    inv = fam["mom"].post(
        "/v1/invites", {"person_id": fam["kid"], "role": "guardian_phone", "permission": permission}, 201
    )
    dad = Phone(fam["client"])
    out = join(dad, {"code": inv["code"], "name": "아빠"})
    return dad, out["me"]


def _call(phone: Phone, method: str, path: str, body: dict | None = None):  # noqa: ANN202
    return phone.c.request(method, path, json=body, headers=phone.h)


def _db():  # noqa: ANN202
    from dana.db import session_factory

    return session_factory()()


def _link(phone: Phone, kid: str, guardian: str) -> dict:
    links = [
        r for r in rows_of(phone.pull_all(), "care_link") if r["person_id"] == kid and r["guardian_id"] == guardian
    ]
    return links[-1]


@pytest.mark.scenario("UT-SV-13")
@pytest.mark.scenario("IT-R-079N")
@pytest.mark.scenario("IT-R-080E")
def test_change_permission_and_last_manager(family):  # noqa: ANN001
    mom, kid, me = family["mom"], family["kid"], family["me"]
    consent_all(mom, kid, child=True)
    dad, dad_id = _dad(family)
    base = f"/v1/people/{kid}/guardians"

    # 보기만 → 같이 기록: 아빠도 약 목록을 쓸 수 있다
    assert _call(mom, "PUT", f"{base}/{dad_id}", {"permission": "manage"}).status_code == 204
    assert _link(mom, kid, dad_id)["permission"] == "manage"
    res = dad.push(up("med_bundle", {"id": nid(), "person_id": kid, "kind": "single", "name": "y"}))
    assert res[0]["status"] == "ok"

    # 보기만 가족이 아닌 이상, 아빠가 엄마를 보기만으로 바꿀 수도 있다(같이 기록 둘 → 하나)
    assert _call(dad, "PUT", f"{base}/{me}", {"permission": "view"}).status_code == 204
    # 마지막 같이 기록(아빠)은 보기만으로 못 바꾸고 뺄 수도 없다
    r = _call(dad, "PUT", f"{base}/{dad_id}", {"permission": "view"})
    assert r.status_code == 409 and r.json()["code"] == "FAM0007"
    r = _call(dad, "DELETE", f"{base}/{dad_id}")
    assert r.status_code == 409 and r.json()["code"] == "FAM0007"

    # 보기만 권한(이제 엄마)은 남의 권한을 못 바꾼다
    r = _call(mom, "PUT", f"{base}/{dad_id}", {"permission": "view"})
    assert r.status_code == 403
    # 없는 연결·본인 연결은 404
    r = _call(dad, "PUT", f"/v1/people/{me}/guardians/{me}", {"permission": "view"})
    assert r.status_code in (403, 404)


def test_remove_guardian_and_leave(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    add_med_and_schedule(mom, kid)
    dad, dad_id = _dad(family)
    assert kid in {p["id"] for p in rows_of(dad.pull_all(), "person")}

    # 아빠가 스스로 '그만 보기'(보기만 권한이어도 된다)
    assert _call(dad, "DELETE", f"/v1/people/{kid}/guardians/{dad_id}").status_code == 204
    got = dad.pull_all()
    gone = [r for r in rows_of(got, "care_link") if r["person_id"] == kid and r["guardian_id"] == dad_id]
    assert gone and gone[-1]["deleted_at"]  # 폰은 이 줄을 받고 하늘이 사본을 지운다
    r = dad.c.get(f"/v1/sync/pull?since=0&person_id={kid}", headers=dad.h)
    assert not [c for c in r.json()["changes"] if c["table"] == "medication"]
    # 아빠 알림 설정도 지워졌다
    from dana.schema import TABLES

    ap = TABLES["alert_pref"]
    with _db() as s:
        from dana.access import bypass

        with bypass(s):
            live = s.execute(
                sa.select(ap.c.id).where(ap.c.receiver_id == dad_id, ap.c.person_id == kid, ap.c.deleted_at.is_(None))
            ).all()
    assert live == []

    # 다시 초대하면 다시 이어지고 알림 설정도 새로 생긴다
    share_ok(mom, kid)
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "guardian_phone", "permission": "view"}, 201)
    join(dad, {"code": inv["code"]})
    assert kid in {p["id"] for p in rows_of(dad.pull_all(), "person")}


@pytest.mark.scenario("UT-SV-11")
def test_consent_withdrawal_stops_records(family):  # noqa: ANN001
    mom, kid, me = family["mom"], family["kid"], family["me"]
    consent_all(mom, kid, child=True)
    ok = mom.push(up("med_bundle", {"id": nid(), "person_id": kid, "kind": "single", "name": "x"}))
    assert ok[0]["status"] == "ok"
    now = iso(datetime.now(UTC))
    withdraw = {
        "id": nid(),
        "person_id": kid,
        "given_by": me,
        "kind": "share",
        "granted": False,
        "method": "screen_check",
        "text_version": "v1",
        "at": now,
    }
    assert mom.push(up("consent", withdraw))[0]["status"] == "ok"
    res = mom.push(up("med_bundle", {"id": nid(), "person_id": kid, "kind": "single", "name": "y"}))
    assert res[0]["status"] == "forbidden" and res[0]["message"] == "consent_required"
    # 동의는 고치거나 지울 수 없다(거두기는 새 줄)
    res = mom.push(up("consent", withdraw, base=1, op="delete"))
    assert res[0]["status"] == "forbidden"
    # 다시 동의하면 다시 받는다
    consent_all(mom, kid, child=True)
    res = mom.push(up("med_bundle", {"id": nid(), "person_id": kid, "kind": "single", "name": "z"}))
    assert res[0]["status"] == "ok"


@pytest.mark.scenario("UT-SV-12")
@pytest.mark.scenario("IT-S-007E")
def test_erase_child_hides_now_and_purges_later(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    add_med_and_schedule(mom, kid)
    child = _child_phone(family)
    dad, _ = _dad(family)

    r = _call(dad, "POST", f"/v1/people/{kid}/erase", {"confirm": True})
    assert r.status_code == 403  # 보기만은 못 지운다
    r = _call(mom, "POST", f"/v1/people/{kid}/erase", {"confirm": False})
    assert r.status_code == 422  # 화면 확인 표시가 있어야
    r = _call(mom, "POST", f"/v1/people/{kid}/erase", {"confirm": True})
    assert r.status_code == 200, r.text
    after = datetime.fromisoformat(r.json()["erase_after"].replace("Z", "+00:00"))
    assert timedelta(days=29) < after - datetime.now(UTC) <= timedelta(days=30)

    # 바로 아무도 못 본다: 아이 폰은 폐기, 아빠·엄마는 연결이 지워진 줄을 받는다
    assert child.c.get("/v1/me", headers=child.h).status_code == 401
    links = [r for r in rows_of(dad.pull_all(), "care_link") if r["person_id"] == kid]
    assert links and all(x["deleted_at"] for x in links)
    r = mom.c.get(f"/v1/sync/pull?since=0&person_id={kid}", headers=mom.h)
    assert not [c for c in r.json()["changes"] if c["table"] == "medication"]
    res = mom.push(up("med_bundle", {"id": nid(), "person_id": kid, "kind": "single", "name": "y"}))
    assert res[0]["status"] == "forbidden"

    # 30일이 안 됐으면 그대로, 지나면 기록과 키를 지운다
    from dana import erase
    from dana.access import bypass
    from dana.schema import TABLES

    with _db() as s, bypass(s):
        assert erase.purge(s, datetime.now(UTC) + timedelta(days=29)) == 0
        assert erase.purge(s, datetime.now(UTC) + timedelta(days=31)) == 1
        s.commit()
    with _db() as s, bypass(s):
        for name in ("medication", "dose_schedule", "chat_room", "life_time", "consent", "person_key"):
            t = TABLES[name]
            assert s.execute(sa.select(sa.func.count()).select_from(t).where(t.c.person_id == kid)).scalar() == 0, name
        p = TABLES["person"]
        tomb = s.execute(sa.select(p).where(p.c.id == kid)).first()
        assert tomb is not None and tomb.deleted_at is not None and tomb.birth_year is None
        # 다시 돌려도 더 할 일이 없다
        assert erase.purge(s, datetime.now(UTC) + timedelta(days=60)) == 0
    # 할머니·엄마 기록은 그대로
    assert family["gran"] in {p["id"] for p in rows_of(mom.pull_all(), "person")}


def test_erase_rules(family, client):  # noqa: ANN001
    mom, me, gran = family["mom"], family["me"], family["gran"]
    # 엄마가 혼자 챙기는 사람(하늘이·할머니)이 있으면 엄마 자신은 못 지운다
    r = _call(mom, "POST", f"/v1/people/{me}/erase", {"confirm": True})
    assert r.status_code == 409 and r.json()["code"] == "FAM0008"
    # 스스로 폰을 쓰는 어른은 본인만 지운다: 아빠(본인 폰)를 엄마가 지울 수는 없다
    dad, dad_id = _dad(family, "manage")
    r = _call(mom, "POST", f"/v1/people/{dad_id}/erase", {"confirm": True})
    assert r.status_code == 403
    # 폰 없는 할머니·하늘이를 지우면 엄마도 지울 수 있다
    assert _call(mom, "POST", f"/v1/people/{gran}/erase", {"confirm": True}).status_code == 200
    # 하늘이는 아빠도 같이 기록하므로, 하늘이를 남겨도 엄마는 이제 지울 수 있다
    r = _call(mom, "POST", f"/v1/people/{me}/erase", {"confirm": True})
    assert r.status_code == 200, r.text
    assert mom.c.get("/v1/me", headers=mom.h).status_code == 401  # 이 폰 토큰도 폐기
    assert family["kid"] in {p["id"] for p in rows_of(dad.pull_all(), "person")}
    # 새 기기로 다시 시작할 수 있다
    again = Phone(client)
    again.post("/v1/me/person", {"display_name": "엄마"}, 201)


def test_phone_kind_and_deleted_stay_with_server(family):  # noqa: ANN001
    """폰 종류와 지운 때는 동기화로 바뀌지 않고, 같이 온 다른 칸은 그대로 저장된다"""
    from dana.access import bypass
    from dana.schema import TABLES

    mom, gran = family["mom"], family["gran"]
    p = TABLES["person"]
    with _db() as s, bypass(s):
        assert s.execute(sa.update(p).where(p.c.id == gran).values(phone_kind="own")).rowcount == 1
        s.commit()
    row = next(r for r in rows_of(mom.pull_all(), "person") if r["id"] == gran)
    change = {"id": gran, "phone_kind": "none", "deleted_at": iso(datetime.now(UTC)), "large_text": True}
    assert mom.push(up("person", change, row["version"]))[0]["status"] == "ok"
    row = next(r for r in rows_of(mom.pull_all(), "person") if r["id"] == gran)
    assert (row["phone_kind"], row["deleted_at"], row["large_text"]) == ("own", None, True)
    assert _call(mom, "POST", f"/v1/people/{gran}/erase", {"confirm": True}).status_code == 403
