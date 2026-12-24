"""환자-보호자 쌍(방 구조 · 보호자 역할 설계 v4.1 0장 R-01 · R-02 · R-03 · R-08, 희성님 12/19 21:30 확정).

예시 사람: 하늘이(환자 · 본인 폰), 엄마 · 아빠(보호자 폰). 실명 · 약 이름은 쓰지 않는다.
"""

from datetime import UTC, datetime

import pytest

from tests.test_people_sync import Phone, add_med_and_schedule, consent_all, iso, nid, rows_of, share_ok, up


def _patient(client, *, agree: bool = True) -> tuple[Phone, str]:  # noqa: ANN001
    """인트로를 마친 환자 폰. agree=False는 '혼자만 볼게요'(가족과 나누기 동의 거절)"""
    p = Phone(client)
    me = p.post("/v1/me/person", {"display_name": "하늘이", "birth_year": 1990}, 201)["person_id"]
    if agree:
        consent_all(p, me)
    else:
        rows = [
            up(
                "consent",
                {
                    "id": nid(),
                    "person_id": me,
                    "given_by": me,
                    "kind": k,
                    "granted": False,
                    "method": "screen_check",
                    "text_version": "v1",
                    "at": "2026-12-19T00:00:00Z",
                },
            )
            for k in ("share", "sensitive", "overseas")
        ]
        assert all(r["status"] == "ok" for r in p.push(*rows))
    return p, me


def _invite(patient: Phone, me: str, relation: str | None = "엄마") -> dict:
    share_ok(patient, me)
    return patient.post(
        "/v1/invites", {"person_id": me, "role": "guardian_phone", **({"relation": relation} if relation else {})}, 201
    )


@pytest.mark.scenario("PG-01")
def test_pg01_link_then_same_room_same_meds(client):  # noqa: ANN001
    """PG-01 · R-03 · R-06: 환자 먼저 → 보호자 초대(링크) → 둘이 같은 약, 보호자 이름 '엄마(서연)' 재료가 환자 폰에"""
    pat, me = _patient(client)
    add_med_and_schedule(pat, me)
    inv = _invite(pat, me)
    mom = Phone(client)
    out = mom.post("/v1/invites/accept", {"link_token": inv["link_token"]})
    assert out["role"] == "guardian_phone" and out["relation"] == "엄마"
    gid = out["me"]
    # 이름은 이어진 뒤 OGM에서: 처음 이름은 초대의 관계
    got = mom.pull_all()
    meds = rows_of(got, "medication")
    assert [m["person_id"] for m in meds] == [me]
    link = next(c for c in rows_of(got, "care_link") if c["guardian_id"] == gid)
    assert link["guardian_name"] == "엄마"
    # OGM: 보호자가 자기 이름(사람 줄)과 관계(자기 챙김 관계)를 고친다
    mine = next(p for p in rows_of(got, "person") if p["id"] == gid)
    res = mom.push(
        up("person", {"id": gid, "display_name": "서연"}, mine["version"]),
        up("care_link", {"id": link["id"], "guardian_name": "엄마"}, link["version"]),
    )
    assert [r["status"] for r in res] == ["ok", "ok"], res
    # 환자 폰: 보호자 사람 줄(이름)과 관계가 내려온다 → X3 '엄마(서연)'
    seen = pat.pull_all()
    names = {p["id"]: p["display_name"] for p in rows_of(seen, "person")}
    assert names.get(gid) == "서연"
    assert any(c["guardian_id"] == gid and c["guardian_name"] == "엄마" for c in rows_of(seen, "care_link"))


@pytest.mark.scenario("PG-05")
def test_pg05_role_fixed_phones_are_not_linked(client):  # noqa: ANN001
    """R-02: 이어진 보호자 폰 · 환자 폰은 다른 초대로 잇지 않는다(안내만)"""
    pat, me = _patient(client)
    mom = Phone(client)
    mom.post("/v1/invites/accept", {"link_token": _invite(pat, me)["link_token"]})
    other, other_me = _patient(client)
    inv2 = _invite(other, other_me)
    r = mom.c.post("/v1/invites/accept", json={"link_token": inv2["link_token"]}, headers=mom.h)
    assert r.status_code == 409 and r.json()["code"] == "FAM0011" and r.json()["role"] == "보호자"
    # 환자 폰이 보호자 초대를 열어도 같다
    r = pat.c.post("/v1/invites/accept", json={"link_token": inv2["link_token"]}, headers=pat.h)
    assert r.status_code == 409 and r.json()["code"] == "FAM0011" and r.json()["role"] == "환자"
    # 초대는 그대로 열려 있어 맞는 폰이 쓸 수 있다
    dad = Phone(client)
    assert dad.post("/v1/invites/accept", {"link_token": inv2["link_token"]})["role"] == "guardian_phone"


