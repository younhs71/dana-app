"""B4 F-02 시나리오 버튼 동작 이름 · AQ-04 다나 소식 방 종류(마이그레이션 0022)."""

import json

import sqlalchemy as sa
from alembic import command
from alembic.config import Config

from tests.test_people_sync import consent_all, rows_of


def test_buttons_have_actions(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    defs = {r["code"]: r for r in rows_of(mom.pull_all(), "scenario_def")}
    assert len(defs) == 16
    for code, d in defs.items():
        for b in d["buttons"]:
            assert set(b) <= {"label", "action", "arg"} and b["label"] and b["action"], code
    sc07 = defs["SC07"]["buttons"]
    assert [b["action"] for b in sc07] == ["open_night_close", "close_no_record", "pause_alarm"]
    sc04 = defs["SC04"]["buttons"]
    assert [b.get("arg") for b in sc04] == ["tonight", "tomorrow", None]
    assert defs["SC15"]["buttons"][1] == {"label": "그만 먹어요", "action": "stop_med"}
    assert defs["SC10"]["buttons"] == []


def test_news_room_kind_and_downgrade(client):  # noqa: ANN001
    from dana import db

    eng = db.engine()
    with eng.begin() as c:
        sql = "SELECT sql FROM sqlite_master WHERE name = 'chat_room'" if eng.dialect.name == "sqlite" else None
        if sql:
            assert "news" in c.execute(sa.text(sql)).scalar_one()
    cfg = Config("alembic.ini")
    command.downgrade(cfg, "0021")
    with eng.begin() as c:
        raw = c.execute(sa.text("SELECT buttons FROM scenario_def WHERE code = 'SC07'")).scalar_one()
        old = json.loads(raw) if isinstance(raw, str) else raw
        assert old == ["지금 적기", "괜찮아요", "당분간 알림 쉬기"]
    command.upgrade(cfg, "head")
    with eng.begin() as c:
        raw = c.execute(sa.text("SELECT buttons FROM scenario_def WHERE code = 'SC07'")).scalar_one()
        assert (json.loads(raw) if isinstance(raw, str) else raw)[0]["action"] == "open_night_close"
