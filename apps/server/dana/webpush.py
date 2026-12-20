"""관리자 웹 앱 웹 푸시(오류 신고 자동 처리 설계안 v4.0 6절, P1 '관리자 웹을 폰 앱으로').

- 내용 없는 푸시만 보낸다(본문 암호화가 필요 없음). 폰의 서비스 워커가 받으면 관리자 API에서 열린 질문을 읽어
  "❓ 결정 필요: …" 한 줄을 띄운다(Cloudflare 로그인 쿠키가 있어야 읽힘 → 잠금 화면에도 번호뿐).
- VAPID 키는 새 비밀값을 만들지 않고 내부 비밀(DANA_INTERNAL_SECRET, GitHub Secrets · Azure)에서 끌어낸다.
  내부 비밀을 바꾸면 폰에서 '알림 받기'를 한 번 다시 누르면 된다.
- 보낼 곳은 알려진 푸시 서비스 주소만(SSRF 방지).
"""

import base64
import hashlib
import hmac
import json
import logging
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

from .config import settings

log = logging.getLogger("dana.webpush")

# 크롬(FCM) · 파이어폭스 · 엣지 · 사파리 푸시 서비스
ALLOWED_HOSTS = ("fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com")
ALLOWED_SUFFIXES = (".notify.windows.com", ".push.apple.com")
_N = int("FFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551", 16)  # P-256 차수


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def allowed(endpoint: str) -> bool:
    try:
        u = urlsplit(endpoint)
    except ValueError:
        return False
    host = (u.hostname or "").lower()
    return u.scheme == "https" and (host in ALLOWED_HOSTS or host.endswith(ALLOWED_SUFFIXES))


def _key() -> ec.EllipticCurvePrivateKey | None:
    secret = settings().internal_secret
    if not secret:
        return None
    seed = hmac.new(secret.encode(), b"dana-admin-vapid-v1", hashlib.sha256).digest()
    return ec.derive_private_key(int.from_bytes(seed, "big") % (_N - 1) + 1, ec.SECP256R1())


def public_key() -> str | None:
    k = _key()
    if k is None:
        return None
    raw = k.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return _b64(raw)


def _jwt(k: ec.EllipticCurvePrivateKey, aud: str) -> str:
    host = settings().admin_host or "dana-admin.yoonmaru.com"
    head = _b64(json.dumps({"typ": "JWT", "alg": "ES256"}).encode())
    body = _b64(json.dumps({"aud": aud, "exp": int(time.time()) + 12 * 3600, "sub": f"https://{host}"}).encode())
    r, s = decode_dss_signature(k.sign(f"{head}.{body}".encode(), ec.ECDSA(hashes.SHA256())))
    return f"{head}.{body}.{_b64(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}"


def send(endpoint: str) -> str:
    """'ok' · 'gone'(구독 끝남 → 지움) · 'fail'"""
    k = _key()
    if k is None or not allowed(endpoint):
        return "fail"
    u = urlsplit(endpoint)
    req = urllib.request.Request(  # noqa: S310 — 위 allowed()로 https 푸시 서비스만
        endpoint,
        data=b"",
        method="POST",
        headers={
            "TTL": "86400",
            "Urgency": "high",
            "Content-Length": "0",
            "Authorization": f"vapid t={_jwt(k, f'{u.scheme}://{u.netloc}')}, k={public_key()}",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as r:  # noqa: S310
            return "ok" if 200 <= r.status < 300 else "fail"
    except urllib.error.HTTPError as e:
        if e.code in (404, 410):
            return "gone"
        log.warning("web push %s", e.code)
        return "fail"
    except OSError as e:
        log.warning("web push %s", type(e).__name__)
        return "fail"
