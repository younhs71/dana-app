"""다나 API (dana-api) 조립: 미들웨어, 오류 처리, 도메인 라우터.

도메인마다 routers/<도메인>.py 하나. 새 도메인(가족·약·기록·대화방·알림·동기화)도 같은 모양으로 더한다(개발표준 3.1).
"""

import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import appver, errors, history
from .config import settings
from .crowd import CrowdMiddleware
from .db import session_factory
from .routers import (
    admin_api,
    app_version,
    auto,
    community,
    community_guard,
    community_notify,
    community_posts,
    community_talk,
    devices,
    diag,
    download,
    drugs,
    family_memo,
    health,
    identity,
    jobs,
    legal,
    links,
    metrics,
    notices,
    people,
    photos,
    support,
    sync,
    transfers,
)
from .routers.admin_api import web as admin_web
from .watch import WatchMiddleware, watch

log = logging.getLogger("dana.api")


@asynccontextmanager
async def lifespan(_: FastAPI):  # noqa: ANN201
    """서버 지켜보기 기록(watch.py). start.sh가 켠다"""
    if settings().watch:
        await watch.start()
    yield
    await watch.stop()


app = FastAPI(title="dana-api", docs_url=None, redoc_url=None, lifespan=lifespan)

app.add_exception_handler(errors.DanaError, errors.dana_error_handler)
app.add_exception_handler(StarletteHTTPException, errors.http_error_handler)
app.add_exception_handler(RequestValidationError, errors.validation_error_handler)

# 응답 압축(1KB 이상). 목록·동기화 응답의 전송 시간을 줄인다
app.add_middleware(GZipMiddleware, minimum_size=1024)


@app.middleware("http")
async def add_server_timing(request: Request, call_next):  # noqa: ANN001, ANN201
    """서버 처리 시간을 Server-Timing 머리글로 낸다(통신 시간과 나눠 볼 수 있게)."""
    started = time.perf_counter()
    response = await call_next(request)
    response.headers["Server-Timing"] = f"app;dur={(time.perf_counter() - started) * 1000:.1f}"
    return response


def _load_policy():  # noqa: ANN202
    db = session_factory()()
    try:
        return app_version.load_policy(db)
    finally:
        db.close()


def _tally(status: int | str, path: str) -> None:
    try:
        with session_factory()() as db:
            history.tally(db, status, path)
    except Exception:  # noqa: BLE001 — 세기가 실패해도(DB가 끊겨도) 응답은 그대로
        log.warning("error_tally 실패")


@app.middleware("http")
async def enforce_min_version(request: Request, call_next):  # noqa: ANN001, ANN201
    """앱 판이 정책보다 낮으면 업무 요청에 426. 판 머리글이 없는 요청(보호자 웹·운영 도구)은 통과."""
    ver = appver.parse(request.headers.get(appver.HEADER))
    if ver is not None and request.url.path.startswith("/v1/"):
        policy = await run_in_threadpool(_load_policy)  # DB가 늦어도 다른 요청(healthz 포함)이 멈추지 않게
        least = appver.min_native(policy, ver)
        if appver.needs_update(request.url.path, ver, least):
            status, code, message = errors.UPDATE_REQUIRED
            request.state.dana_code = code  # A6 ⑫ 7일 건수
            return JSONResponse(errors.body(code, message, min_native=least), status_code=status)
    return await call_next(request)


app.include_router(health.router)
app.include_router(devices.router)
app.include_router(app_version.router)
app.include_router(people.router)
app.include_router(photos.router)
app.include_router(family_memo.router)
app.include_router(transfers.router)
app.include_router(identity.router)
app.include_router(sync.router)
app.include_router(jobs.router)
app.include_router(links.router)
app.include_router(download.router)
app.include_router(metrics.router)
app.include_router(drugs.router)
app.include_router(support.router)
app.include_router(auto.router)
app.include_router(diag.router)
app.include_router(legal.router)
app.include_router(notices.router)
app.include_router(community.router)
app.include_router(community_talk.router)
app.include_router(community_posts.router)
app.include_router(community_guard.router)
app.include_router(community_notify.router)
app.include_router(admin_api.router)

if settings().faults_on:  # DEC-012: SQLite 시험 서버를 DANA_TEST_FAULTS=1로 띄웠을 때만
    from .routers import test_faults

    app.include_router(test_faults.router)

    app.middleware("http")(test_faults.apply)


@app.middleware("http")
async def admin_host_gate(request: Request, call_next):  # noqa: ANN001, ANN201
    """관리자 화면 · /admin/api는 관리자 이름(dana-admin)으로만(SRV-ADM-20)."""
    return await admin_web.gate(request, call_next)


@app.middleware("http")
async def unhandled_as_json(request: Request, call_next):  # noqa: ANN001, ANN201
    """잡히지 않은 오류도 CORS 안쪽에서 JSON 500으로(D-006). 바깥 ServerErrorMiddleware가 내면 CORS 머리글이 없어
    WebView fetch가 '연결 안 됨'으로 보고 화면이 서버 오류를 연결 문제로 안내한다."""
    try:
        return await call_next(request)
    except Exception:  # noqa: BLE001
        log.exception("unhandled %s %s", request.method, request.url.path)
        status, code, message = errors.SERVER_ERROR
        return JSONResponse(errors.body(code, message), status_code=status)


@app.middleware("http")
async def count_server_errors(request: Request, call_next):  # noqa: ANN001, ANN201
    """A1 상태판(희성님 12/13 카드 A): 5xx를 시간 · 상태 · 경로 묶음으로 센다(error_tally).
    내용 · 주소 값은 남기지 않음"""
    response = await call_next(request)
    # A6 ⑫: 업무 오류 코드(4xx, 예: FAM0004)도 코드별로 센다. 관리자 API 자신의 코드(ADM)는 세지 않는다
    code = getattr(request.state, "dana_code", None)
    code = code if code and not code.startswith("ADM") and response.status_code < 500 else None
    if response.status_code >= 500 or code:
        await run_in_threadpool(_tally, code or response.status_code, request.url.path)
    return response


# 몰린 요청은 줄을 세운다(crowd.py). 지켜보기 기록 안쪽이라 줄 서서 기다린 시간도 느린 요청으로 남는다
app.add_middleware(CrowdMiddleware)

# 지켜보기 기록(watch.py): CORS 바로 안쪽에서 요청 하나가 실제로 걸린 시간을 잰다. 답은 바꾸지 않는다
app.add_middleware(WatchMiddleware)

# 화면(WebView·보호자 웹)이 fetch로 바로 부른다. 쿠키는 쓰지 않는다(토큰은 Authorization 머리글).
# CORS는 **맨 마지막에 더해 맨 바깥**에 둔다(D-006): 426(판 정책)·오류 주입·500처럼 다른 미들웨어가 바로 돌려주는
# 응답에도 CORS 머리글이 붙어야 화면이 상태 코드를 읽고 연결 문제와 서버 오류를 나눠 안내할 수 있다.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in f"{settings().cors_origins},{settings().ios_origin}".split(",") if o.strip()],
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-Dana-App"],
    expose_headers=["Server-Timing"],
    max_age=86400,  # 사전 확인(OPTIONS)을 하루 동안 다시 하지 않게 → 왕복 한 번 절약
)
