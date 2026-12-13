"""Cloudflare Access JWT 재검증(SRV-ADM-01, 설계안 v4.2 10번 '명단 + 서버 재인증', D-A2).

Cloudflare가 관리자 메일 명단으로 로그인시킨 뒤 요청마다 `Cf-Access-Jwt-Assertion` 머리글에 RS256 JWT를 넣는다.
서버는 그것을 그대로 믿지 않고 팀 공개키(https://<팀>/cdn-cgi/access/certs)로 서명 · AUD · 발급자 · 기한을 다시 본다.
그래서 기본 주소로 돌아 들어오거나 머리글을 지어내도 401이다. 새 의존성 없이 cryptography로 검증한다.
"""

import base64
import json
import threading
import time
import urllib.request
from typing import Any

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa

HEADER = "cf-access-jwt-assertion"
_KEYS_TTL = 3600.0
_REFETCH_GAP = 30.0  # 모르는 kid가 와도 30초에 한 번까지만 다시 받는다(공개키 주소를 두드리지 않게)
_LEEWAY = 30  # 시계 차이 허용(초)


class AccessError(Exception):
    """검증 실패. 이유는 로그용이고 응답에는 내보내지 않는다."""


def _b64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def _int(s: str) -> int:
    return int.from_bytes(_b64(s), "big")


def _fetch_keys(team: str) -> dict[str, rsa.RSAPublicKey]:
    url = f"https://{team}/cdn-cgi/access/certs"
    with urllib.request.urlopen(url, timeout=10) as r:  # noqa: S310 — https 고정 주소
        data = json.loads(r.read())
    out: dict[str, rsa.RSAPublicKey] = {}
    for k in data.get("keys", []):
        if k.get("kty") == "RSA" and k.get("kid"):
            out[k["kid"]] = rsa.RSAPublicNumbers(_int(k["e"]), _int(k["n"])).public_key()
    return out


class KeyCache:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._team = ""
        self._keys: dict[str, rsa.RSAPublicKey] = {}
        self._at = 0.0

    def get(self, team: str, kid: str) -> rsa.RSAPublicKey | None:
        with self._lock:
            now = time.monotonic()
            stale = team != self._team or now - self._at > _KEYS_TTL
            missing = kid not in self._keys and now - self._at > _REFETCH_GAP
            if stale or missing:
                self._keys = fetch_keys(team)
                self._team, self._at = team, now
            return self._keys.get(kid)

    def clear(self) -> None:
        with self._lock:
            self._keys, self._team, self._at = {}, "", 0.0


# 시험에서 바꿔 끼울 수 있게 모듈 이름으로 부른다
fetch_keys = _fetch_keys
keys = KeyCache()


def verify(token: str, *, team: str, aud: str, now: float | None = None) -> dict[str, Any]:
    """서명 · 알고리즘 · AUD · 발급자 · 기한을 보고 클레임을 돌려준다. 하나라도 어긋나면 AccessError."""
    try:
        h64, p64, s64 = token.split(".")
        header = json.loads(_b64(h64))
        claims = json.loads(_b64(p64))
        sig = _b64(s64)
    except (ValueError, json.JSONDecodeError) as e:
        raise AccessError("형식") from e
    if header.get("alg") != "RS256":
        raise AccessError("알고리즘")
    key = keys.get(team, str(header.get("kid", "")))
    if key is None:
        raise AccessError("모르는 키")
    try:
        key.verify(sig, f"{h64}.{p64}".encode(), padding.PKCS1v15(), hashes.SHA256())
    except InvalidSignature as e:
        raise AccessError("서명") from e
    auds = claims.get("aud")
    auds = auds if isinstance(auds, list) else [auds]
    if aud not in auds:
        raise AccessError("AUD")
    if claims.get("iss") != f"https://{team}":
        raise AccessError("발급자")
    t = time.time() if now is None else now
    if not isinstance(claims.get("exp"), int | float) or claims["exp"] + _LEEWAY < t:
        raise AccessError("기한")
    if isinstance(claims.get("nbf"), int | float) and claims["nbf"] - _LEEWAY > t:
        raise AccessError("아직")
    if not isinstance(claims.get("email"), str) or "@" not in claims["email"]:
        raise AccessError("메일 없음")
    return claims
