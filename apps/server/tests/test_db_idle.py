"""D-1226-01: DB로 가는 놀던 연결이 말없이 끊겨도 폰 요청(모두 지우기 등)이 20초를 넘기지 않게."""

import asyncio
import threading

import httpx


def test_slow_db_does_not_freeze_other_requests(client, monkeypatch):  # noqa: ANN001, ARG001
    """앱 판 확인(DB)이 멈춰 있어도 DB를 안 쓰는 요청은 바로 답한다(전에는 서버 전체가 같이 멈춤)."""
    from dana import main

    real, gate, entered = main._load_policy, threading.Event(), threading.Event()

    def stuck():  # noqa: ANN202
        entered.set()
        gate.wait(10)
        return real()

    monkeypatch.setattr(main, "_load_policy", stuck)

    async def go() -> tuple[int, int]:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(main.app), base_url="http://t") as c:
            slow = asyncio.create_task(c.get("/v1/app/version", headers={"X-Dana-App": "n904.w953.b5"}))
            try:
                while not entered.is_set():
                    await asyncio.sleep(0.01)
                quick = await asyncio.wait_for(c.get("/healthz"), 3)
                assert not slow.done()
            finally:
                gate.set()
            return quick.status_code, (await slow).status_code

    assert asyncio.run(go()) == (200, 200)


def test_pg_connections_do_not_outlive_azure_idle_cut(monkeypatch):  # noqa: ANN001
    """PostgreSQL 연결은 Azure가 놀린 연결을 버리는 4분 전에 갈고, 끊긴 길은 폰 기다림(20초) 안에 알아챈다."""
    from dana import config, db

    monkeypatch.setenv("DANA_DATABASE_URL", "postgresql+psycopg://u:p@localhost:1/x")
    config.settings.cache_clear()
    db.engine.cache_clear()
    try:
        eng = db.engine()
        assert eng.pool._recycle < 240
        _, kw = eng.dialect.create_connect_args(eng.url)
        assert "connect_timeout" not in kw  # 주소가 아니라 connect_args로 준다
        assert db.PG_CONNECT["tcp_user_timeout"] < 20_000
        assert db.PG_CONNECT["connect_timeout"] < 20
        eng.dispose()
    finally:
        config.settings.cache_clear()
        db.engine.cache_clear()
