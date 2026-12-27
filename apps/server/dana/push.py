"""푸시: FCM 데이터 메시지로 '소식 있음' 신호만 보낸다(아키텍처 나-7). 이름·약·아픈 곳은 넣지 않는다(R22).

폰은 신호를 받으면 동기화하고, 받아 온 기록으로 알림 문구를 폰에서 만든다.
설정(DANA_FCM_SERVICE_ACCOUNT: 서비스 계정 JSON, Container Apps 비밀값)이 없으면 아무것도 보내지 않는다.
"""

import base64
import json
import logging
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from functools import lru_cache

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from .config import settings

log = logging.getLogger("dana.push")
SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
Sender = Callable[[str], bool]


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


class Fcm:
    def __init__(self, account: dict) -> None:
        self.project = account["project_id"]
        self.email = account["client_email"]
        key = serialization.load_pem_private_key(account["private_key"].encode(), password=None)
        assert isinstance(key, rsa.RSAPrivateKey)  # noqa: S101
        self.key = key
        self.uri = account.get("token_uri", "https://oauth2.googleapis.com/token")
        self._token: tuple[float, str] | None = None
        self.last_reason = ""  # 마지막 send의 이유(push_log에 남김, A1)

    def _access_token(self) -> str:
        if self._token and self._token[0] > time.time() + 60:
            return self._token[1]
        now = int(time.time())
        head = _b64(json.dumps({"alg": "RS256", "typ": "JWT"}).encode())
        claim = _b64(
            json.dumps({"iss": self.email, "scope": SCOPE, "aud": self.uri, "iat": now, "exp": now + 3600}).encode()
        )
        sig = _b64(self.key.sign(f"{head}.{claim}".encode(), padding.PKCS1v15(), hashes.SHA256()))
        body = f"grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion={head}.{claim}.{sig}"
        req = urllib.request.Request(self.uri, data=body.encode(), method="POST")  # noqa: S310 (고정 https 주소)
        req.add_header("Content-Type", "application/x-www-form-urlencoded")
        with urllib.request.urlopen(req, timeout=10) as r:  # noqa: S310
            tok = json.loads(r.read())
        self._token = (time.time() + int(tok["expires_in"]), tok["access_token"])
        return self._token[1]

    def send(self, device_token: str) -> bool:
        ok, self.last_reason = self.try_send(device_token)
        return ok

    def try_send(self, device_token: str, kind: str = "sync", more: dict[str, str] | None = None) -> tuple[bool, str]:
        """보내고 (성공, 이유). 이유는 FCM 오류 이름(UNREGISTERED·SENDER_ID_MISMATCH 등)만 — 토큰·키는 넣지 않는다"""
        # 전하지 못한 알림은 push_ttl_min(기본 1시간) 뒤 버린다(동의 문구 ② 보관 기간과 같게)
        android = {"priority": "high", "ttl": f"{ttl_min() * 60}s"}
        msg = {"message": {"token": device_token, "data": {**(more or {}), "t": kind}, "android": android}}
        url = f"https://fcm.googleapis.com/v1/projects/{self.project}/messages:send"
        req = urllib.request.Request(url, data=json.dumps(msg).encode(), method="POST")  # noqa: S310
        req.add_header("Authorization", f"Bearer {self._access_token()}")
        req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=10) as r:  # noqa: S310
                return r.status == 200, "ok"
        except urllib.error.HTTPError as e:
            reason = f"HTTP {e.code}"
            try:
                err = json.loads(e.read()).get("error", {})
                details = [d.get("errorCode") for d in err.get("details", []) if d.get("errorCode")]
                reason = f"HTTP {e.code} {(details or [err.get('status', '')])[0]}"
            except Exception:  # noqa: BLE001, S110 — 본문을 못 읽으면 코드만
                pass
            log.warning("fcm send failed %s", reason)
            return False, reason
        except Exception as e:  # noqa: BLE001 — 신호가 실패해도 기록은 다음 동기화 때 간다
            log.warning("fcm send failed %s", type(e).__name__)
            return False, type(e).__name__


_TTL: tuple[float, int] | None = None


def ttl_min() -> int:
    """전하지 못한 알림을 서버가 쥐는 분(설정 push_ttl_min). 1분 동안은 읽어 둔 값을 쓰고, 못 읽으면 기본값"""
    global _TTL  # noqa: PLW0603
    from . import knobs

    if _TTL is not None and _TTL[0] > time.time():
        return _TTL[1]
    v = knobs.KNOBS["push_ttl_min"].default
    try:
        from .db import session_factory

        with session_factory()() as db:
            v = knobs.value(db, "push_ttl_min")
    except Exception:  # noqa: BLE001 — 값을 못 읽어도 알림은 나간다
        log.warning("push ttl setting unreadable, using default")
    _TTL = (time.time() + 60, int(v))  # type: ignore[arg-type]
    return _TTL[1]


@lru_cache
def sender() -> Sender | None:
    raw = settings().fcm_service_account
    if not raw:
        return None
    return Fcm(json.loads(raw)).send


def reason_of(send: Sender) -> str | None:
    """sender()가 돌려준 함수의 마지막 이유(실제 FCM일 때만, 시험용 가짜는 없음)"""
    owner = getattr(send, "__self__", None)
    return getattr(owner, "last_reason", None) or None


@lru_cache
def tester() -> Fcm | None:
    raw = settings().fcm_service_account
    return Fcm(json.loads(raw)) if raw else None
