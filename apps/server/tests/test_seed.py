"""DB-06 초기 적재(시험 가구): 여러 번 돌려도 같은 결과, 이름은 암호화돼 들어가고 폰으로 읽힌다."""

import sqlalchemy as sa

from dana import db, rows
from dana.access import bypass
from dana.schema import TABLES
from scripts import seed_test_family as seed


def _counts(s) -> dict:  # noqa: ANN001
    with bypass(s):
        q = lambda t: sa.select(sa.func.count()).select_from(t).where(t.c.person_id == seed.KID)  # noqa: E731
        return {
            n: s.execute(q(TABLES[n])).scalar()
            for n in ("medication", "dose_schedule", "schedule_item", "consent", "life_time", "chat_room", "med_bundle")
        }


def test_seed_twice_same(client):  # noqa: ANN001
    with db.session_factory()() as s, s.begin():
        seed.seed(s)
    with db.session_factory()() as s:
        first = _counts(s)
    with db.session_factory()() as s, s.begin():
        seed.seed(s)
    with db.session_factory()() as s:
        assert _counts(s) == first
        assert first["medication"] == 6 and first["dose_schedule"] == 2 and first["schedule_item"] == 12
        p, m = TABLES["person"], TABLES["medication"]
        with bypass(s):
            kid = s.execute(sa.select(p).where(p.c.id == seed.KID)).one()
            names = sorted(rows.open_row(s, "medication", r)["name"] for r in s.execute(sa.select(m)).all())
            assert rows.open_row(s, "person", kid)["display_name"] == "하늘이"
            assert names == seed.MEDS
            assert kid.display_name != "하늘이"  # 이름은 암호문으로 들어간다
