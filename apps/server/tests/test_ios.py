"""아이폰 앱을 서버가 알아보기(API-IOS-01 · API-IOS-02 · DB-IOS-01). 안드로이드 폰의 답은 그대로여야 한다"""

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
