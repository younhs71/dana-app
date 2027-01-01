"""설정값 전환 S2(아키텍처 P-6, 희성님 12/20 '추천대로'): 동의서·보관·한도 숫자를 설정값으로.

- 기본값일 때 동의 문구·판·동작은 지금과 같다
- 동의서 속 기간 숫자(erase_days · push_ttl_min)가 바뀔 때만 약관 판이 올라가고 다시 동의를 받는다
- 지우기 기간을 줄여도 이미 지운 사람의 기록을 앞당겨 지우지 않는다(실사용 데이터 보호)
"""

from datetime import UTC, datetime, timedelta

from dana import errors, knobs

from .test_settings_s0 import _put


def test_privacy_doc_default_unchanged(client):
    d = client.get("/v1/docs/privacy").json()
    assert "30일 동안 가려 두었다가" in d["body"] and "1년" in d["body"]
    assert d["version"] == "0.1-draft" and d["reconsent_required"] is False
    assert knobs.consent_suffix(None) == ""


def test_changed_period_raises_doc_version(client):
    _put(client, "erase_days", "14")
    d = client.get("/v1/docs/privacy").json()
    assert "14일 동안 가려 두었다가" in d["body"] and "{" not in d["body"]
    assert d["version"] == "0.1-draft-e14" and d["reconsent_required"] is True
    assert client.get("/v1/docs/terms").json()["version"] == "0.1-draft"  # 약관(이용)은 숫자가 없어 그대로
    _put(client, "push_ttl_min", "30")
    assert client.get("/v1/docs/privacy").json()["version"] == "0.1-draft-e14-p30"


def test_shorter_erase_days_never_pulls_in_old_erasures(family, client):  # noqa: ANN001
    """지우기 기간을 7일로 줄여도, 줄이기 전에 지운 사람은 (그때 동의서가 약속한) 30일을 기다린다"""
    from dana import erase
    from dana.access import bypass
    from dana.db import session_factory
    from dana.models import AdminSetting
    from tests.test_family_erase import _call
    from tests.test_people_sync import add_med_and_schedule, consent_all

    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    add_med_and_schedule(mom, kid)
    assert _call(mom, "POST", f"/v1/people/{kid}/erase", {"confirm": True}).status_code == 200
    _put(client, "erase_days", "7")
    with session_factory()() as s:  # 값을 바꾼 때는 사람을 지운 뒤
        s.get(AdminSetting, "erase_days").updated_at = datetime.now(UTC) + timedelta(minutes=1)
        s.commit()
    with session_factory()() as s, bypass(s):
        assert erase.purge(s, datetime.now(UTC) + timedelta(days=10)) == 0  # 7일 지났어도 아직
        assert erase.purge(s, datetime.now(UTC) + timedelta(days=31)) == 1
        s.commit()


def test_error_text_follows_support_limits(client):
    from dana.db import session_factory

    assert "3장까지, 한 장 2MB" in errors.fail(errors.SUPPORT_PHOTO).message
    _put(client, "support_photo_max", "5")
    _put(client, "support_photo_mb", "4")
    with session_factory()() as db:
        m = errors.fail(errors.SUPPORT_PHOTO, db=db).message
        assert "5장까지, 한 장 4MB" in m
        assert "1000자" in errors.fail(errors.SUPPORT_BODY).message


def test_push_ttl_follows_value(client):
    from dana import push

    push._TTL = None
    assert push.ttl_min() == 60
    _put(client, "push_ttl_min", "30")
    push._TTL = None
    assert push.ttl_min() == 30
    push._TTL = None


def test_admin_rows_open_s2_keys(client):
    from dana.routers.admin_api.catalog import SETTING_ROWS

    opened = {k for spec in SETTING_ROWS.values() for k in spec[6]}
    for key in (
        "erase_days",
        "push_ttl_min",
        "support_keep_days",
        "support_body_max",
        "support_photo_max",
        "support_photo_mb",
        "banner_hide_days",
        "app_notice_hide_days",
        "notice_line_days",
        "consent_defer_days",
        "family_phone_max",
        "med_days_check_over",
        "drug_dict_refresh_days",
    ):
        assert key in opened, key
