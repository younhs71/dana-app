import base64
import os
import time

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

SECRET = "test-internal"

# 시간 의존 시험을 고정: 시험 프로세스의 시계 구역을 서울로 맞춘다. 서버는 서울 날짜로 하루를 나누는데
# 시험의 date.today()가 러너(UTC)의 날짜면 서울 00~09시(UTC 15~24시)에 하루 어긋나 실패했다(A2 사고).
# 러너·개발 PC 구역과 상관없이 같아진다. 시험 모듈이 날짜를 읽기 전(수집 단계)에 conftest가 먼저 불린다.
os.environ["TZ"] = "Asia/Seoul"
time.tzset()


@pytest.fixture()
def client(tmp_path, monkeypatch):
    pg = os.environ.get("DANA_TEST_DATABASE_URL")
    if pg:  # CI·로컬 PostgreSQL: 매 시험 빈 스키마에서 시작(RLS까지 시험)
        eng = sa.create_engine(pg)
        with eng.begin() as c:
            c.execute(sa.text("DROP SCHEMA public CASCADE"))
            c.execute(sa.text("CREATE SCHEMA public"))
        eng.dispose()
    monkeypatch.setenv("DANA_DATABASE_URL", pg or f"sqlite:///{tmp_path / 'dana.db'}")
    monkeypatch.setenv("DANA_LOCAL_KEK", base64.b64encode(b"k" * 32).decode())
    monkeypatch.setenv("DANA_BUNDLE_DIR", str(tmp_path / "bundles"))
    monkeypatch.setenv("DANA_PHOTO_DIR", str(tmp_path / "photos"))
    monkeypatch.setenv("DANA_APK_DIR", str(tmp_path / "apk"))
    monkeypatch.setenv("DANA_INTERNAL_SECRET", SECRET)
    from dana import bundles, config, crypto, db, releases, symptom_photos

    for f in (
        config.settings,
        db.engine,
        db.session_factory,
        bundles.store,
        releases.store,
        symptom_photos.store,
        crypto.provider,
    ):
        f.cache_clear()
    crypto.clear_cache()
    command.upgrade(Config("alembic.ini"), "head")
    from dana.main import app

    with TestClient(app) as c:
        yield c
    db.engine().dispose()


# 사람 장면 fixture(엄마·하늘이·할머니)와 관리자 웹 시험 준비물(Cloudflare Access 시험 키 · 명단)을
# 다른 시험 파일에서도 쓴다
from tests.test_admin_a0 import admin  # noqa: E402, F401
from tests.test_people_sync import family  # noqa: E402, F401


def pytest_collection_modifyitems(items):
    """@pytest.mark.scenario("UT-SV-03") → junit xml에 scenario 속성으로 남겨 시나리오 결과 집계에 쓴다."""
    for item in items:
        for mk in item.iter_markers("scenario"):
            for sid in mk.args:
                item.user_properties.append(("scenario", sid))
