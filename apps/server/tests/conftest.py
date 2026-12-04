import pytest
from alembic.config import Config
from fastapi.testclient import TestClient

from alembic import command

SECRET = "test-internal"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DANA_DATABASE_URL", f"sqlite:///{tmp_path / 'dana.db'}")
    monkeypatch.setenv("DANA_BUNDLE_DIR", str(tmp_path / "bundles"))
    monkeypatch.setenv("DANA_INTERNAL_SECRET", SECRET)
    from dana import bundles, config, db

    for f in (config.settings, db.engine, db.session_factory, bundles.store):
        f.cache_clear()
    command.upgrade(Config("alembic.ini"), "head")
    from dana.main import app

    with TestClient(app) as c:
        yield c
    db.engine().dispose()
