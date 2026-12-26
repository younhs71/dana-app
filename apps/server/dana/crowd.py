"""요청이 한꺼번에 몰릴 때 서버가 스스로 멈추지 않게(12/26 00:20 · 00:48 서버 멈춤의 원인).

요청 하나는 '일할 자리(스레드, 40개)'와 'DB 연결(가장 많이 4개)'을 번갈아 잡는다. 몰린 요청이 자리를 모두 차지한 채
DB 연결을 기다리면, 연결을 쥔 요청은 일을 이어 갈 자리가 없어 서로 30초씩 기다린다(서로 막힘). 그동안 /healthz도
답하지 못해 Azure가 서버를 껐다 켠다. 그래서 한꺼번에 처리하는 요청을 자리 수의 절반으로 묶고 나머지는 줄을 세운다.
줄 서는 요청은 자리도 연결도 쓰지 않는다.
"""

import asyncio
from typing import Any

MAX_AT_ONCE = 20  # 스레드 자리(anyio 기본 40)보다 넉넉히 작게
FREE = ("/healthz", "/download")  # 살아 있는지 보기 · 오래 걸리는 APK 내려받기는 줄을 세우지 않는다


class CrowdMiddleware:
    def __init__(self, app: Any) -> None:
        self.app = app
        self._loop: asyncio.AbstractEventLoop | None = None
        self._slots = asyncio.Semaphore(MAX_AT_ONCE)

    async def __call__(self, scope: dict, receive: Any, send: Any) -> None:
        if scope["type"] != "http" or scope["path"].startswith(FREE):
            return await self.app(scope, receive, send)
        loop = asyncio.get_running_loop()
        if loop is not self._loop:  # 시험은 이벤트 루프를 여러 번 새로 만든다(서버는 하나)
            self._loop, self._slots = loop, asyncio.Semaphore(MAX_AT_ONCE)
        async with self._slots:
            await self.app(scope, receive, send)
