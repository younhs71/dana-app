"""DEC-012 시험 서버 전용 오류 주입"""

from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from dana.config import Settings
from dana.routers import test_faults


def _app() -> TestClient:
    app = FastAPI()
    app.include_router(test_faults.router)

    @app.middleware("http")
    async def inject(request: Request, call_next):  # noqa: ANN001, ANN202
        hit = test_faults.take(request)
        return hit if hit is not None else await call_next(request)

    @app.post("/v1/me/person")
    def me() -> dict:
        return {"ok": True}

    return TestClient(app)


def test_fault_hits_next_n_requests_then_clears() -> None:
    c = _app()
    c.delete("/test/faults")
    assert c.post("/test/faults", json={"path": "/v1/me", "method": "post", "times": 2}).status_code == 201
    first = c.post("/v1/me/person")
    assert first.status_code == 500 and first.json()["code"] == "TEST0500"
    assert c.post("/v1/me/person").status_code == 500
    assert c.post("/v1/me/person").json() == {"ok": True}  # 두 번 쓰고 사라짐
    assert c.get("/test/faults").json() == {"faults": []}


def test_fault_method_and_clear() -> None:
    c = _app()
    c.delete("/test/faults")
    c.post("/test/faults", json={"path": "/v1/me", "method": "GET", "status": 503})
    assert c.post("/v1/me/person").status_code == 200  # 방식이 다르면 그대로
    assert c.delete("/test/faults").status_code == 204
    assert c.get("/test/faults").json() == {"faults": []}


def test_only_on_sqlite_test_server() -> None:
    assert Settings(test_faults=True, database_url="sqlite:///x.db").faults_on
    assert not Settings(test_faults=True, database_url="postgresql+psycopg://u@h/d").faults_on
    assert not Settings(test_faults=True, database_url=None, db_host="h").faults_on  # 운영(관리 ID)
    assert not Settings(test_faults=False, database_url="sqlite:///x.db").faults_on
