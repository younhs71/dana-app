import base64
import os

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

SECRET = "test-internal"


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
    monkeypatch.setenv("DANA_INTERNAL_SECRET", SECRET)
    from dana import bundles, config, crypto, db

    for f in (config.settings, db.engine, db.session_factory, bundles.store, crypto.provider):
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
