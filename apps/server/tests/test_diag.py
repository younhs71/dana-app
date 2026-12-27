"""진단 조회(희성님 12/25 16:49): 정해진 읽기만, 이름 · 글 · 해시가 새지 않게.

시험 ID: AT-DIAG-01~07. 예시 이름은 지어낸 것.
"""

import csv
import json
import re
from pathlib import Path

import pytest
import sqlalchemy as sa

from tests.conftest import SECRET
from tests.test_people_sync import consent_all, nid, up
from tests.test_support import _bug

I = {"X-Dana-Internal": SECRET}  # noqa: E741
DICT = sorted((Path(__file__).parents[3] / "docs/model").glob("다나_데이터사전_v*_컬럼.csv"))[-1]


def _read(client, query: str, target: str = "", status: int = 200, **kw) -> dict:  # noqa: ANN001, ANN003
    body = {"query": query, "target": target, "reason": "시험"} | kw
    r = client.post("/internal/diag", headers=I, json=body)
    assert r.status_code == status, r.text
    return r.json()


def test_needs_internal_secret(client):  # noqa: ANN001
    """AT-DIAG-01: 내부 비밀이 없으면 거절"""
    assert client.post("/internal/diag", json={"query": "server", "reason": "시험"}).status_code == 403


def test_only_fixed_queries(client):  # noqa: ANN001
    """AT-DIAG-02: 정해지지 않은 조회 · SQL · 대상 없는 가구 조회는 받지 않는다"""
    _read(client, "SELECT * FROM person", status=422)
    _read(client, "link", status=422)
    _read(client, "link", "a%' OR 1=1", status=422)
    _read(client, "link", "ffffffff", status=404)


def test_every_query_hides_names_and_full_ids(family):  # noqa: ANN001
    """AT-DIAG-03: 모든 조회가 돌고, 이름 · 신고 글 · 온전한 번호가 응답에 없다"""
    from dana import diag

    mom, client = family["mom"], family["client"]
    ref = _bug(mom, category="screen")["ref_no"]
    link = _read(client, "link", ref)
    assert link["person"] and link["tables"]["device"]
    text = ""
    for q in diag.QUERIES:
        for target in (ref, link["person"]):
            text += json.dumps(_read(client, q, target), ensure_ascii=False)
    for word in ("엄마", "아빠", "하늘이", "할머니", "알림이 안 울렸어요"):
        assert word not in text
    assert not re.search(r"[0-9a-f]{8}-[0-9a-f]{4}-", text) and not re.search(r"[0-9a-f]{32}", text)


def test_finds_same_family_by_device_and_ticket(family):  # noqa: ANN001
    """AT-DIAG-04: 문의번호 · 기기 번호 앞 8자로 같은 가구를 찾는다"""
    mom, client = family["mom"], family["client"]
    ref = _bug(mom, category="screen")["ref_no"]
    a, b = _read(client, "link", ref), _read(client, "link", mom.device_id[:8])
    assert a["person"] == b["person"] and a["tables"] == b["tables"]
    assert _read(client, "ticket", ref)["tables"]["support_ticket"][0]["ref_no"] == ref


def test_columns_are_not_protected_ones():
    """AT-DIAG-05: 내보내는 칸에 데이터 사전의 보호 칸(E 암호화 · B 색인 · H 해시)과 암호문 형식이 없다"""
    from dana import diag

    with DICT.open(encoding="utf-8-sig") as f:
        guarded = {(r["표"], r["칸"]) for r in csv.DictReader(f) if r["보호"].strip()[:1] in ("E", "B", "H")}
    assert ("person", "display_name") in guarded
    for name, cols in diag.COLS.items():
        for c in cols.split():
            assert (name, c) not in guarded
            assert not isinstance(diag.table(name).c[c].type, sa.LargeBinary)
            assert not re.search(r"hash|token|hint|phone$|title|^body$|memo|note|name_ko|display", c)
    with pytest.raises(TypeError):
        diag.cell(b"x")


def test_transaction_refuses_writes(client):  # noqa: ANN001
    """AT-DIAG-06: 조회가 도는 트랜잭션에서는 PostgreSQL이 쓰기를 거절한다"""
    from dana import db as dbm
    from dana import diag

    with dbm.session_factory()() as db:
        if db.get_bind().dialect.name != "postgresql":
            pytest.skip("PostgreSQL에서만")
        diag.read_only(db)
        with pytest.raises(sa.exc.DBAPIError, match="read-only"):
            db.execute(sa.text("DELETE FROM person"))


def test_read_is_audited(client):  # noqa: ANN001
    """AT-DIAG-07: 볼 때마다 감사에 남고(자동 = admin_id 비움), 막힌 조회는 남은 채로 답이 없다"""
    from dana import db as dbm
    from dana.models import AdminAudit

    _read(client, "server")
    with dbm.session_factory()() as db:
        a = db.scalars(sa.select(AdminAudit).where(AdminAudit.action == "diag_read")).one()
        assert (a.target, a.reason, a.admin_id) == ("server", "시험", None)


def test_shared_schedule_counts_only(family):  # noqa: ANN001
    """AT-DIAG-08 (D-1226-54): 일정 하나에 다른 묶음의 약 — 건수만 내고, 먼저 끝나는 일정 · 그만둔 묶음을 센다"""
    mom, client, me = family["mom"], family["client"], family["me"]
    consent_all(mom, me)
    first, second, sched, med = nid(), nid(), nid(), nid()
    res = mom.push(
        up("med_bundle", {"id": first, "person_id": me, "kind": "bundle", "name": "가"}),
        up("med_bundle", {"id": second, "person_id": me, "kind": "bundle", "name": "나"}),
        up("medication", {"id": med, "person_id": me, "bundle_id": first, "name": "약A", "source": "manual"}),
        up(
            "dose_schedule",
            {
                "id": sched,
                "person_id": me,
                "bundle_id": second,
                "slot": "lunch",
                "starts_date": "2026-01-01",
                "ends_date": "2026-01-03",
            },
        ),
        up("schedule_item", {"id": nid(), "person_id": me, "schedule_id": sched, "medication_id": med}),
    )
    assert all(r["status"] == "ok" for r in res), res
    row = _read(client, "shared")["tables"]["shared_schedule"][0]
    assert row["mixed_schedules"] == 1 and row["cut_schedules"] == 1 and row["silent_schedules"] == 0
    stop = {"id": second, "person_id": me, "kind": "bundle", "name": "나", "status": "ended"}
    res = mom.push(up("med_bundle", stop, base=1))
    assert res[0]["status"] == "ok", res
    row = _read(client, "shared")["tables"]["shared_schedule"][0]
    assert row["silent_schedules"] == 1 and row["silent_persons"] == 1
