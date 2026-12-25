"""관리자 ⑪ 코드 · 설정값 한글 메타 · 등록 · 수정 · 숨기기(희성님 12/20 10:55 카드 '앱 값은 잠그고 예약 등록').

시험 ID: AT-ADM-N11-04~10. 실사용 시험 중이라 지우기는 없고 숨기기(enabled=false)만.
"""

from tests.test_admin_a0 import HOST, get, token
from tests.test_admin_a1 import post


def put(c, path, body):
    return c.put(path, json=body, headers={"host": HOST, "Cf-Access-Jwt-Assertion": token()})


def _group(c, grp):
    return next(g for g in get(c, "/admin/api/config", token()).json()["codes"] if g["group"] == grp)


def test_every_code_has_korean_meta():
    """AT-ADM-N11-04: ENUMS의 모든 그룹 · 값에 한글 기본 메타가 있다(새 값이 생기면 이 시험이 알려 줌)"""
    from dana import code_meta
    from dana.schema_spec import ENUMS

    for (t, c), vals in ENUMS.items():
        g = f"{t}.{c}"
        assert g in code_meta.GROUP_META, g
        for v in vals:
            assert code_meta.default_value(g, v)[0], (g, v)


def test_config_shows_korean_meta(admin):
    """AT-ADM-N11-05: 코드 · 설정 줄에 한글 이름 · 설명 · 쓰이는 곳, 서버 값 줄에는 고칠 숫자 칸"""
    c, _ = admin
    j = get(c, "/admin/api/config", token()).json()
    st = next(g for g in j["codes"] if g["group"] == "dose_occurrence.status")
    assert st["name"] == "복용 기록 · 상태" and st["used_in"]
    assert [(v["code"], v["name"], v["state"]) for v in st["values"]][0] == ("taken", "먹었어요", "system")
    inv = next(s for s in j["settings"] if s["key"] == "invite")
    assert inv["description"] and {f["key"] for f in inv["fields"]} == {"invite_link_days", "invite_code_minutes"}
    assert next(s for s in j["settings"] if s["key"] == "quiet")["fields"] == []


def test_system_code_meta_needs_confirm(admin):
    """AT-ADM-N11-06: 앱이 쓰는 값은 메타만 고치고, 저장 전 확인(ADM0081) · 감사"""
    c, _ = admin
    path = "/admin/api/config/codes/dose_occurrence.status/taken"
    body = {"name_ko": "먹음", "description": "약을 먹었다고 답함", "reason": "용어 맞춤"}
    r = put(c, path, body)
    assert r.status_code == 409 and r.json()["code"] == "ADM0081"
    assert r.json()["before"] == "먹었어요" and r.json()["after"] == "먹음"
    r = put(c, path, {**body, "confirm": True})
    assert r.status_code == 200, r.text
    taken = _group(c, "dose_occurrence.status")["values"][0]
    assert taken["name"] == "먹음" and taken["description"] == "약을 먹었다고 답함" and taken["edited_by"] == "운영자 A"
    # 앱이 쓰는 값은 숨길 수 없음
    r = post(c, "/admin/api/config/codes/dose_occurrence.status/taken/hide", {"reason": "x"})
    assert r.status_code == 409 and r.json()["code"] == "ADM0085"
    a = get(c, "/admin/api/audit?action=code_meta_set", token()).json()["items"][0]
    assert a["action_word"] == "코드 메타 고침(code_meta_set)" and a["target"] == "dose_occurrence.status:taken"
    # 그룹 메타는 확인 없이
    r = put(c, "/admin/api/config/codes/dose_occurrence.status", {"name_ko": "복용 상태", "reason": "짧게"})
    assert r.status_code == 200 and _group(c, "dose_occurrence.status")["name"] == "복용 상태"


