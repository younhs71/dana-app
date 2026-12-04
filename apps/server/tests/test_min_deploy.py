import base64
import hashlib

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from dana import appver, bundles

from .conftest import SECRET

APP = {"X-Dana-App": "n1.w1.b1"}


def _upload(client, version: int, min_bridge: int, data: bytes = b"PK-zip", secret: str = SECRET):
    sha = hashlib.sha256(data).hexdigest()
    key = Ed25519PrivateKey.generate()
    sig = base64.b64encode(key.sign(bundles.message(version, sha, min_bridge))).decode()
    return client.post(
        "/internal/app/web-bundles",
        headers={"X-Dana-Internal": secret},
        data={"version": version, "min_bridge": min_bridge, "sha256": sha, "signature": sig},
        files={"file": ("b.zip", data, "application/zip")},
    )


def test_health(client):
    assert client.get("/healthz").json() == {"ok": True}
    assert client.get("/readyz").json() == {"ok": True}


def test_device_token_and_me(client):
    r = client.post("/v1/devices", headers=APP)
    assert r.status_code == 201
    tok = r.json()["token"]
    me = client.get("/v1/me", headers={"Authorization": f"Bearer {tok}", **APP})
    assert me.status_code == 200
    assert me.json()["app_version"] == "n1.w1.b1"
    assert client.get("/v1/me", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_header_parse():
    assert str(appver.parse("n3.w12.b2")) == "n3.w12.b2"
    assert appver.parse("3.12.2") is None
    assert appver.parse(None) is None


def test_internal_requires_secret(client):
    assert _upload(client, 1, 1, secret="wrong").status_code == 403


def test_bundle_upload_and_version(client):
    assert _upload(client, 5, 1).status_code == 201
    assert _upload(client, 5, 1).status_code == 409  # 같은 판 다시 못 올림
    v = client.get("/v1/app/version", headers=APP).json()
    assert v["web"]["version"] == 5
    z = client.get("/v1/app/web-bundles/5")
    assert z.status_code == 200 and z.content == b"PK-zip"


def test_bundle_needing_newer_bridge_is_held_back(client):
    """화면 묶음이 새 브리지를 요구하면 옛 APK 폰에는 주지 않는다 → APK 없이도 옛 폰은 기존 화면으로 계속 동작"""
    _upload(client, 1, 1)
    _upload(client, 2, 2)
    old = client.get("/v1/app/version", headers={"X-Dana-App": "n1.w1.b1"}).json()
    new = client.get("/v1/app/version", headers={"X-Dana-App": "n2.w1.b2"}).json()
    assert old["web"]["version"] == 1
    assert new["web"]["version"] == 2


def test_sha_mismatch_rejected(client):
    r = client.post(
        "/internal/app/web-bundles",
        headers={"X-Dana-Internal": SECRET},
        data={"version": 9, "min_bridge": 1, "sha256": "0" * 64, "signature": "x"},
        files={"file": ("b.zip", b"data", "application/zip")},
    )
    assert r.status_code == 400


def test_min_native_policy(client):
    tok = client.post("/v1/devices", headers=APP).json()["token"]
    auth = {"Authorization": f"Bearer {tok}"}
    assert (
        client.post("/internal/app/policy", headers={"X-Dana-Internal": SECRET}, json={"min_native": 2}).status_code
        == 200
    )
    # 낮은 판: 업무 요청은 426, 판 확인은 열려 있음
    assert client.get("/v1/me", headers={**auth, "X-Dana-App": "n1.w1.b1"}).status_code == 426
    v = client.get("/v1/app/version", headers={"X-Dana-App": "n1.w1.b1"}).json()
    assert v["update_native"] is True
    # 올라온 판은 통과, 머리글 없는 요청(보호자 웹)도 통과
    assert client.get("/v1/me", headers={**auth, "X-Dana-App": "n2.w1.b1"}).status_code == 200
    assert client.get("/v1/me", headers=auth).status_code == 200


def test_builtin_switch_hides_bundle(client):
    _upload(client, 3, 1)
    client.post("/internal/app/policy", headers={"X-Dana-Internal": SECRET}, json={"web_mode": "BUILTIN"})
    assert client.get("/v1/app/version", headers=APP).json()["web"] is None


def test_cors_preflight_for_webview(client):
    r = client.options(
        "/v1/me",
        headers={
            "Origin": "https://localhost",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization,x-dana-app",
        },
    )
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == "https://localhost"
    bad = client.options("/v1/me", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"})
    assert "access-control-allow-origin" not in bad.headers


def test_server_timing_header(client):
    assert "app;dur=" in client.get("/healthz").headers["server-timing"]


def test_error_body_has_code(client):
    r = client.get("/v1/me")
    assert r.status_code == 401
    assert r.json()["code"] == "DEV0001"
    assert client.get("/v1/app/web-bundles/999").json()["code"] == "APP0002"
    assert client.get("/no-such-path").json()["code"] == "COM0003"


def test_validation_error_hides_values(client):
    r = client.post(
        "/internal/app/policy", headers={"X-Dana-Internal": SECRET}, json={"min_native": "secret-health-text"}
    )
    assert r.status_code == 422
    assert r.json()["code"] == "COM0004"
    assert "secret-health-text" not in r.text
