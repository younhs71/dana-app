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
