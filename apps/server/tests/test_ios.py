"""아이폰 앱을 서버가 알아보기(API-IOS-01 · API-IOS-02 · DB-IOS-01). 안드로이드 폰의 답은 그대로여야 한다"""

import pytest
import sqlalchemy as sa

from dana import appver, phone_model
from dana.db import session_factory
from dana.models import AppRelease, Device

from .conftest import SECRET

IOS = {"X-Dana-App": "n1.w0.b5.ios", "User-Agent": "Dana/1 (iPhone17,1; iOS 26.1)"}
AND = {"X-Dana-App": "n900.w40.b5"}


def _policy(client, **change):
    r = client.post("/internal/app/policy", headers={"X-Dana-Internal": SECRET}, json=change)
    assert r.status_code == 200
    return r.json()


def test_header_says_platform():
    v = appver.parse("n1.w0.b5.ios")
    assert (v.native, v.web, v.bridge, v.platform) == (1, 0, 5, "ios") and str(v) == "n1.w0.b5.ios"
    assert appver.parse("n900.w40.b5").platform == "android"
    assert appver.parse("n1.w0.b5.web") is None


def test_ios_origin_is_allowed(client):
    """API-IOS-01: 배포 설정(DANA_CORS_ORIGINS)에 없어도 아이폰 앱의 화면이 서버를 부를 수 있다"""
    ask = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,x-dana-app"}
    for origin, ok in (("capacitor://localhost", True), ("https://localhost", True), ("https://evil.example", False)):
        r = client.options("/v1/sync/push", headers={"Origin": origin, **ask})
        assert (r.headers.get("access-control-allow-origin") == origin) is ok, origin


def test_device_platform(client):
    """DB-IOS-01: 등록할 때 적고, 판 머리글이 없던 폰은 다음 요청에서 바로잡는다"""
    rows = {h: client.post("/v1/devices", headers=x).json() for h, x in (("ios", IOS), ("and", AND), ("none", {}))}
    with session_factory()() as db:
        got = {k: db.get(Device, r["device_id"]).platform for k, r in rows.items()}
        assert got == {"ios": "ios", "and": "android", "none": "android"}
        assert db.get(Device, rows["ios"]["device_id"]).phone_model == "iPhone17,1"
        assert phone_model.name_of(db, "iPhone17,1") == "iPhone 16 Pro"
        assert phone_model.name_of(db, "iPhone99,9") == "iPhone99,9"
    client.get("/v1/me", headers={"Authorization": f"Bearer {rows['none']['token']}", **IOS})
    with session_factory()() as db:
        assert db.get(Device, rows["none"]["device_id"]).platform == "ios"


def test_min_native_is_counted_apart(client):
    """안드로이드 최소 판을 올려도 판 번호가 작은 아이폰은 막히지 않고, 거꾸로도 같다"""
    toks = {h["X-Dana-App"]: client.post("/v1/devices", headers=h).json()["token"] for h in (IOS, AND)}

    def me(h):
        return client.get("/v1/me", headers={"Authorization": f"Bearer {toks[h['X-Dana-App']]}", **h}).status_code

    def push(h):
        head = {"Authorization": f"Bearer {toks[h['X-Dana-App']]}", **h}
        return client.post("/v1/sync/push", headers=head, json={"changes": []})

    assert _policy(client, min_native=900)["min_native_ios"] == 1
    assert me(IOS) == me(AND) == 200
    v = client.get("/v1/app/version", headers=IOS).json()
    assert v["update_native"] is False and v["policy"]["min_native"] == 1
    _policy(client, min_native_ios=2)
    r = push(IOS)
    assert r.status_code == 426 and r.json()["min_native"] == 2
    assert push(AND).status_code != 426
    v = client.get("/v1/app/version", headers=IOS).json()
    assert v["update_native"] is True and v["policy"]["min_native"] == 2
    assert client.get("/v1/app/version", headers=AND).json()["policy"]["min_native"] == 900


def test_no_apk_news_on_ios(client):
    """API-IOS-02: 새 APK 안내(H1u)는 아이폰에 가지 않는다"""
    with session_factory()() as db:
        cols = {c.name: c for c in sa.inspect(AppRelease).columns}
        known = {"version_code": 1000, "version_name": "0.1.1000", "status": "live"}
        fill = {
            n: ("x" if isinstance(c.type, sa.String) else 1)
            for n, c in cols.items()
            if n not in known and not c.nullable and c.default is None and c.server_default is None
        }
        db.add(AppRelease(**known, **fill))
        db.commit()
    assert client.get("/v1/app/version", headers=AND).json()["new_native"]["version"] == 1000
    assert client.get("/v1/app/version", headers=IOS).json()["new_native"] is None


