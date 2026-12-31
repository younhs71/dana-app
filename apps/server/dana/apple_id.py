"""Apple로 가입(API-IOS-03, 명세 v4.137). 규칙은 카카오와 같고,
받는 것은 고유 번호(sub)뿐이다(이름 · 메일은 요청하지 않는다).

- verify: Apple 공개키로 ID 토큰의 서명 · aud(다나 앱 번호) · iss · 만료를 본다.
- revoke: 탈퇴 · 연결 끊기 때 폰이 다시 받은 확인 코드로 Apple 쪽 연결도 끊는다(심사 규칙 5.1.1 v).
  코드 · 토큰은 저장하지 않는다.
- event: Apple이 보내는 알림(사람이 아이폰 설정에서 다나를 뺌 · Apple 계정을 지움)을 확인한다.
키(DANA_APPLE_*)는 애플 등록 뒤에 넣는다. 비어 있으면 '준비 전'으로 답한다.
"""

import base64
import json
import logging
import time
import urllib.parse
import urllib.request

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

from . import kakao_oidc
from .config import settings

log = logging.getLogger("dana.apple")
ISSUER = "https://appleid.apple.com"
_SKEW = 10
GONE = ("consent-revoked", "account-delete")  # 이 알림이 오면 다나 쪽 연결도 닫는다

fetch_keys = lambda: kakao_oidc._fetch_keys(f"{ISSUER}/auth/keys")  # noqa: E731 — 시험에서 바꿔 끼운다
keys = kakao_oidc.KeyCache(lambda: fetch_keys())


def _claims(token: str, audiences: list[str]) -> dict:
    from google.auth import jwt

    header = jwt.decode_header(token)
    if header.get("alg") != "RS256" or not audiences:
        raise ValueError("alg · aud")
    info = jwt.decode(
        token, certs=keys.get(str(header.get("kid", ""))), audience=audiences, clock_skew_in_seconds=_SKEW
    )
    if info.get("iss") != ISSUER:
        raise ValueError("iss")
    return dict(info)


def verify(id_token: str, audiences: list[str]) -> str:
    """확인된 고유 번호(sub). 어긋나면 ValueError(google-auth 오류 포함)"""
    sub = _claims(id_token, audiences).get("sub")
    if not sub:
        raise ValueError("sub")
    return str(sub)


def event(payload: str, audiences: list[str]) -> tuple[str, str]:
    """Apple이 보낸 알림의 (종류, 고유 번호)"""
    raw = _claims(payload, audiences).get("events")
    data = json.loads(raw) if isinstance(raw, str) else raw
    if not isinstance(data, dict) or not data.get("type") or not data.get("sub"):
        raise ValueError("events")
    return str(data["type"]), str(data["sub"])


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def key_on() -> bool:
    s = settings()
    return bool(s.apple_team_id and s.apple_key_id and s.apple_key)


def signed(claims: dict) -> str:
    """애플 개발자 키(.p8)로 서명한 토큰. Apple 로그인과 아이폰 푸시가 같이 쓴다"""
    s = settings()
    key = serialization.load_pem_private_key((s.apple_key or "").replace("\\n", "\n").encode(), password=None)
    assert isinstance(key, ec.EllipticCurvePrivateKey)  # noqa: S101
    head = _b64(json.dumps({"alg": "ES256", "kid": s.apple_key_id}).encode())
    body = _b64(json.dumps({"iss": s.apple_team_id, "iat": int(time.time())} | claims).encode())
    r, v = decode_dss_signature(key.sign(f"{head}.{body}".encode(), ec.ECDSA(hashes.SHA256())))
    return f"{head}.{body}.{_b64(r.to_bytes(32, 'big') + v.to_bytes(32, 'big'))}"


def _post(path: str, form: dict[str, str]) -> bytes:
    req = urllib.request.Request(f"{ISSUER}{path}", data=urllib.parse.urlencode(form).encode(), method="POST")  # noqa: S310
    with urllib.request.urlopen(req, timeout=10) as r:  # noqa: S310 — https 고정 주소
        return bytes(r.read())


post = _post


def revoke(code: str) -> str | None:
    """Apple 쪽 연결을 끊고, 끊은 고유 번호를 돌려준다. 못 끊으면 None(다나 쪽은 그대로 이어 간다)"""
    if not key_on():
        return None
    client = settings().apple_app_id
    try:
        secret = signed({"exp": int(time.time()) + 300, "aud": ISSUER, "sub": client})
        who = {"client_id": client, "client_secret": secret}
        got = json.loads(post("/auth/token", who | {"grant_type": "authorization_code", "code": code}))
        sub = verify(got["id_token"], [client])
        post("/auth/revoke", who | {"token": got["refresh_token"], "token_type_hint": "refresh_token"})
        return sub
    except Exception as e:  # noqa: BLE001 — 까닭 이름만 남긴다(코드 · 토큰은 적지 않는다)
        log.warning("apple revoke failed %s", type(e).__name__)
        return None
