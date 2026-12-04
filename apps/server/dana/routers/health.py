"""상태 확인. 인증 없음."""

from fastapi import APIRouter

from .. import errors
from ..config import settings
from ..db import ping

router = APIRouter(tags=["health"])


@router.get("/healthz")
def healthz() -> dict:
    return {"ok": True}


@router.get("/readyz")
def readyz() -> dict:
    if not ping():
        raise errors.fail(errors.DB_UNAVAILABLE)
    return {"ok": True}


@router.get("/v1/version")
def version() -> dict:
    return {"api": "v1", "build": settings().build}
