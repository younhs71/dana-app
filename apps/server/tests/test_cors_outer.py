"""D-006: 바로 돌려주는 응답(426 · 오류 주입 · 잡히지 않은 오류)에도 CORS 머리글 — 화면이 상태 코드를 읽어야 한다"""

from fastapi.testclient import TestClient

from dana.main import app

ORIGIN = {"Origin": "https://localhost"}


def test_cors_is_outermost() -> None:
    from starlette.middleware.cors import CORSMiddleware

    assert app.user_middleware[0].cls is CORSMiddleware  # 맨 마지막에 더함 = 맨 바깥


def test_unhandled_error_is_json_500_with_cors() -> None:
    @app.get("/v1/_boom_for_test")
    def boom() -> dict:
        raise RuntimeError("boom")

    try:
        c = TestClient(app, raise_server_exceptions=False)
        r = c.get("/v1/_boom_for_test", headers=ORIGIN)
        assert r.status_code == 500
        assert r.json()["code"] == "COM0005"
        assert r.headers.get("access-control-allow-origin") == "https://localhost"
    finally:
        app.router.routes[:] = [rt for rt in app.router.routes if getattr(rt, "path", "") != "/v1/_boom_for_test"]
