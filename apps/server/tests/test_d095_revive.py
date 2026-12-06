"""D-095: 묶음 '일부만' 예외 줄(회차 · 약마다 고정 id)을 지운 뒤 다시 만들면 되살아난다."""

from datetime import UTC, date, datetime, timedelta

from dana.sync import occurrence_id
from tests.test_people_sync import add_med_and_schedule, consent_all, iso, nid, rows_of, up


def test_exception_revived_after_delete(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    bundle, med, sched = add_med_and_schedule(mom, kid)
    today = date.today().isoformat()
    now = datetime.now(UTC).replace(microsecond=0)
    occ = occurrence_id(sched, today)
    res = mom.push(
        up(
            "dose_occurrence",
            {
                "id": occ,
                "person_id": kid,
                "schedule_id": sched,
                "bundle_id": bundle,
                "local_date": today,
                "planned_at": iso(now - timedelta(minutes=5)),
                "status": "taken",
                "taken_at": iso(now),
                "entered_via": "guardian",
            },
        )
    )
    assert res[0]["status"] == "ok"
    ex = nid()
    row = {"id": ex, "person_id": kid, "occurrence_id": occ, "medication_id": med, "status": "not_taken"}
    assert mom.push(up("dose_exception", row))[0]["status"] == "ok"
    assert mom.push(up("dose_exception", {"id": ex}, 1, op="delete"))[0]["status"] == "ok"
    # 폰은 지운 줄을 로컬에서 없앴으므로 다시 만들 때 base 없이 보낸다
    again = mom.push(up("dose_exception", {**row, "deleted_at": None}))
    assert again[0]["status"] == "ok"
    got = [r for r in rows_of(mom.pull_all(), "dose_exception") if r["id"] == ex]
    assert got and got[-1]["deleted_at"] is None


def test_other_tables_still_conflict(family):  # noqa: ANN001
    """되살림은 고정 id 표(dose_exception)만 — 다른 표는 지운 줄에 base 없이 쓰면 그대로 충돌"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    b = nid()
    assert mom.push(up("med_bundle", {"id": b, "person_id": kid, "kind": "bundle", "name": "x"}))[0]["status"] == "ok"
    assert mom.push(up("med_bundle", {"id": b}, 1, op="delete"))[0]["status"] == "ok"
    res = mom.push(up("med_bundle", {"id": b, "person_id": kid, "kind": "bundle", "name": "x"}))
    assert res[0]["status"] == "conflict"
