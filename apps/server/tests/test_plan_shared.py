"""D-1226-54: 같은 때에 따로 넣은 두 처방은 일정 하나를 함께 쓴다 — 한 묶음을 그만두거나 쉬어도 남은 약은 묻는다."""

from datetime import date
from zoneinfo import ZoneInfo

from dana import db as dbm
from dana import plan
from dana.access import bypass
from tests.test_people_sync import (
    consent_all,
    family,  # noqa: F401
    nid,
    up,
)

SEOUL = ZoneInfo("Asia/Seoul")


def _bundles(person: str) -> list[str]:
    with dbm.session_factory()() as s, bypass(s):
        return [p.bundle_id for p in plan.plan(s, person, date.today(), SEOUL)]


def test_shared_schedule_follows_each_medicines_bundle(family):  # noqa: ANN001, F811
    mom, me = family["mom"], family["me"]
    consent_all(mom, me)
    first, second, sched = nid(), nid(), nid()
    meds = [(nid(), first), (nid(), second)]
    bundle = {"person_id": me, "kind": "bundle"}
    res = mom.push(
        up("med_bundle", bundle | {"id": first, "name": "가"}),
        up("med_bundle", bundle | {"id": second, "name": "나"}),
        *[
            up("medication", {"id": med, "person_id": me, "bundle_id": b, "name": f"약{i}", "source": "manual"})
            for i, (med, b) in enumerate(meds)
        ],
        up(
            "dose_schedule",
            {
                "id": sched,
                "person_id": me,
                "bundle_id": second,
                "slot": "dinner",
                "starts_date": date.today().isoformat(),
            },
        ),
        *[
            up("schedule_item", {"id": nid(), "person_id": me, "schedule_id": sched, "medication_id": m})
            for m, _ in meds
        ],
    )
    assert all(r["status"] == "ok" for r in res), res
    assert _bundles(me) == [second]
    stop = bundle | {"id": second, "name": "나", "status": "ended"}
    assert mom.push(up("med_bundle", stop, base=1))[0]["status"] == "ok"
    assert _bundles(me) == [first]  # 뒤 처방을 그만둬도 앞 약은 묻는다
    stop = bundle | {"id": first, "name": "가", "status": "ended"}
    assert mom.push(up("med_bundle", stop, base=1))[0]["status"] == "ok"
    assert _bundles(me) == []
