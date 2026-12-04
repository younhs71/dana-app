"""다나 API (dana-api). 최소 배포 구조의 뼈대: 상태 확인, 기기 등록, 앱 판·화면 묶음.

업무 라우터(가족·약·기록·대화방·알림·동기화)는 데이터 모델 정의서가 나온 뒤 같은 모양으로 더한다.
"""

import hashlib
import hmac
import secrets
import time
from datetime import UTC, datetime, timedelta

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import appver, bundles
from .config import settings
from .db import get_db, ping, session_factory
from .models import AppPolicy, Device, WebBundle

app = FastAPI(title="dana-api", docs_url=None, redoc_url=None)
# 응답 압축(1KB 이상). 목록·동기화 응답의 전송 시간을 줄인다
app.add_middleware(GZipMiddleware, minimum_size=1024)
# 화면(WebView·보호자 웹)이 fetch로 바로 부른다. 쿠키는 쓰지 않는다(토큰은 Authorization 머리글)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings().cors_origins.split(",") if o.strip()],
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-Dana-App"],
    expose_headers=["Server-Timing"],
    max_age=86400,  # 사전 확인(OPTIONS)을 하루 동안 다시 하지 않게 → 왕복 한 번 절약
)

_SEEN_EVERY = timedelta(minutes=10)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _policy(db: Session) -> AppPolicy:
    return db.get(AppPolicy, 1) or AppPolicy(id=1, min_native=1, web_mode="AUTO")


@app.middleware("http")
async def timing(request: Request, call_next):  # noqa: ANN001, ANN201
    """서버 처리 시간을 Server-Timing 머리글로 낸다(앱·개발 도구에서 통신 시간과 나눠 볼 수 있게)."""
    t0 = time.perf_counter()
    response = await call_next(request)
    response.headers["Server-Timing"] = f"app;dur={(time.perf_counter() - t0) * 1000:.1f}"
    return response


@app.middleware("http")
async def min_version(request: Request, call_next):  # noqa: ANN001, ANN201
    ver = appver.parse(request.headers.get(appver.HEADER))
    if ver is not None and request.url.path.startswith("/v1/"):
        db = session_factory()()
        try:
            pol = _policy(db)
        finally:
            db.close()
        if appver.needs_update(request.url.path, ver, pol.min_native):
            return JSONResponse({"detail": "앱을 업데이트해 주세요", "min_native": pol.min_native}, status_code=426)
    return await call_next(request)


# ---- 상태 확인 ----

@app.get("/healthz")
def healthz() -> dict:
    return {"ok": True}


@app.get("/readyz")
def readyz() -> dict:
    if not ping():
        raise HTTPException(503, "DB 연결 안 됨")
    return {"ok": True}


@app.get("/v1/version")
def version() -> dict:
    return {"api": "v1", "build": settings().build}


# ---- 기기 ----

class DeviceOut(BaseModel):
    device_id: str
    token: str


class MeOut(BaseModel):
    device_id: str
    app_version: str | None


def current_device(
    authorization: str | None = Header(default=None),
    x_dana_app: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> Device:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "기기 토큰이 없습니다")
    dev = db.scalar(select(Device).where(Device.token_hash == _hash(authorization[7:].strip())))
    if dev is None or dev.revoked_at is not None:
        raise HTTPException(401, "등록되지 않았거나 해제된 기기입니다")
    now = datetime.now(UTC)
    changed = False
    last = dev.last_seen_at.replace(tzinfo=UTC) if dev.last_seen_at and dev.last_seen_at.tzinfo is None else dev.last_seen_at
    if last is None or now - last > _SEEN_EVERY:
        dev.last_seen_at = now
        changed = True
    if appver.parse(x_dana_app) and x_dana_app != dev.app_version:
        dev.app_version = x_dana_app
        changed = True
    if changed:
        db.commit()
    return dev


@app.post("/v1/devices", status_code=201, response_model=DeviceOut)
def register_device(x_dana_app: str | None = Header(default=None), db: Session = Depends(get_db)) -> DeviceOut:
    token = secrets.token_urlsafe(32)
    dev = Device(token_hash=_hash(token), app_version=x_dana_app if appver.parse(x_dana_app) else None)
    db.add(dev)
    db.commit()
    return DeviceOut(device_id=dev.id, token=token)


