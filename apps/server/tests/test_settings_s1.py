"""설정값 전환 S1(아키텍처 P-6, 희성님 12/20): 문구 속 숫자는 설정값 자리표시자로 쓰고, 값을 바꾸면 문구가 따라간다.

기본값일 때 문구는 지금까지와 같다(7일 · 10분 · 24시간 · 30분)."""

from dana import errors, knobs

from .test_settings_s0 import _put


def test_fill_defaults_and_unknown_hole():
    assert knobs.fill(None, "링크 {invite_days}일 · 코드 {code_minutes}분") == "링크 7일 · 코드 10분"
    assert knobs.fill(None, "{where}는 {nope}") == "{where}는 {nope}"  # 모르는 자리표시자는 그대로


def test_error_text_follows_value(client):
    from dana.db import session_factory

    assert errors.fail(errors.TRANSFER_LOCKED).message.endswith("10분 뒤에 다시")
    assert "24시간" in errors.fail(errors.TRANSFER_NOT_FOUND).message
    _put(client, "invite_code_minutes", "20")
    _put(client, "transfer_hours", "48")
    with session_factory()() as db:
        assert errors.fail(errors.INVITE_LOCKED, db=db).message.endswith("20분 뒤에 다시")
        assert "48시간" in errors.fail(errors.TRANSFER_NOT_FOUND, db=db).message


def test_invite_gone_page_follows_value(client):
    r = client.get("/i/없는초대")
    assert r.status_code == 200 and "기한(7일)" in r.text
    _put(client, "invite_link_days", "14")
    assert "기한(14일)" in client.get("/i/없는초대").text


def test_family_transfer_minutes_is_a_setting():
    k = knobs.KNOBS["family_transfer_minutes"]
    assert (k.default, k.lo, k.hi) == (10, 5, 60)
    assert "family_minutes" in knobs.PLACEHOLDERS
    assert knobs.fill(None, "{family_minutes}분") == "10분"


def test_every_placeholder_points_to_a_registry_key():
    for name, key in knobs.PLACEHOLDERS.items():
        assert key in knobs.KNOBS and not knobs.KNOBS[key].is_list, name
