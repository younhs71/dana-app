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


def test_stop_one_med_keeps_earlier_end(family):  # noqa: ANN001
    """B3 M9: 약 하나 그만 먹기 — 폰이 보낸 더 이른 끝날을 서버가 며칠분 계산으로 되돌리지 않는다"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    _, med, _ = add_med_and_schedule(mom, kid)
    row = next(r for r in rows_of(mom.pull_all(), "medication") if r["id"] == med)
    assert row["ends_date"]
    early = row["prescribed_date"]
    assert mom.push(up("medication", {"id": med, "ends_date": early}, row["version"]))[0]["status"] == "ok"
    got = next(r for r in rows_of(mom.pull_all(), "medication") if r["id"] == med)
    assert got["ends_date"] == early
    kinds = [c["kind"] for c in rows_of(mom.pull_all(), "med_change") if c["medication_id"] == med]
    assert "end" in kinds
