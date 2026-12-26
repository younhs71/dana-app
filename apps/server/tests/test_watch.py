"""서버 지켜보기 기록(watch.py, 희성님 12/26 01:21): 멈춤 · 느림 · 끊김이 까닭과 함께 남고, 번호 · 글은 안 남게."""

import asyncio
import re
import time

import httpx
import pytest
import sqlalchemy as sa

from tests.conftest import SECRET


def _events() -> list:
    from dana.db import session_factory
    from dana.models import EventTrace

    with session_factory()() as s:
        q = sa.select(EventTrace).where(EventTrace.event_id.like("server:%")).order_by(EventTrace.at)
        return list(s.scalars(q))


@pytest.fixture
def w(client, monkeypatch):  # noqa: ANN001, ANN201, ARG001
    from dana import watch

    for k, v in {"TICK_S": 0.05, "STALL_S": 0.4, "SLOW_S": 0.4, "ALIVE_S": 0.3}.items():
        monkeypatch.setattr(watch, k, v)
    fresh = watch.Watch()
    monkeypatch.setattr(watch, "watch", fresh)
    return fresh


def test_boot_alive_stop_and_unclean_restart(w):  # noqa: ANN001
    async def life(clean: bool) -> None:
        await w.start()
        await asyncio.sleep(0.6)
        if clean:
            await w.stop()
        else:  # 갑자기 꺼짐: server_stop 없이 끝
            w._stop.set()
            await asyncio.to_thread(w.flush)

    asyncio.run(life(False))
    asyncio.run(life(True))
    rows = _events()
    steps = [r.step for r in rows]
    assert steps.count("server_boot") == 2 and steps.count("server_stop") == 1 and "server_alive" in steps
    boots = [r.ref for r in rows if r.step == "server_boot"]
    assert "prev=none" in boots[0] and "prev=server_alive/" in boots[1]
    assert len({r.event_id for r in rows}) == 2


def test_stall_names_the_line(w):  # noqa: ANN001
    async def go() -> None:
        await w.start()
        await asyncio.sleep(0.2)
        time.sleep(1.0)  # noqa: ASYNC251 — 이벤트 루프를 일부러 멈춘다
        await asyncio.sleep(0.4)
        await w.stop()

    asyncio.run(go())
    refs = [r.ref for r in _events() if r.step == "server_stall"]
    assert len(refs) == 2 and refs[0].startswith("start") and refs[1].startswith("end 1.")
    assert "test_watch.py:" in refs[0]


def test_slow_and_cut_requests(w):  # noqa: ANN001
    from dana.watch import WatchMiddleware

    async def slow(scope, receive, send) -> None:  # noqa: ANN001
        await asyncio.sleep(0.7)
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b""})

    async def go() -> None:
        await w.start()
        async with httpx.AsyncClient(transport=httpx.ASGITransport(WatchMiddleware(slow)), base_url="http://t") as c:
            await c.post("/v1/people/1b7c9d3e-0000-4000-8000-000000000000/erase")
            with pytest.raises(TimeoutError):
                await asyncio.wait_for(c.get("/v1/me"), 0.2)
        await w.stop()

    asyncio.run(go())
    got = {r.step: r.ref for r in _events()}
    assert got["server_slow"].startswith("POST /v1/people 0.")
    assert got["server_stuck"].startswith("POST /v1/people")
    assert got["server_cut"].startswith("GET /v1/me 0.")
    assert not any(re.search(r"[0-9a-f]{8}-", r.ref or "") for r in _events())


def test_db_down_is_kept_and_written_later(w, monkeypatch):  # noqa: ANN001
    """DB가 끊긴 동안의 기록은 기억해 두었다가 이어지면 쓴다. 오류는 종류만"""

    async def go() -> None:
        await w.start()
        with monkeypatch.context() as m:
            m.setattr(w, "flush", lambda: (_ for _ in ()).throw(OSError("down")))
            ctx = type("C", (), {"original_exception": OSError("host=secret"), "is_disconnect": True})()
            w.db_error(ctx)
            await asyncio.sleep(0.3)
            assert any(r["step"] == "server_db" for r in w.queue)
        await w.stop()

    asyncio.run(go())
    ref = next(r.ref for r in _events() if r.step == "server_db")
    assert ref == "OSError -" and not w.queue


def test_off_by_default_and_in_diag(client, w):  # noqa: ANN001
    client.get("/v1/version")
    assert not w.queue and not _events()
    w.on, w.run = True, "server:12345678"
    w.note("server_stall", "start")
    w.note("server_alive", "rss=90MB", ok=True)
    w.on = False
    w.flush()
    r = client.post(
        "/internal/diag", headers={"X-Dana-Internal": SECRET}, json={"query": "server", "reason": "시험"}
    ).json()["tables"]
    assert [e["step"] for e in r["server_event"]] == ["server_stall"]
    assert [e["step"] for e in r["server_alive"]] == ["server_alive"]
