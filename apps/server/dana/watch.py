"""서버 지켜보기 기록(희성님 12/26 01:21 "로그가 부족하다면 로그를 추가해야해").

서버가 멈추거나 DB와 끊겼을 때 '언제 · 얼마나 · 무엇을 하다가'를 나중에 알 수 있게 event_trace에 남긴다.
새 표는 없다(더하기만 하는 운영 이력 표, 90일 뒤 tick이 지움). 사건 ID는 서버가 한 번 켜질 때마다 server:<8자>.

단계(step)
- server_boot   켜짐. ref에 배포 커밋과 바로 앞 기록(prev=server_stop이 아니면 갑자기 꺼진 것)
- server_stop   배포 등으로 순서대로 꺼짐
- server_alive  5분마다 살아 있음. 메모리 · 그동안 요청 수 · 가장 길게 멈춘 시간
- server_stall  이벤트 루프가 멈춤(= 서버 전체가 답을 못 함). 멈춘 자리(코드 줄)
- server_stuck  요청 하나가 오래 안 끝남. 붙잡힌 자리(코드 줄)
- server_slow   오래 걸려 끝난 요청
- server_cut    답을 주기 전에 폰이 끊은 요청(앱은 20초에 끊고 '인터넷에 연결되면…'을 띄운다)
- server_db     DB 연결 오류(종류 · SQLSTATE만)

주소는 앞 두 마디(/v1/people)만, 오류는 종류 이름만 남긴다. 사람 · 기기 번호 · 이름 · 글 · DB 주소는 남기지 않는다.
DB가 끊긴 동안에도 잃지 않게 기억해 두었다가 이어지면 쓰고, 같은 내용을 표준 출력에도 한 줄 찍는다.
켜는 곳은 start.sh(DANA_WATCH=1)뿐이라 시험 · 작업(jobs)에서는 돌지 않는다.
"""

import asyncio
import itertools
import json
import logging
import sys
import threading
import time
import uuid
from collections import deque
from datetime import datetime
from types import FrameType
from typing import Any

import sqlalchemy as sa
from sqlalchemy.engine import ExceptionContext
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool

from . import db as dbm
from . import history
from .config import settings
from .models import EventTrace

log = logging.getLogger("dana.watch")

TICK_S = 1.0  # 살피는 간격
STALL_S = 3.0  # 이벤트 루프가 이만큼 답이 없으면 '서버 전체 멈춤'
SLOW_S = 5.0  # 요청이 이만큼 걸리면 남긴다
ALIVE_S = 300.0  # 살아 있음 간격
KEEP_MAX = 500  # DB가 끊긴 동안 기억해 둘 줄 수(넘으면 오래된 것부터 버린다)


def where(frame: FrameType | None) -> str:
    """멈춘 자리: 우리 코드 줄(안쪽부터 2개)과 맨 안쪽 줄. 예: 'db.py:66<deps.py:31 @selectors.py:415'"""
    inner, ours = "", []
    while frame is not None:
        name = f"{frame.f_code.co_filename.rsplit('/', 1)[-1]}:{frame.f_lineno}"
        inner = inner or name
        if "/dana/" in frame.f_code.co_filename and not frame.f_code.co_filename.endswith("/watch.py"):
            ours.append(name)
        frame = frame.f_back
    return f"{'<'.join(ours[:2]) or '-'} @{inner or '-'}"


def rss_mb() -> int:
    try:
        with open("/proc/self/statm") as f:
            return int(f.read().split()[1]) * 4096 // 1_048_576
    except (OSError, ValueError, IndexError):
        return 0


