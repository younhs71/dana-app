"""카카오 로그인 ID 토큰 검증(카카오 가입, 명세 v4.56 · 요구사항 FR-PLT-020).

카카오 공개키 목록(JWKS)으로 서명 · aud(다나 앱 키) · iss · 만료를 본다. 새 의존성 없이 google-auth의 JWT 해석을 쓴다.
공개키 목록은 자주 부르면 카카오가 막을 수 있어 하루 동안 두고 쓴다.
모르는 키 번호가 오면 1분에 한 번까지만 다시 받는다.
받는 것은 고유 번호(sub)와 인증한 때(auth_time, 비밀번호를 방금 다시 넣었는지)다.
별명 · 사진 · 이메일 · 친구 목록은 요청하지도, 읽지도 않는다.
"""

import base64
import json
import threading
import time
import urllib.request
from collections.abc import Callable

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

ISSUER = "https://kauth.kakao.com"
JWKS_URL = f"{ISSUER}/.well-known/jwks.json"
_KEYS_TTL = 86_400.0
_REFETCH_GAP = 60.0
_SKEW = 10  # 시계 차이 허용(초, Google과 같음)


def _int(s: str) -> int:
    return int.from_bytes(base64.urlsafe_b64decode(s + "=" * (-len(s) % 4)), "big")


def _fetch_keys(url: str = JWKS_URL) -> dict[str, bytes]:
    with urllib.request.urlopen(url, timeout=10) as r:  # noqa: S310 — https 고정 주소
        data = json.loads(r.read())
    out: dict[str, bytes] = {}
    for k in data.get("keys", []):
        if k.get("kty") == "RSA" and k.get("kid"):
            key = rsa.RSAPublicNumbers(_int(k["e"]), _int(k["n"])).public_key()
            out[k["kid"]] = key.public_bytes(
                serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
            )
    return out


class KeyCache:
    def __init__(self, fetch: Callable[[], dict[str, bytes]]) -> None:
        self._fetch = fetch
        self._lock = threading.Lock()
        self._keys: dict[str, bytes] = {}
        self._tried: float | None = None  # 마지막으로 받아 본 때(실패도 센다)
        self._at = 0.0

    def get(self, kid: str) -> dict[str, bytes]:
        with self._lock:
            now = time.monotonic()
            want = kid not in self._keys or now - self._at > _KEYS_TTL
            if want and (self._tried is None or now - self._tried > _REFETCH_GAP):
                self._tried = now
                try:
                    self._keys, self._at = self._fetch(), now
                except (OSError, ValueError):
                    # 잠깐 못 받아도 받아 둔 키로 확인한다. 하나도 없으면 다음 요청이 바로 다시 받게 둔다
                    if not self._keys:
                        self._tried = None
                        raise
            return self._keys

    def clear(self) -> None:
        with self._lock:
            self._keys, self._tried, self._at = {}, None, 0.0


# 시험에서 바꿔 끼울 수 있게 모듈 이름으로 부른다
fetch_keys = _fetch_keys
keys = KeyCache(lambda: fetch_keys())


def verify(id_token: str, audiences: list[str]) -> tuple[str, int | None]:
    """확인된 고유 번호(sub)와 카카오에서 인증한 때(auth_time, 초). 어긋나면 ValueError(google-auth 오류 포함)"""
    from google.auth import jwt

    header = jwt.decode_header(id_token)
    if header.get("alg") != "RS256" or not audiences:
        raise ValueError("alg · aud")
    info = jwt.decode(
        id_token, certs=keys.get(str(header.get("kid", ""))), audience=audiences, clock_skew_in_seconds=_SKEW
    )
    if info.get("iss") != ISSUER or not info.get("sub"):
        raise ValueError("iss · sub")
    at = info.get("auth_time")
    return str(info["sub"]), at if isinstance(at, int) else None