# ── I2 가족 연결 ─────────────────────────────────────────────────────────────


def _iphone(client):
    from tests.test_people_sync import Phone

    p = Phone(client)
    p.h |= IOS
    return p


def _refused(phone, path, body):
    r = phone.c.post(path, json=body, headers=phone.h)
    assert (r.status_code, r.json()["code"]) == (409, "FAM0018"), r.text


@pytest.mark.scenario("IT-IOS-11")
def test_kid_invite_stops_before_joining(family):
    """API-IOS-07: 아이 폰 초대를 아이폰에서 열면 멈추고, 같은 초대를 안드로이드에서 그대로 쓴다"""
    from tests.test_people_sync import Phone, join

    c, mom = family["client"], family["mom"]
    inv = mom.post("/v1/invites", {"person_id": family["kid"], "role": "patient_phone"}, 201)
    phone = _iphone(c)
    for key in ({"link_token": inv["link_token"]}, {"code": inv["code"]}):
        _refused(phone, "/v1/invites/preview", key)
        _refused(phone, "/v1/invites/accept", key | {"name": "하늘이", "confirm_step": True})
    assert c.get("/v1/me", headers=phone.h).json()["person_id"] is None
    assert join(Phone(c), {"link_token": inv["link_token"]})["person_id"] == family["kid"]


@pytest.mark.scenario("IT-IOS-12")
def test_kid_move_stops_and_old_phone_stays(family):
    """API-IOS-07: 아이 폰을 아이폰으로 옮기려 하면 멈춘다. 쓰던 폰은 풀리지 않고 번호도 살아 있다"""
    from tests.test_people_sync import Phone, join

    c, mom = family["client"], family["mom"]
    inv = mom.post("/v1/invites", {"person_id": family["kid"], "role": "patient_phone"}, 201)
    old = Phone(c)
    join(old, {"link_token": inv["link_token"]})
    t = mom.post("/v1/transfers/family", {"person_id": family["kid"]}, 201)
    phone = _iphone(c)
    for key in ({"qr": t["qr"]}, {"code": t["code"]}):
        _refused(phone, "/v1/transfers/claim", key | {"two_step": True, "can_wait": True})
    assert c.get("/v1/me", headers=old.h).json()["person_id"] == family["kid"]
    out = Phone(c).post("/v1/transfers/claim", {"code": t["code"], "two_step": True, "can_wait": True})
    assert out["person_id"] == family["kid"]


@pytest.mark.scenario("IT-IOS-13")
def test_guardian_moves_to_iphone_and_sees_kid(family):
    """아이폰 보호자는 안드로이드 아이를 그대로 챙긴다(보호자 폰 옮기기는 막지 않는다)"""
    c, mom = family["client"], family["mom"]
    t = c.post("/v1/transfers", headers=mom.h).json()
    phone = _iphone(c)
    assert phone.post("/v1/transfers/claim", {"code": t["code"]})["person_id"] == family["me"]
    assert family["kid"] in {x["row"]["id"] for x in phone.pull_all() if x["table"] == "person"}


@pytest.mark.scenario("IT-IOS-14")
def test_invite_page_and_link_file_for_iphone(family, monkeypatch):
    """API-IOS-05: 아이폰에는 dana://로 여는 버튼(APK · 크롬 안내 없음), 안드로이드 쪽은 그대로"""
    from dana.config import settings

    c, mom = family["client"], family["mom"]
    inv = mom.post("/v1/invites", {"person_id": family["kid"], "role": "patient_phone"}, 201)
    ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15"
    page = f"/i/{inv['link_token']}"
    ios = c.get(page, headers={"User-Agent": ua}).text
    assert '"dana:/"+location.pathname' in ios and "intent" not in ios and "/download/apk" not in ios
    assert inv["link_token"] not in ios and "사파리로 열기" not in ios
    talk = c.get(page, headers={"User-Agent": ua + " KAKAOTALK/26.1.0"}).text
    assert "사파리로 열기" in talk and "크롬" not in talk and "<script>try" not in talk
    android = c.get(page, headers={"User-Agent": "Mozilla/5.0 (Linux; Android 15; K)"}).text
    assert "intent://" in android and "/download/apk" in android and "dana:/" not in android

    where = "/.well-known/apple-app-site-association"
    assert c.get(where).status_code == 404
    monkeypatch.setattr(settings(), "ios_app_id", "ABCDE12345.com.yoonmaru.dana")
    detail = c.get(where).json()["applinks"]["details"][0]
    assert detail == {"appIDs": ["ABCDE12345.com.yoonmaru.dana"], "components": [{"/": "/i/*"}]}