@pytest.mark.scenario("PG-05")
def test_d695_01_same_patient_second_invite_keeps_relation(client):  # noqa: ANN001
    """D-695-01 · R-02: 엄마로 이어진 보호자 폰이 같은 환자의 두 번째 초대(아빠)를 열면 안내만, 관계는 엄마 그대로"""
    pat, me = _patient(client)
    mom = Phone(client)
    gid = mom.post("/v1/invites/accept", {"link_token": _invite(pat, me, "엄마")["link_token"]})["me"]
    inv2 = _invite(pat, me, "아빠")
    for body in ({"link_token": inv2["link_token"]}, {"code": inv2["code"]}):
        r = mom.c.post("/v1/invites/accept", json=body, headers=mom.h)
        assert r.status_code == 409 and r.json()["code"] == "FAM0011" and r.json()["role"] == "보호자"
    link = next(c for c in rows_of(pat.pull_all(), "care_link") if c["guardian_id"] == gid)
    assert link["guardian_name"] == "엄마"
    # 두 번째 초대는 그대로 열려 있어 새 보호자 폰은 쓸 수 있다(보호자 1 : 환자 1, 환자는 보호자 여럿)
    dad = Phone(client)
    assert dad.post("/v1/invites/accept", {"link_token": inv2["link_token"]})["relation"] == "아빠"


@pytest.mark.scenario("PG-03")
def test_pg03_patient_phone_joins_virtual_patient(client):  # noqa: ANN001
    """D-695-02 · PG-03: 보호자만 가입(가상 환자 · 약) → 환자 폰이 6자리 코드로 합류 → 같은 사람 · 방 · 약을 받는다"""
    mom = Phone(client)
    gid = mom.post("/v1/me/person", {"display_name": "엄마"}, 201)["person_id"]
    pid = mom.post("/v1/people", {"display_name": "하늘이", "relation": "parent", "guardian_name": "엄마"}, 201)[
        "person_id"
    ]
    consent_all(mom, pid)
    add_med_and_schedule(mom, pid)
    rooms = {r["id"] for r in rows_of(mom.pull_all(), "chat_room") if r["person_id"] == pid}
    inv = mom.post("/v1/invites", {"person_id": pid, "role": "patient_phone"}, 201)
    phone = Phone(client)
    out = phone.post("/v1/invites/accept", {"code": inv["code"]})
    assert out["me"] == pid and out["role"] == "patient_phone"
    assert phone.c.get("/v1/me", headers=phone.h).json()["person_id"] == pid
    got = phone.pull_all()
    assert [m["person_id"] for m in rows_of(got, "medication")] == [pid]
    assert {r["id"] for r in rows_of(got, "chat_room") if r["person_id"] == pid} == rooms
    # 환자 폰은 보호자 줄(relation self)도 받지만 보호자의 자기 관계(X→X)는 받지 않는다 → 화면이 '나'를 환자로 고른다
    people = {p["id"]: p["relation"] for p in rows_of(got, "person")}
    assert people == {pid: "parent", gid: "self"}
    assert not any(c["guardian_id"] == gid and c["person_id"] == gid for c in rows_of(got, "care_link"))
    # 다시 받아도(다시 켬) 같다
    assert [m["person_id"] for m in rows_of(phone.pull_all(), "medication")] == [pid]


def test_r02_guardian_cannot_add_second_person(client):  # noqa: ANN001
    """R-02: 보호자만 가입(가상 환자 1명) 뒤 두 번째 사람은 못 만든다 · 환자 폰은 챙길 사람을 못 만든다"""
    mom = Phone(client)
    mom.post("/v1/me/person", {"display_name": "보호자"}, 201)
    mom.post("/v1/people", {"display_name": "하늘이", "relation": "child", "guardian_name": "엄마"}, 201)
    r = mom.c.post("/v1/people", json={"display_name": "둘째", "relation": "child"}, headers=mom.h)
    assert r.status_code == 409 and r.json()["code"] == "FAM0011"
    pat, _ = _patient(client)
    r = pat.c.post("/v1/people", json={"display_name": "엄마", "relation": "parent"}, headers=pat.h)
    assert r.status_code == 409 and r.json()["role"] == "환자"


def test_r01_guardian_own_records_rejected(client):  # noqa: ANN001
    """R-01: 보호자 폰에는 보호자 본인의 환자 자리가 없다 — 본인 약은 서버가 받지 않는다"""
    pat, me = _patient(client)
    mom = Phone(client)
    gid = mom.post("/v1/invites/accept", {"link_token": _invite(pat, me)["link_token"]})["me"]
    res = mom.push(up("med_bundle", {"id": nid(), "person_id": gid, "kind": "single", "name": "x"}))
    assert res[0]["status"] == "forbidden" and res[0]["message"] == "guardian_self"
    # 환자 약은 대신 적을 수 있다(대신 적기 켬)
    add_med_and_schedule(mom, me)