def test_reserved_code_add_hide_show(admin):
    """AT-ADM-N11-07~08: 새 값은 '예약' 등록 → 숨기기(지우지 않음) → 다시 씀. DB 제약 · 앱은 그대로"""
    c, _ = admin
    base = "/admin/api/config/codes/health_log.kind"
    assert post(c, base, {"code": "1bad", "name_ko": "x"}).json()["code"] == "ADM0083"
    assert post(c, base, {"code": "water", "name_ko": "물"}).json()["code"] == "ADM0084"
    assert post(c, "/admin/api/config/codes/no.such", {"code": "a", "name_ko": "a"}).status_code == 404
    r = post(c, base, {"code": "mood", "name_ko": "기분", "description": "기분 기록(개발 예정)", "reason": "요청"})
    assert r.status_code == 200, r.text
    assert post(c, base, {"code": "mood", "name_ko": "기분"}).json()["code"] == "ADM0084"
    mood = next(v for v in _group(c, "health_log.kind")["values"] if v["code"] == "mood")
    assert mood["state"] == "reserved" and mood["name"] == "기분"
    # 예약 값 메타는 확인 없이 고침
    assert put(c, f"{base}/mood", {"name_ko": "기분 점수", "reason": "이름"}).status_code == 200
    assert post(c, f"{base}/mood/hide", {"reason": "보류"}).status_code == 200
    mood = next(v for v in _group(c, "health_log.kind")["values"] if v["code"] == "mood")
    assert mood["state"] == "hidden" and mood["name"] == "기분 점수"
    assert post(c, f"{base}/mood/show", {"reason": "다시"}).status_code == 200
    assert next(v for v in _group(c, "health_log.kind")["values"] if v["code"] == "mood")["state"] == "reserved"
    words = {i["action_word"] for i in get(c, "/admin/api/audit", token()).json()["items"]}
    assert {"코드 예약 등록(code_add)", "코드 숨김(code_hide)", "코드 다시 씀(code_show)"} <= words
    # DB 제약은 그대로(ENUMS 안 바뀜)
    from dana.schema_spec import ENUMS

    assert "mood" not in ENUMS[("health_log", "kind")]


def test_server_setting_change_needs_confirm_and_applies(admin):
    """AT-ADM-N11-09~10: 서버 숫자는 범위 · 저장 전 확인 · 감사, 저장하면 가입 · 옮기기에 바로 쓰임"""
    c, _ = admin
    path = "/admin/api/config/settings/invite"
    meta = {"name_ko": "초대 링크 · 코드", "description": "초대가 열려 있는 시간"}
    r = put(c, path, {**meta, "values": {"invite_link_days": 99}})
    assert r.status_code == 422 and r.json()["code"] == "ADM0086"
    assert put(c, path, {**meta, "values": {"transfer_hours": 5}}).status_code == 404
    r = put(c, path, {**meta, "values": {"invite_link_days": 3}, "reason": "시험"})
    assert r.status_code == 409 and r.json()["code"] == "ADM0081"
    assert r.json()["changes"] == [
        {"key": "invite_link_days", "label": "초대 링크 유효", "unit": "일", "before": 7, "after": 3}
    ]
    r = put(c, path, {**meta, "values": {"invite_link_days": 3}, "reason": "시험", "confirm": True})
    assert r.status_code == 200, r.text
    inv = next(s for s in r.json()["settings"] if s["key"] == "invite")
    assert "링크 3일" in inv["value"] and inv["description"] == "초대가 열려 있는 시간"
    from dana import db, people, transfers

    with db.session_factory()() as s:
        assert people.link_days(s) == 3 and people.code_minutes(s) == 10 and transfers.hours(s) == 24
    a = get(c, "/admin/api/audit?action=setting_set", token()).json()["items"][0]
    assert a["target"] == "invite 초대 링크 유효 7→3일"
    # 메타만 바꾸면 확인 없이(숫자 그대로)
    r = put(c, "/admin/api/config/settings/quiet", {"name_ko": "조용한 시간", "used_in": "앱 2.4 · S7"})
    assert r.status_code == 200
    q = next(s for s in r.json()["settings"] if s["key"] == "quiet")
    assert q["name"] == "조용한 시간" and q["where"] == "앱 2.4 · S7"
