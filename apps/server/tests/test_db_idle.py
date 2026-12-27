"""D-1226-01: DB로 가는 놀던 연결이 말없이 끊겨도 폰 요청(모두 지우기 등)이 20초를 넘기지 않게."""

import asyncio
import threading

import httpx
import pytest
from fastapi.testclient import TestClient

from dana import main
from tests.test_people_sync import family  # noqa: F401


def test_slow_db_does_not_freeze_other_requests(client, monkeypatch):  # noqa: ANN001, ARG001
    """앱 판 확인(DB)이 멈춰 있어도 DB를 안 쓰는 요청은 바로 답한다(전에는 서버 전체가 같이 멈춤)."""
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


@pytest.mark.scenario("IT-R-137E")
def test_db_cut_gives_5xx_without_health_data_and_recovers(family, monkeypatch, caplog):  # noqa: ANN001, F811
    """DB 연결이 끊기면 5xx(정해진 오류 JSON), 로그에 건강 정보가 없고, 다시 이어지면 정상."""
    from sqlalchemy.exc import OperationalError
    from sqlalchemy.orm import Session

    mom = family["mom"]
    c = TestClient(main.app, raise_server_exceptions=False)
    ok = c.get("/v1/support/tickets", headers=mom.h)
    assert ok.status_code == 200

    def cut(*_a, **_k):  # noqa: ANN002, ANN003, ANN202
        raise OperationalError("select", {}, Exception("server closed the connection"))

    with monkeypatch.context() as m:
        m.setattr(Session, "execute", cut)
        m.setattr(Session, "scalars", cut)
        m.setattr(Session, "scalar", cut)
        m.setattr(Session, "get", cut)
        with caplog.at_level("DEBUG"):
            r = c.get("/v1/support/tickets", headers=mom.h)
    assert r.status_code >= 500 and r.json()["code"]
    assert "하늘" not in caplog.text and "약A" not in caplog.text
    assert c.get("/v1/support/tickets", headers=mom.h).status_code == 200