@app.get("/v1/me", response_model=MeOut)
def me(dev: Device = Depends(current_device)) -> MeOut:
    return MeOut(device_id=dev.id, app_version=dev.app_version)


# ---- 앱 판 · 화면 묶음 ----

@app.get("/v1/app/version")
def app_version(x_dana_app: str | None = Header(default=None), db: Session = Depends(get_db)) -> dict:
    """앱이 켜질 때 부른다. 받을 화면 묶음과 정책을 알려 준다.

    폰의 브리지 판보다 높은 min_bridge를 요구하는 묶음은 주지 않는다(그 폰은 APK가 먼저 올라와야 함).
    """
    pol = _policy(db)
    ver = appver.parse(x_dana_app)
    q = select(WebBundle).order_by(WebBundle.version.desc())
    if ver is not None:
        q = q.where(WebBundle.min_bridge <= ver.bridge)
    latest = db.scalars(q.limit(1)).first()
    web = None
    if latest is not None and pol.web_mode != "BUILTIN":
        web = {"version": latest.version, "sha256": latest.sha256, "min_bridge": latest.min_bridge, "signature": latest.signature}
    return {
        "policy": {"min_native": pol.min_native, "web_mode": pol.web_mode},
        "update_native": bool(ver and ver.native < pol.min_native),
        "web": web,
    }


@app.get("/v1/app/web/{version}.zip")
def web_bundle(version: int) -> Response:
    data = bundles.store().get(version)
    if data is None:
        raise HTTPException(404, "없는 화면 묶음")
    return Response(data, media_type="application/zip", headers={"Cache-Control": "public, max-age=31536000, immutable"})


def require_internal(x_dana_internal: str | None = Header(default=None)) -> None:
    secret = settings().internal_secret
    if not secret:
        raise HTTPException(404)
    if not x_dana_internal or not hmac.compare_digest(x_dana_internal, secret):
        raise HTTPException(403)


@app.post("/internal/app/web-bundle", status_code=201, dependencies=[Depends(require_internal)])
async def upload_web_bundle(
    version: int = Form(...),
    min_bridge: int = Form(...),
    sha256: str = Form(...),
    signature: str = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> dict:
    """CI(web 작업)가 서명한 묶음을 올린다. 서명 확인은 앱이 APK 안 공개키로 한다(서버를 믿지 않아도 되게)."""
    data = await file.read(bundles.MAX_BYTES + 1)
    if len(data) > bundles.MAX_BYTES:
        raise HTTPException(413, "10MB 초과")
    if bundles.sha256_hex(data) != sha256:
        raise HTTPException(400, "sha256 불일치")
    if version <= 0 or min_bridge <= 0:
        raise HTTPException(400, "판 번호가 잘못됨")
    if db.get(WebBundle, version) is not None:
        raise HTTPException(409, "이미 있는 판")
    bundles.store().put(version, data)
    db.add(WebBundle(version=version, sha256=sha256, min_bridge=min_bridge, signature=signature, size=len(data)))
    db.commit()
    return {"version": version}


class PolicyIn(BaseModel):
    min_native: int | None = None
    web_mode: str | None = None


@app.post("/internal/app/policy", dependencies=[Depends(require_internal)])
def set_policy(body: PolicyIn, db: Session = Depends(get_db)) -> dict:
    pol = db.get(AppPolicy, 1)
    if pol is None:
        pol = AppPolicy(id=1, min_native=1, web_mode="AUTO")
        db.add(pol)
    if body.min_native is not None:
        pol.min_native = max(1, body.min_native)
    if body.web_mode is not None:
        if body.web_mode not in ("AUTO", "BUILTIN"):
            raise HTTPException(400, "web_mode는 AUTO 또는 BUILTIN")
        pol.web_mode = body.web_mode
    db.commit()
    return {"min_native": pol.min_native, "web_mode": pol.web_mode}
