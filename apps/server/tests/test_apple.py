"""Apple로 가입 · 아이폰 푸시(API-IOS-03 · 04, 명세 v4.137 · 0085). 진짜 애플은 부르지 않는다(열쇠는 여기서 만든다)."""

import json
import time
from types import SimpleNamespace

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

from tests.test_identity_idn1 import call, idn  # noqa: F401
from tests.test_identity_kakao import _restore
from tests.test_pair_rule import _patient
from tests.test_people_sync import Phone

APP = "com.yoonmaru.dana"


@pytest.fixture()
def apple(idn, monkeypatch):  # noqa: ANN001, ANN201, F811
    from dana import config

    monkeypatch.setenv("DANA_APPLE_LOGIN", "true")
    config.settings.cache_clear()
    return idn


@pytest.fixture()
def dev_key(monkeypatch):  # noqa: ANN001, ANN201
    """애플 개발자 키(.p8)"""
    from dana import config, push

    key = ec.generate_private_key(ec.SECP256R1())
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    monkeypatch.setenv("DANA_APPLE_TEAM_ID", "TEAM000000")
    monkeypatch.setenv("DANA_APPLE_KEY_ID", "KEY0000000")
    monkeypatch.setenv("DANA_APPLE_KEY", pem.decode().replace("\n", "\\n"))
    config.settings.cache_clear()
    push.tester.cache_clear()
    yield key
    config.settings.cache_clear()
    push.tester.cache_clear()


@pytest.fixture()
def signer(apple, monkeypatch):  # noqa: ANN001, ANN201
    from google.auth import crypt, jwt

    from dana import apple_id, identity

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    pub = key.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
    monkeypatch.setattr(apple_id, "fetch_keys", lambda: {"kid1": pub})
    apple_id.keys.clear()

    def make(**over) -> str:  # noqa: ANN003
        now = int(time.time())
        claims = {"iss": apple_id.ISSUER, "aud": APP, "sub": "001.aa", "iat": now, "exp": now + 600} | over
        return jwt.encode(crypt.RSASigner.from_string(pem, key_id="kid1"), claims).decode()

    yield SimpleNamespace(
        client=apple, make=make, use=lambda: monkeypatch.setattr(identity, "VERIFIER", identity.IssuerVerifier())
    )
    apple_id.keys.clear()


def alink(p: Phone, sub: str, status: int = 200) -> dict:
    r = call(p, "POST", "/v1/identity/apple", {"id_token": f"fake-apple:{sub}:"})
    assert r.status_code == status, r.text
    return r.json()


def test_off_until_registered(idn):  # noqa: ANN001, F811
    pat, _ = _patient(idn)
    assert alink(pat, "a1", 503)["code"] == "IDN0005"


def test_joins_comes_back_and_leaves(apple):  # noqa: ANN001
    pat, pid = _patient(apple)
    got = alink(pat, "a1")
    assert (got["provider"], got["email_hint"], got["created"]) == ("apple", None, True)
    r = call(pat, "POST", "/v1/identity/kakao", {"id_token": "fake-apple:a1:"})
    assert r.json()["code"] == "IDN0001"  # 누른 단추와 다른 토큰
    _, back = _restore(apple, "fake-apple:a1:")
    assert back["person_id"] == pid
    other, _ = _patient(apple)
    assert alink(other, "a2")["linked"]
    assert call(other, "DELETE", "/v1/identity/apple").json() == {"linked": False}


def test_real_signature(signer):  # noqa: ANN001
    from dana import errors, identity

    signer.use()
    assert identity.check(signer.make()) == identity.Claims("001.aa", None, False, "apple")
    for bad in ({"aud": "other"}, {"exp": 1_700_000_600, "iat": 1_700_000_000}, {"sub": ""}):
        with pytest.raises(errors.DanaError):
            identity.check(signer.make(**bad))


def test_apple_tells_us_the_person_left(signer):  # noqa: ANN001
    pat, _ = _patient(signer.client)
    alink(pat, "001.aa")

    def tell(token: str) -> int:
        return signer.client.post("/v1/identity/apple/events", json={"payload": token}).status_code

    assert tell("x" * 40) >= 400
    ev = {"type": "email-disabled", "sub": "001.aa"}
    assert tell(signer.make(events=json.dumps(ev))) == 204
    assert call(pat, "GET", "/v1/identity").json()["linked"]
    assert tell(signer.make(events=json.dumps(ev | {"type": "consent-revoked"}))) == 204
    assert call(pat, "GET", "/v1/identity").json() == {"linked": False}
    assert tell(signer.make(events=json.dumps(ev | {"type": "account-delete"}))) == 204  # 다시 와도 그대로


