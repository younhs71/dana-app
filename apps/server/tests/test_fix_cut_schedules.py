"""D-1226-54 자료 바로잡기(0068): 다른 묶음 약보다 먼저 끝나던 일정만 늘리고, 일정 묶음의 약은 그대로 둔다."""

import importlib.util
from datetime import date, timedelta
from pathlib import Path

import sqlalchemy as sa

from dana import db as dbm
from dana.access import bypass
from dana.models import AdminAudit
from dana.schema import TABLES
from tests.test_people_sync import (
    consent_all,
    family,  # noqa: F401
    nid,
    up,
)

_PATH = Path(__file__).parents[1] / "alembic/versions/0068_fix_cut_shared_schedules.py"
_SPEC = importlib.util.spec_from_file_location("fix0068", _PATH)
fix0068 = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(fix0068)


def test_extends_only_cut_shared_schedule(family):  # noqa: ANN001, F811
    mom, me = family["mom"], family["me"]
    consent_all(mom, me)
    today = date.today()
    day = lambda n: (today + timedelta(days=n)).isoformat()  # noqa: E731
    first, second, sched, a, b, item_a, item_b = (nid() for _ in range(7))
    bundle = {"person_id": me, "kind": "bundle"}
    med = {"person_id": me, "source": "manual"}
    res = mom.push(
        up("med_bundle", bundle | {"id": first, "name": "가"}),
        up("med_bundle", bundle | {"id": second, "name": "나"}),
        up("medication", med | {"id": a, "bundle_id": first, "name": "A약", "ends_date": day(30)}),
        up("medication", med | {"id": b, "bundle_id": second, "name": "B약"}),
        up(
            "dose_schedule",
            {
                "id": sched,
                "person_id": me,
                "bundle_id": second,
                "slot": "dinner",
                "starts_date": day(0),
                "ends_date": day(3),
            },
        ),
        up("schedule_item", {"id": item_a, "person_id": me, "schedule_id": sched, "medication_id": a}),
        up("schedule_item", {"id": item_b, "person_id": me, "schedule_id": sched, "medication_id": b}),
    )
    assert all(r["status"] == "ok" for r in res), res
    s, i = TABLES["dose_schedule"], TABLES["schedule_item"]
    with dbm.session_factory()() as db, bypass(db):
        before = db.execute(sa.select(s.c.seq).where(s.c.id == sched)).scalar_one()
        assert fix0068.fix(db.connection(), today) == 1
        row = db.execute(sa.select(s).where(s.c.id == sched)).one()
        assert (row.ends_date, row.version, row.seq > before) == (today + timedelta(days=30), 2, True)
        ends = dict(db.execute(sa.select(i.c.id, i.c.ends_date).where(i.c.schedule_id == sched)).all())
        assert ends == {item_a: None, item_b: today + timedelta(days=3)}  # 뒤 처방 약은 예전 끝 그대로
        notes = db.execute(sa.select(AdminAudit.reason).where(AdminAudit.action == "data_fix")).scalars().all()
        assert len(notes) == 2 and all("D-1226-54" in n for n in notes)
        assert fix0068.fix(db.connection(), today) == 0  # 두 번 돌려도 그대로
        db.commit()
