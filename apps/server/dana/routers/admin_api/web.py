"""관리자 이름 나누기(SRV-ADM-20): 관리자 화면과 /admin/api는 admin_host로 들어올 때만.

- admin_host가 아닌 이름(기본 주소 · dana-api · dana)으로 /admin/api를 부르면 404(있는 줄도 모르게).
- admin_host로 들어오면 /admin/api · /healthz · /readyz 밖의 경로는 빌드한 관리자 화면(SPA)을 내려준다.
  화면 파일 자체는 비밀이 아니고, 데이터는 모두 /admin/api가 JWT를 확인한 뒤에만 준다.
"""

import mimetypes
from collections.abc import Awaitable, Callable
from pathlib import Path

from fastapi import Request
from fastapi.responses import FileResponse, JSONResponse, Response

from ... import errors
from ...config import settings

# 홈 화면 설치(관리자 웹 앱, 오류 신고 자동 처리 설계안 v4.0): 웹 앱 정보 파일 종류
mimetypes.add_type("application/manifest+json", ".webmanifest")

API = "/admin/api"
_PASS = ("/healthz", "/readyz")
_HEADERS = {
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
}


def _host(request: Request) -> str:
    return request.headers.get("host", "").split(":")[0].strip().lower()


def is_admin_host(request: Request) -> bool:
    s = settings()
    return s.admin_on and bool(s.admin_host) and _host(request) == (s.admin_host or "").lower()


def _not_found() -> JSONResponse:
    status, code, message = errors.NOT_FOUND
    return JSONResponse(errors.body(code, message), status_code=status)


def _static(path: str) -> Response:
    root = Path(settings().admin_static_dir).resolve()
    index = root / "index.html"
    if not index.is_file():
        return _not_found()
    rel = path.lstrip("/")
    if rel:
        f = (root / rel).resolve()
        if f.is_relative_to(root) and f.is_file():
            # 빌드 파일 이름에 해시가 붙은 것(assets/)은 오래 둬도 된다
            cache = "public, max-age=31536000, immutable" if rel.startswith("assets/") else "no-cache"
            return FileResponse(f, headers={**_HEADERS, "Cache-Control": cache})
        if "." in rel.rsplit("/", 1)[-1]:
            return _not_found()  # 없는 파일(.js · .png 등)은 화면으로 돌리지 않는다
    return FileResponse(index, headers={**_HEADERS, "Cache-Control": "no-cache"})


async def gate(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
    path = request.url.path
    admin = is_admin_host(request)
    if path == API or path.startswith(API + "/"):
        if not admin:
            return _not_found()
        response = await call_next(request)
        response.headers.update({**_HEADERS, "Cache-Control": "no-store"})
        return response
    if admin and path not in _PASS:
        if request.method not in ("GET", "HEAD"):
            return _not_found()
        return _static(path)
    return await call_next(request)