def test_revoke_cuts_apple_side(signer, dev_key, monkeypatch):  # noqa: ANN001
    from dana import apple_id

    calls: list[tuple[str, dict]] = []

    def post(path: str, form: dict) -> bytes:
        calls.append((path, form))
        return json.dumps({"id_token": signer.make(), "refresh_token": "r1"}).encode() if path == "/auth/token" else b""

    monkeypatch.setattr(apple_id, "post", post)
    pat, _ = _patient(signer.client)
    assert pat.post("/v1/identity/apple/revoke", {"code": "c" * 20}) == {"ok": True}
    assert [c[0] for c in calls] == ["/auth/token", "/auth/revoke"] and calls[1][1]["token"] == "r1"
    monkeypatch.setattr(apple_id, "post", lambda *_: (_ for _ in ()).throw(OSError()))
    assert pat.post("/v1/identity/apple/revoke", {"code": "c" * 20}) == {"ok": False}


def test_developer_token(dev_key):  # noqa: ANN001
    import base64

    from dana import apple_id

    head, body, sig = apple_id.signed({"sub": APP}).split(".")
    raw = [base64.urlsafe_b64decode(x + "=" * (-len(x) % 4)) for x in (head, body, sig)]
    assert json.loads(raw[0]) == {"alg": "ES256", "kid": "KEY0000000"}
    assert json.loads(raw[1])["iss"] == "TEAM000000"
    der = encode_dss_signature(int.from_bytes(raw[2][:32], "big"), int.from_bytes(raw[2][32:], "big"))
    dev_key.public_key().verify(der, f"{head}.{body}".encode(), ec.ECDSA(hashes.SHA256()))


# ── 아이폰 푸시 ──────────────────────────────────────────────────────────────


@pytest.fixture()
def apns(dev_key, monkeypatch):  # noqa: ANN001, ANN201
    from dana import push

    sent: list[SimpleNamespace] = []
    phones = push.tester()

    def post(url: str, json: dict, headers: dict) -> SimpleNamespace:
        sent.append(SimpleNamespace(url=url, body=json, headers=headers))
        ok = "bad" not in url
        return SimpleNamespace(status_code=200 if ok else 410, json=lambda: {"reason": "Unregistered"})

    monkeypatch.setattr(phones.apns, "http", SimpleNamespace(post=post))
    monkeypatch.setattr(push, "ttl_min", lambda: 60)
    return phones, sent


def test_iphone_shows_a_fixed_line_only_for_news(apns):  # noqa: ANN001
    phones, sent = apns
    assert phones.send("apns:tok") and "alert" not in sent[-1].body["aps"]
    assert sent[-1].headers["apns-push-type"] == "background" and sent[-1].url.endswith("/3/device/tok")
    assert phones.news("apns:tok") and sent[-1].body["aps"]["alert"]["body"] == "새 소식이 있어요"
    assert sent[-1].body["aps"]["sound"] == "default"
    assert phones.news("apns:tok", mute=True) and "sound" not in sent[-1].body["aps"]
    assert phones.try_send("apns:tok", "club", {"k": "talk", "id": "p"})[0]
    assert (sent[-1].body["t"], sent[-1].body["k"]) == ("club", "talk")
    assert not phones.send("apns:bad") and phones.last_reason == "HTTP 410 Unregistered"
    assert phones.try_send("안드로이드 토큰") == (False, "no_fcm")


def test_guardian_iphone_is_told(apple, apns, monkeypatch):  # noqa: ANN001
    from datetime import UTC, datetime

    from dana import alerts, db, rows

    _, sent = apns
    pat, pid = _patient(apple)
    pat.post("/v1/devices/push", {"token": "apns:abcdef0123"}, status=204)
    for hour, sound in ((3, True), (15, False)):  # 한국 낮 12시 · 밤 12시(조용한 시간)
        monkeypatch.setattr(rows, "now", lambda h=hour: datetime(2027, 1, 2, h, tzinfo=UTC))
        with db.session_factory()() as s:
            assert alerts.ping(s, {pid}) == 1
        assert ("sound" in sent[-1].body["aps"]) is sound
