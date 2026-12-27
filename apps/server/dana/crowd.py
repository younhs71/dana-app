"""요청이 한꺼번에 몰릴 때 서버가 스스로 멈추지 않게(12/26 00:20 · 00:48 서버 멈춤의 원인).

요청 하나는 '일할 자리(스레드, 40개)'와 'DB 연결(가장 많이 4개)'을 번갈아 잡는다. 몰린 요청이 자리를 모두 차지한 채
DB 연결을 기다리면, 연결을 쥔 요청은 일을 이어 갈 자리가 없어 서로 30초씩 기다린다(서로 막힘). 그동안 /healthz도
답하지 못해 Azure가 서버를 껐다 켠다. 그래서 한꺼번에 처리하는 요청을 자리 수의 절반으로 묶고 나머지는 줄을 세운다.
줄 서는 요청은 자리도 연결도 쓰지 않는다.

내용이 있는 요청은 다 받은 다음에 줄을 세운다(12/28). 폰의 인터넷이 느려도 자리를 차지하지 않는다. 받는 크기 · 시간 ·
한꺼번에 들고 있는 양에는 한도가 있다. CI가 비밀 머리글로 올리는 큰 파일(/internal/, APK 150MB)은 그대로 흘려보낸다.
"""

import asyncio
import hmac
from typing import Any

from fastapi.responses import JSONResponse

from . import errors
from .config import settings

MAX_AT_ONCE = 20  # 스레드 자리(anyio 기본 40)보다 넉넉히 작게
FREE = ("/healthz", "/download")  # 살아 있는지 보기 · 오래 걸리는 APK 내려받기는 줄을 세우지 않는다

MAX_BODY = 36 * 1024 * 1024  # 가장 큰 정상 요청: 문의 사진 5장 × 5MB(설정 범위의 끝)를 base64로 보낸 것
SMALL_BODY = 64 * 1024  # 이만큼까지는 HOLD_MAX와 관계없이 늘 받는다(기록 올리기는 거의 이 안)
HOLD_MAX = 72 * 1024 * 1024  # 큰 요청이 한꺼번에 쓰는 메모리(서버 0.5GB)
IDLE_S = 15.0  # 이만큼 아무것도 안 오면 그만 받는다
TOTAL_S = 120.0  # 느린 인터넷에서 문의 사진 3장을 올릴 만큼


def _has_body(headers: dict[bytes, bytes]) -> bool:
    return headers.get(b"content-length", b"0") != b"0" or b"transfer-encoding" in headers


def _from_ci(path: str, headers: dict[bytes, bytes]) -> bool:
    secret = (settings().internal_secret or "").encode()
    given = headers.get(b"x-dana-internal", b"")
    return path.startswith("/internal/") and secret != b"" and hmac.compare_digest(given, secret)


class CrowdMiddleware:
    def __init__(self, app: Any) -> None:
        self.app = app
        self._loop: asyncio.AbstractEventLoop | None = None
        self._slots = asyncio.Semaphore(MAX_AT_ONCE)
        self._held = 0

    async def __call__(self, scope: dict, receive: Any, send: Any) -> None:
        if scope["type"] != "http" or scope["path"].startswith(FREE):
            return await self.app(scope, receive, send)
        headers = dict(scope.get("headers") or [])
        if not _has_body(headers) or _from_ci(scope["path"], headers):
            return await self._in_line(scope, receive, send)
        body = bytearray()
        try:
            refused = await self._take(headers, receive, body)
            if refused == "gone":
                return None
            if refused is not None:
                status, code, message = refused
                answer = JSONResponse(errors.body(code, message), status_code=status, headers={"Connection": "close"})
                return await answer(scope, receive, send)
            given = False

            async def replay() -> dict:
                nonlocal given
                if given:
                    return await receive()  # 다 준 뒤에는 폰이 끊었는지만 알린다
                given = True
                return {"type": "http.request", "body": bytes(body), "more_body": False}

            await self._in_line(scope, replay, send)
        finally:
            self._held -= len(body)

    async def _take(self, headers: dict[bytes, bytes], receive: Any, body: bytearray) -> Any:
        """요청 내용을 끝까지 받는다. None 다 받음 · "gone" 폰이 끊음 · 그 밖은 돌려줄 오류"""
        size = headers.get(b"content-length", b"")
        if size.isdigit() and int(size) > MAX_BODY:
            return errors.BODY_TOO_LARGE
        loop = asyncio.get_running_loop()
        until = loop.time() + TOTAL_S
        while True:
            try:
                msg = await asyncio.wait_for(receive(), max(0.0, min(IDLE_S, until - loop.time())))
            except TimeoutError:
                return errors.BODY_SLOW
            if msg["type"] == "http.disconnect":
                return "gone"
            chunk = msg.get("body", b"")
            body += chunk
            self._held += len(chunk)
            if len(body) > MAX_BODY:
                return errors.BODY_TOO_LARGE
            if len(body) > SMALL_BODY and self._held > HOLD_MAX:
                return errors.BODY_BUSY
            if not msg.get("more_body", False):
                return None

    async def _in_line(self, scope: dict, receive: Any, send: Any) -> None:
        loop = asyncio.get_running_loop()
        if loop is not self._loop:  # 시험은 이벤트 루프를 여러 번 새로 만든다(서버는 하나)
            self._loop, self._slots = loop, asyncio.Semaphore(MAX_AT_ONCE)
        async with self._slots:
            await self.app(scope, receive, send)