class Watch:
    def __init__(self) -> None:
        self.on = False
        self.run = ""
        self.queue: deque[dict[str, Any]] = deque(maxlen=KEEP_MAX)
        self.busy: dict[int, dict[str, Any]] = {}
        self._ids = itertools.count()
        self._stop = threading.Event()
        self._wake = threading.Event()
        self._writing = threading.Lock()
        self._threads: list[threading.Thread] = []
        self._engine: sa.Engine | None = None
        self._beat = 0.0
        self._loop_thread = 0
        self._lag = 0.0
        self._count = 0

    # ── 남기기 ──

    def note(self, step: str, ref: str, *, ok: bool = False, at: datetime | None = None) -> None:
        if not self.on:
            return
        row = {"event_id": self.run, "step": step, "ref": ref[:80], "ok": ok, "at": at or history.now()}
        self.queue.append(row)
        print(json.dumps({"watch": step, "run": self.run, "ref": ref[:80]}, ensure_ascii=False), flush=True)
        if step != "server_alive":
            self._wake.set()

    def flush(self) -> None:
        """기억해 둔 줄을 DB에. 풀을 쓰지 않고 새 연결로 — 풀의 연결이 죽었거나 다 찼을 때도 남기려고"""
        with self._writing:  # 쓰는 스레드와 끄는 쪽이 같은 줄을 두 번 쓰지 않게
            rows = list(self.queue)
            if not rows:
                return
            if self._engine is None:
                self._engine = dbm.make_engine(poolclass=NullPool)
            with Session(self._engine) as s:
                for r in rows:
                    history.trace(s, r["event_id"], r["step"], ok=r["ok"], ref=r["ref"], at=r["at"])
                s.commit()
            done = {id(r) for r in rows}
            while self.queue and id(self.queue[0]) in done:
                self.queue.popleft()

    def _writer(self) -> None:
        while not self._stop.is_set():
            self._wake.wait(30)
            self._wake.clear()
            try:
                self.flush()
            except Exception as e:  # noqa: BLE001 — 못 쓰면 기억해 두고 다시
                log.warning("watch 쓰기 미룸 %s", type(e).__name__)
                self._stop.wait(5)

    # ── 살피기 ──

    def _beat_now(self) -> None:
        self._beat = time.monotonic()

    def _monitor(self, loop: asyncio.AbstractEventLoop) -> None:
        stalled: dict[str, Any] | None = None
        alive_at = time.monotonic()
        while not self._stop.wait(TICK_S):
            now = time.monotonic()
            lag = now - self._beat
            self._lag = max(self._lag, lag)
            if lag >= STALL_S and stalled is None:
                spot = where(sys._current_frames().get(self._loop_thread))
                stalled = {"spot": spot, "from": self._beat, "at": history.now()}
                self.note("server_stall", f"start busy={len(self.busy)} {spot}", at=stalled["at"])
            elif lag < STALL_S and stalled is not None:
                self.note("server_stall", f"end {self._beat - stalled['from']:.1f}s {stalled['spot']}")
                stalled = None
            self._stuck(now)
            if now - alive_at >= ALIVE_S:
                alive_at = now
                self.note("server_alive", f"rss={rss_mb()}MB req={self._count} lag={self._lag:.1f}s", ok=True)
                self._lag, self._count = 0.0, 0
            try:
                loop.call_soon_threadsafe(self._beat_now)
            except RuntimeError:  # 루프가 닫힘 = 꺼지는 중
                return

    def _stuck(self, now: float) -> None:
        late = [b for b in list(self.busy.values()) if not b["told"] and now - b["t0"] >= SLOW_S]
        if not late:
            return
        me = {t.ident for t in self._threads}
        spots = [
            w
            for tid, f in sys._current_frames().items()
            if tid not in me and tid != self._loop_thread and not (w := where(f)).startswith("-")
        ]
        for b in late:
            b["told"] = True
            self.note("server_stuck", f"{b['name']} {now - b['t0']:.0f}s+ {' | '.join(spots[:2]) or '-'}")

    # ── 켜고 끄기 ──

    def _boot_ref(self) -> str:
        """바로 앞 기록이 무엇이었나. server_stop이 아니면 갑자기 꺼졌거나 아직 앞 서버가 도는 중(배포 겹침)"""
        prev = "?"
        try:
            with Session(dbm.engine()) as s:
                q = (
                    sa.select(EventTrace.step, EventTrace.at)
                    .where(EventTrace.event_id.like("server:%"))
                    .order_by(EventTrace.at.desc())
                    .limit(1)
                )
                last = s.execute(q).first()
                prev = "none"
                if last is not None:
                    gap = (history.now() - (history.aware(last.at) or history.now())).total_seconds()
                    prev = f"{last.step}/{gap:.0f}s"
        except Exception as e:  # noqa: BLE001 — 기록 때문에 서버가 안 켜지면 안 된다
            prev = type(e).__name__
        return f"build={settings().build[:8]} prev={prev} rss={rss_mb()}MB"

    async def start(self) -> None:
        self.on, self.run = True, f"server:{uuid.uuid4().hex[:8]}"
        self._stop.clear()
        self._loop_thread = threading.get_ident()
        self._beat_now()
        self.note("server_boot", await asyncio.to_thread(self._boot_ref), ok=True)
        loop = asyncio.get_running_loop()
        self._threads = [
            threading.Thread(target=self._monitor, args=(loop,), name="dana-watch", daemon=True),
            threading.Thread(target=self._writer, name="dana-watch-db", daemon=True),
        ]
        for t in self._threads:
            t.start()

    async def stop(self) -> None:
        if not self.on:
            return
        self.note("server_stop", f"rss={rss_mb()}MB req={self._count}", ok=True)
        self.on = False
        self._stop.set()
        self._wake.set()
        for t in self._threads:
            await asyncio.to_thread(t.join, 3)
        try:
            await asyncio.wait_for(asyncio.to_thread(self.flush), 8)
        except Exception as e:  # noqa: BLE001
            log.warning("watch 마지막 쓰기 실패 %s", type(e).__name__)

    # ── 요청 ──

    def begin(self, method: str, path: str) -> int:
        n = next(self._ids)
        self._count += 1
        self.busy[n] = {"name": f"{method} {history.route_group(path)}", "t0": time.monotonic(), "told": False}
        return n

    def end(self, n: int, *, answered: bool, cut: bool) -> None:
        b = self.busy.pop(n)
        took = time.monotonic() - b["t0"]
        if cut and not answered:
            self.note("server_cut", f"{b['name']} {took:.1f}s")
        elif took >= SLOW_S:
            self.note("server_slow", f"{b['name']} {took:.1f}s")

    def db_error(self, ctx: ExceptionContext) -> None:
        """연결이 끊긴 오류만. 글(메시지)에는 주소가 섞일 수 있어 종류 이름과 SQLSTATE만"""
        e = ctx.original_exception
        if ctx.is_disconnect or type(e).__name__ in ("OperationalError", "ConnectionTimeout", "InterfaceError"):
            ping = " ping" if getattr(ctx, "is_pre_ping", False) else ""
            self.note("server_db", f"{type(e).__name__} {getattr(e, 'sqlstate', None) or '-'}{ping}")


watch = Watch()


class WatchMiddleware:
    """CORS 바로 안쪽(ASGI 그대로). 답을 바꾸지 않고 시작 · 끝 · 폰이 끊음만 본다"""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: dict, receive: Any, send: Any) -> None:
        if scope["type"] != "http" or not watch.on:
            return await self.app(scope, receive, send)
        seen = {"answered": False, "cut": False}

        async def recv() -> dict:
            msg = await receive()
            if msg["type"] == "http.disconnect" and not seen["answered"]:
                seen["cut"] = True
            return msg

        async def snd(msg: dict) -> None:
            if msg["type"] == "http.response.start" and not seen["cut"]:
                seen["answered"] = True
            await send(msg)

        n = watch.begin(scope["method"], scope["path"])
        try:
            await self.app(scope, recv, snd)
        except asyncio.CancelledError:
            seen["cut"] = True
            raise
        finally:
            watch.end(n, answered=seen["answered"], cut=seen["cut"])
