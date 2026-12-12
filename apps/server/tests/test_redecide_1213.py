"""희성님 재결정(12/13 07:37): C-1 X7c 내 캐릭터 · C-2 보호자마다 응원 문구 · B-5 부르는 말 필수.

- care_link.face: 보호자는 자기 관계 줄의 face만 고친다(보기만 가족도). 남의 줄 · 다른 칸은 못 고친다.
- phrase(cheer).guardian_id: 서버가 쓴 사람으로 채운다. 다른 보호자의 응원 문구는 못 고친다.
- POST /v1/people guardian_name: 더한 사람이 나를 부르는 말을 관계 줄에 그대로 둔다.
"""

from datetime import date

from tests.test_people_sync import Phone, consent_all, nid, rows_of, share_ok, up


def _link(phone: Phone, person: str, guardian: str) -> dict:
    return next(
        r
        for r in rows_of(phone.pull_all(), "care_link")
        if r["person_id"] == person and r["guardian_id"] == guardian
    )


def _dad(family) -> tuple[Phone, str]:  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    share_ok(mom, kid)
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "guardian_phone", "permission": "view"}, 201)
    dad = Phone(family["client"])
    out = dad.post("/v1/invites/accept", {"code": inv["code"], "me": {"display_name": "아빠"}})
    return dad, out["me"]


def test_face_only_own_link(family):  # noqa: ANN001
    mom, kid, me = family["mom"], family["kid"], family["me"]
    link = _link(mom, kid, me)
    assert link["face"] is None
    r = mom.push(up("care_link", {"id": link["id"], "face": "frog"}, link["version"]))[0]
    assert r["status"] == "ok", r
    link = _link(mom, kid, me)
    assert link["face"] == "frog"
    # 다른 칸은 여전히 못 고친다
    r = mom.push(up("care_link", {"id": link["id"], "permission": "view"}, link["version"]))[0]
    assert r["status"] == "forbidden"
    # 없는 얼굴
    r = mom.push(up("care_link", {"id": link["id"], "face": "dragon"}, link["version"]))[0]
    assert r["status"] != "ok"
    # 보기만 아빠도 자기 얼굴은 고르지만, 엄마 줄은 못 고친다
    dad, dad_id = _dad(family)
    mine = _link(dad, kid, dad_id)
    assert dad.push(up("care_link", {"id": mine["id"], "face": "cat"}, mine["version"]))[0]["status"] == "ok"
    moms = _link(dad, kid, me)
    assert dad.push(up("care_link", {"id": moms["id"], "face": "cat"}, moms["version"]))[0]["status"] == "forbidden"


def test_cheer_phrases_per_guardian(family):  # noqa: ANN001
    mom, kid, me = family["mom"], family["kid"], family["me"]
    pid = nid()
    row = {"id": pid, "person_id": kid, "kind": "cheer", "text": "엄마가 금방 갈게", "sort_order": 0}
    assert mom.push(up("phrase", row))[0]["status"] == "ok"
    got = next(r for r in rows_of(mom.pull_all(), "phrase") if r["id"] == pid)
    assert got["guardian_id"] == me
    # 아빠를 같이 기록(manage)으로 이어도 엄마 문구는 못 고친다
    consent_all(mom, kid, child=True)
    share_ok(mom, kid)
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "guardian_phone", "permission": "manage"}, 201)
    dad = Phone(family["client"])
    dad_id = dad.post("/v1/invites/accept", {"code": inv["code"], "me": {"display_name": "아빠"}})["me"]
    r = dad.push(up("phrase", {"id": pid, "text": "아빠가 금방 갈게"}, got["version"]))[0]
    assert r["status"] == "forbidden"
    # 아빠 문구는 아빠 것
    did = nid()
    drow = {"id": did, "person_id": kid, "kind": "cheer", "text": "아빠가 금방 갈게", "sort_order": 0}
    assert dad.push(up("phrase", drow))[0]["status"] == "ok"
    got = next(r for r in rows_of(dad.pull_all(), "phrase") if r["id"] == did)
    assert got["guardian_id"] == dad_id
    # 엄마는 자기 문구를 고칠 수 있고, 주인은 바꾸지 못한다
    mrow = next(r for r in rows_of(mom.pull_all(), "phrase") if r["id"] == pid)
    r = mom.push(up("phrase", {"id": pid, "guardian_id": dad_id}, mrow["version"]))[0]
    assert r["status"] == "invalid"
    r = mom.push(up("phrase", {"id": pid, "text": "사랑해"}, mrow["version"]))[0]
    assert r["status"] == "ok"


def test_add_person_with_calling_name(family):  # noqa: ANN001
    mom, me = family["mom"], family["me"]
    body = {
        "display_name": "둘째",
        "birth_year": date.today().year - 6,
        "relation": "child",
        "phone_kind": "child",
        "guardian_name": " 엄마 ",
    }
    pid = mom.post("/v1/people", body, 201)["person_id"]
    assert _link(mom, pid, me)["guardian_name"] == "엄마"
    # 빈 부르는 말은 받지 않는다(필수)
    mom.post("/v1/people", {**body, "guardian_name": ""}, 422)
