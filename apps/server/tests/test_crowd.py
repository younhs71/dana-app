"""12/26 서버 멈춤: 요청이 한꺼번에 몰려도 서버가 서로 막히지 않게 줄을 세운다. 시험 ID: AT-CRW-01~02."""

import asyncio

import anyio.to_thread


def test_crowd_waits_in_line_and_healthz_passes():
    """AT-CRW-01: 한꺼번에 도는 요청은 한도까지, 나머지는 기다렸다 모두 끝난다. healthz는 줄을 안 선다"""
    from dana.crowd import MAX_AT_ONCE, CrowdMiddleware

    now = {"in": 0, "most": 0, "done": 0}

    async def go() -> None:
        gate = asyncio.Event()

        async def app(scope: dict, _receive, _send) -> None:  # noqa: ANN001
            if scope["path"] == "/healthz":
                return
            now["in"] += 1
            now["most"] = max(now["most"], now["in"])
            await gate.wait()
            now["in"] -= 1
            now["done"] += 1

        mw = CrowdMiddleware(app)

        def call(path: str):  # noqa: ANN202
            return mw({"type": "http", "path": path}, None, None)

        crowd = [asyncio.create_task(call("/v1/me")) for _ in range(MAX_AT_ONCE * 3)]
        await asyncio.sleep(0.05)
        assert now["in"] == MAX_AT_ONCE
        await asyncio.wait_for(call("/healthz"), 1)
        gate.set()
        await asyncio.gather(*crowd)
        # 스레드 자리가 넉넉히 남아야 DB 연결을 쥔 요청이 일을 이어 간다
        assert anyio.to_thread.current_default_thread_limiter().total_tokens >= MAX_AT_ONCE * 2

    asyncio.run(go())
    assert (now["most"], now["done"]) == (MAX_AT_ONCE, MAX_AT_ONCE * 3)


def test_crowd_is_wired_in():
    """AT-CRW-02: 서버에 실제로 걸려 있다"""
    from dana.crowd import CrowdMiddleware
    from dana.main import app

    assert any(m.cls is CrowdMiddleware for m in app.user_middleware)


def _post(path: str = "/v1/sync/push", size: int | None = None, extra: list | None = None) -> dict:
    headers = [(b"content-length", str(size).encode())] if size is not None else [(b"transfer-encoding", b"chunked")]
    return {"type": "http", "method": "POST", "path": path, "headers": headers + (extra or [])}


def _run(scope: dict, parts: list[bytes], *, stall: bool = False, app=None):  # noqa: ANN001, ANN202
    """parts를 나눠 보낸다. stall이면 끝을 보내지 않고 멈춘다. (앱이 받은 내용, 답 상태)"""
    from dana.crowd import CrowdMiddleware

    got: list[bytes] = []
    status: list[int] = []

    async def echo(_scope, receive, _send) -> None:  # noqa: ANN001
        more = True
        while more:
            m = await receive()
            got.append(m["body"])
            more = m["more_body"]

    async def go() -> int:
        left = list(parts)

        async def receive() -> dict:
            if not left:
                await asyncio.Event().wait()
            b = left.pop(0)
            return {"type": "http.request", "body": b, "more_body": bool(left) or stall}

        async def send(m: dict) -> None:
            if m["type"] == "http.response.start":
                status.append(m["status"])

        mw = CrowdMiddleware(app or echo)
        await asyncio.wait_for(mw(scope, receive, send), 5)
        return mw._held

    assert asyncio.run(go()) == 0  # 들고 있던 양은 늘 돌려놓는다
    return b"".join(got), status


def test_slow_sender_does_not_take_a_slot(monkeypatch):  # noqa: ANN001
    """AT-CRW-03: 보내다 만 요청이 한도보다 많아도 다른 요청은 바로 처리된다"""
    from dana import crowd

    done: list[str] = []

    async def go() -> None:
        async def app(scope, _receive, _send) -> None:  # noqa: ANN001
            done.append(scope["path"])

        async def never() -> dict:
            await asyncio.Event().wait()
            return {}

        async def send(_m: dict) -> None: ...

        mw = crowd.CrowdMiddleware(app)
        slow = [asyncio.create_task(mw(_post(size=100), never, send)) for _ in range(crowd.MAX_AT_ONCE * 3)]
        await asyncio.sleep(0.05)
        await asyncio.wait_for(mw({"type": "http", "path": "/v1/me"}, never, send), 1)
        for t in slow:
            t.cancel()

    asyncio.run(go())
    assert done == ["/v1/me"]


def test_body_arrives_whole_and_limits(monkeypatch):  # noqa: ANN001
    """AT-CRW-04: 나눠 온 내용은 그대로 전해지고, 너무 크거나 멈추거나 몰리면 정한 답을 준다"""
    from dana import crowd

    assert _run(_post(), [b"ab", b"", b"cd"]) == (b"abcd", [])
    assert _run(_post(size=crowd.MAX_BODY + 1), [b"x"]) == (b"", [413])
    monkeypatch.setattr(crowd, "MAX_BODY", 10)
    assert _run(_post(), [b"x" * 8, b"x" * 8]) == (b"", [413])  # 크기를 알리지 않고 보내도
    monkeypatch.setattr(crowd, "SMALL_BODY", 4)
    monkeypatch.setattr(crowd, "HOLD_MAX", 6)
    assert _run(_post(), [b"x" * 4]) == (b"xxxx", [])
    assert _run(_post(), [b"x" * 8]) == (b"", [503])
    monkeypatch.setattr(crowd, "IDLE_S", 0.02)
    assert _run(_post(size=3), [b"x"], stall=True) == (b"", [408])


def test_ci_upload_streams_through(monkeypatch):  # noqa: ANN001
    """AT-CRW-05: CI가 비밀 머리글로 올리는 큰 파일은 한도 없이 흘려보내고, 비밀이 틀리면 한도를 지킨다"""
    from dana import crowd
    from dana.config import settings

    monkeypatch.setattr(settings(), "internal_secret", "s" * 20)
    monkeypatch.setattr(crowd, "MAX_BODY", 4)
    path = "/internal/app/releases"
    ok, bad = [(b"x-dana-internal", b"s" * 20)], [(b"x-dana-internal", b"no")]
    assert _run(_post(path, 8, ok), [b"abcd", b"efgh"]) == (b"abcdefgh", [])
    assert _run(_post(path, 8, bad), [b"abcd", b"efgh"]) == (b"", [413])
