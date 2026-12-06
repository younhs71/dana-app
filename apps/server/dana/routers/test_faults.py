"""DEC-012 시험 서버 전용 오류 주입: 정한 경로의 다음 n번 요청에 서버 오류(5xx 등)를 돌려준다.

D-006(연결 문제와 서버 오류를 나눠 안내) 같은 화면을 실제 서버 오류로 재현하려고 쓴다.
켜는 법: 시험 서버를 `DANA_TEST_FAULTS=1`로 띄운다. SQLite 시험 서버가 아니면 켜지지 않는다(config.faults_on).

  POST   /test/faults  {"path": "/v1/me/person", "method": "POST", "status": 500, "times": 1}
  GET    /test/faults  → 걸어 둔 것들
  DELETE /test/faults  → 모두 지움
"""

from dataclasses import asdict, dataclass
from threading import Lock

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .. import errors

router = APIRouter(prefix="/test/faults", tags=["test"])


@dataclass
class Fault:
    path: str
    method: str | None
    status: int
    times: int


_faults: list[Fault] = []
_lock = Lock()


class FaultIn(BaseModel):
    path: str = Field(min_length=1, max_length=200)  # 이 글자로 시작하는 경로
    method: str | None = Field(default=None, max_length=10)  # 비우면 모든 방식
    status: int = Field(default=500, ge=400, le=599)
    times: int = Field(default=1, ge=1, le=100)


@router.post("", status_code=201)
def add(f: FaultIn) -> dict:
    with _lock:
        _faults.append(Fault(f.path, f.method.upper() if f.method else None, f.status, f.times))
        return {"faults": [asdict(x) for x in _faults]}


@router.get("")
def list_faults() -> dict:
    with _lock:
        return {"faults": [asdict(x) for x in _faults]}


@router.delete("", status_code=204)
def clear() -> None:
    with _lock:
        _faults.clear()


def take(request: Request) -> JSONResponse | None:
    """이 요청에 걸린 오류가 있으면 한 번 쓰고 응답을 돌려준다. 오류 주입 경로 자체는 빼고"""
    path = request.url.path
    if path.startswith("/test/faults"):
        return None
    with _lock:
        for f in _faults:
            if path.startswith(f.path) and (f.method is None or f.method == request.method):
                f.times -= 1
                if f.times <= 0:
                    _faults.remove(f)
                return JSONResponse(errors.body("TEST0500", "시험용 오류 주입(DEC-012)"), status_code=f.status)
    return None
