"""B3 M7 · M11(데이터 사전 v4.2, 마이그레이션 0021): 약별 메모 · 바뀐 이력 사유 · 그때 양."""

from tests.test_family_erase import nid
from tests.test_people_sync import add_med_and_schedule, consent_all, rows_of, up


def test_memo_and_note_history(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    bundle, med, _ = add_med_and_schedule(mom, kid)
    row = next(r for r in rows_of(mom.pull_all(), "medication") if r["id"] == med)
    assert mom.push(up("medication", {"id": med, "memo": "물을 충분히"}, row["version"]))[0]["status"] == "ok"
    got = next(r for r in rows_of(mom.pull_all(), "medication") if r["id"] == med)
    assert got["memo"] == "물을 충분히"
    # 서버가 남긴 '먹기 시작' 줄에 그때 양 · 하루 횟수
    start = next(c for c in rows_of(mom.pull_all(), "med_change") if c["medication_id"] == med)
    assert float(start["amount"]) > 0
    # 폰은 note만 더할 수 있다
    note = {
        "id": nid(),
        "person_id": kid,
        "on_date": "2026-12-02",
        "kind": "note",
        "medication_id": med,
        "bundle_id": bundle,
        "note": "진료 뒤 처방 바뀜",
        "amount": 1,
        "per_day": 3,
    }
    assert mom.push(up("med_change", note))[0]["status"] == "ok"
    bad = {**note, "id": nid(), "kind": "dose"}
    assert mom.push(up("med_change", bad))[0]["status"] == "forbidden"
    got = next(c for c in rows_of(mom.pull_all(), "med_change") if c["id"] == note["id"])
    assert got["note"] == "진료 뒤 처방 바뀜" and got["per_day"] == 3


def test_stop_one_med_on_item_only(family):  # noqa: ANN001
    """A-2(희성님 12/13 '나' · 방식 1): 약 하나 그만 먹기는 그 약의 일정 줄 끝날만 — 약 떨어지는 날 · 다른 약은 그대로"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    bundle, med, sched = add_med_and_schedule(mom, kid)
    other, other_item = nid(), nid()
    res = mom.push(
        up(
            "medication",
            {"id": other, "person_id": kid, "bundle_id": bundle, "name": "약B", "source": "manual"},
        ),
        up("schedule_item", {"id": other_item, "person_id": kid, "schedule_id": sched, "medication_id": other}),
    )
    assert [r["status"] for r in res] == ["ok", "ok"], res
    row = next(r for r in rows_of(mom.pull_all(), "medication") if r["id"] == med)
    supply_end = row["ends_date"]
    early = row["prescribed_date"]
    # 약의 끝날을 앞당겨 보내도 '약 떨어지는 날'(계산값)로 남는다
    assert mom.push(up("medication", {"id": med, "ends_date": early}, row["version"]))[0]["status"] == "ok"
    got = next(r for r in rows_of(mom.pull_all(), "medication") if r["id"] == med)
    assert got["ends_date"] == supply_end
    # 그만 먹기 = 일정 줄 끝날
    item = next(r for r in rows_of(mom.pull_all(), "schedule_item") if r["medication_id"] == med)
    assert item["ends_date"] is None and "starts_date" in item
    assert mom.push(up("schedule_item", {"id": item["id"], "ends_date": early}, item["version"]))[0]["status"] == "ok"
    pulled = mom.pull_all()
    assert next(r for r in rows_of(pulled, "schedule_item") if r["id"] == item["id"])["ends_date"] == early
    assert next(r for r in rows_of(pulled, "schedule_item") if r["id"] == other_item)["ends_date"] is None
    ends = [c for c in rows_of(pulled, "med_change") if c["medication_id"] == med and c["kind"] == "end"]
    assert len(ends) == 1
    assert not [c for c in rows_of(pulled, "med_change") if c["medication_id"] == other and c["kind"] == "end"]
