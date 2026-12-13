"""D-B6-05: 보호자가 그 사람 폰 설정(GM8 전체 화면 · 몸 묻기, GM7 글자 크기 · 크게 보기)을 바꾼다.

- 관리(manage) 보호자만 바꾼다. 보기만 가족 · 아이 폰은 못 바꾼다.
- text_size는 small · normal · large만. 세 칸 모두 비면(null) 그 폰의 X5 · X6 값을 따른다.
"""

from tests.test_people_sync import Phone, _child_phone, consent_all, rows_of, share_ok, up


def _ps(phone: Phone, pid: str) -> dict:
    return next(r for r in rows_of(phone.pull_all(), "person_setting") if r["person_id"] == pid)


def test_guardian_sets_other_phone_settings(family):  # noqa: ANN001
    mom, gran = family["mom"], family["gran"]
    ps = _ps(mom, gran)
    assert ps["fullscreen_alarm"] is None and ps["body_ask"] is None and ps["text_size"] is None
    change = {**ps, "fullscreen_alarm": True, "body_ask": False, "text_size": "large"}
    assert mom.push(up("person_setting", change, ps["version"]))[0]["status"] == "ok"
    ps = _ps(mom, gran)
    assert (ps["fullscreen_alarm"], ps["body_ask"], ps["text_size"]) == (True, False, "large")
    xl = {**ps, "text_size": "xlarge"}  # X6 '아주 크게'(0028)
    assert mom.push(up("person_setting", xl, ps["version"]))[0]["status"] == "ok"
    ps = _ps(mom, gran)
    assert ps["text_size"] == "xlarge"
    bad = {**ps, "text_size": "huge"}
    assert mom.push(up("person_setting", bad, ps["version"]))[0]["status"] != "ok"
    person = next(p for p in rows_of(mom.pull_all(), "person") if p["id"] == gran)
    r = mom.push(up("person", {"id": gran, "large_text": True}, person["version"]))[0]
    assert r["status"] == "ok"
    assert next(p for p in rows_of(mom.pull_all(), "person") if p["id"] == gran)["large_text"] is True


def test_view_guardian_and_child_phone_cannot(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    share_ok(mom, kid)
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "guardian_phone", "permission": "view"}, 201)
    dad = Phone(family["client"])
    dad.post("/v1/invites/accept", {"code": inv["code"], "me": {"display_name": "아빠"}})
    ps = _ps(dad, kid)
    assert dad.push(up("person_setting", {**ps, "fullscreen_alarm": True}, ps["version"]))[0]["status"] == "forbidden"
    child = _child_phone(family)
    ps = _ps(child, kid)
    for k, v in (("fullscreen_alarm", True), ("body_ask", False), ("text_size", "large")):
        assert child.push(up("person_setting", {**ps, k: v}, ps["version"]))[0]["status"] == "forbidden"