@pytest.mark.scenario("PG-06")
def test_pg06_alone_then_invite_needs_one_consent(client):  # noqa: ANN001
    """R-08: '혼자만 볼게요'(거절)면 ④만으로는 초대가 안 만들어지고, 같은 동의 줄을 '동의함'으로 바꾸면 된다.
    거절 동안 올린 약은 '동의 없음'으로 거절되고(폰이 보관), 동의 뒤 다시 올리면 받는다"""
    pat, me = _patient(client, agree=False)
    held = pat.push(up("med_bundle", {"id": (b := nid()), "person_id": me, "kind": "single", "name": "x"}))
    assert held[0] == {"table": "med_bundle", "id": b, "status": "forbidden", "message": "consent_required"}
    share_ok(pat, me, with_share=False)  # ④만(같이 보기 거절 그대로)
    r = pat.c.post("/v1/invites", json={"person_id": me, "role": "guardian_phone"}, headers=pat.h)
    assert r.status_code == 409 and r.json()["code"] == "FAM0010"
    consent_all(pat, me)  # ④ 체크 = 가족과 나누기 동의(앱 agreeToShare)
    again = pat.push(up("med_bundle", {"id": b, "person_id": me, "kind": "single", "name": "x"}))
    assert again[0]["status"] == "ok"
    inv = _invite(pat, me)
    mom = Phone(client)
    mom.post("/v1/invites/accept", {"link_token": inv["link_token"]})
    assert [x["id"] for x in rows_of(mom.pull_all(), "med_bundle")] == [b]


def test_r08_accept_needs_patient_consent(client):  # noqa: ANN001
    """R-08: 초대를 만든 뒤 환자가 동의를 거두면 수락(연결)도 안 된다 — 동의 없이 연결만 되는 길 없음"""
    pat, me = _patient(client)
    inv = _invite(pat, me)
    withdraw = up(
        "consent",
        {
            "id": nid(),
            "person_id": me,
            "given_by": me,
            "kind": "share",
            "granted": False,
            "method": "screen_check",
            "text_version": "v1",
            "at": iso(datetime.now(UTC)),
        },
    )
    assert pat.push(withdraw)[0]["status"] == "ok"
    mom = Phone(client)
    r = mom.c.post("/v1/invites/accept", json={"link_token": inv["link_token"]}, headers=mom.h)
    assert r.status_code == 409 and r.json()["code"] == "FAM0010"


def _reconsent(phone: Phone, me: str) -> None:
    """공지의 '새 문구 동의'(X14c): 앱이 보는 사람 자신에게 sensitive · overseas 줄만 올린다"""
    rows = [
        up(
            "consent",
            {
                "id": nid(),
                "person_id": me,
                "given_by": me,
                "kind": k,
                "granted": True,
                "method": "screen_check",
                "text_version": "v2",
                "at": iso(datetime.now(UTC)),
            },
        )
        for k in ("sensitive", "overseas")
    ]
    assert all(r["status"] == "ok" for r in phone.push(*rows))


@pytest.mark.scenario("PG-05")
def test_c4_guardian_reconsent_then_relink(client):  # noqa: ANN001
    """원인표 C4: 새 문구에 동의한 보호자가 '그만 보기' 뒤 새 초대를 받아도 '환자' 폰으로 거절하지 않는다"""
    old, old_me = _patient(client)
    mom = Phone(client)
    gid = mom.post("/v1/invites/accept", {"link_token": _invite(old, old_me)["link_token"]})["me"]
    _reconsent(mom, gid)
    r = mom.c.delete(f"/v1/people/{old_me}/guardians/{gid}", headers=mom.h)
    assert r.status_code == 204, r.text
    new, new_me = _patient(client)
    out = mom.post("/v1/invites/accept", {"link_token": _invite(new, new_me)["link_token"]})
    assert out["role"] == "guardian_phone" and out["me"] == gid


@pytest.mark.scenario("PG-05")
def test_c4_guardian_only_reconsent_keeps_guardian_paths(client):  # noqa: ANN001
    """원인표 C4: 아직 아무도 챙기지 않는 보호자 폰은 새 문구에 동의해도 챙길 사람을 더할 수 있다"""
    mom = Phone(client)
    gid = mom.post("/v1/me/person", {"display_name": "보호자"}, 201)["person_id"]
    _reconsent(mom, gid)
    mom.post("/v1/people", {"display_name": "하늘이", "relation": "child", "guardian_name": "엄마"}, 201)


@pytest.mark.scenario("PG-05")
@pytest.mark.parametrize("agree", [True, False])
def test_c4_patient_stays_patient(client, agree):  # noqa: ANN001
    """R-02 회귀: 혼자 쓰는 환자('혼자만 볼게요' 포함)는 약이 없어도, 새 문구에 동의해도 환자 폰이다"""
    pat, me = _patient(client, agree=agree)
    _reconsent(pat, me)
    other, other_me = _patient(client)
    inv = _invite(other, other_me)
    r = pat.c.post("/v1/invites/accept", json={"link_token": inv["link_token"]}, headers=pat.h)
    assert r.status_code == 409 and r.json()["code"] == "FAM0011" and r.json()["role"] == "환자"
