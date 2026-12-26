"""진료 한 장 ③ 눈여겨볼 기록 · ④ 의사에게 물어볼 것(0065, 명세 v4.88 · FR-VIS-007).

시험 ID: IT-X9-S01~S05. 예시 이름은 지어낸 것.
"""

import os
from datetime import UTC, datetime, timedelta

import pytest
import sqlalchemy as sa

from tests.test_people_sync import Phone, consent_all, iso, join, nid, rows_of, share_ok, up

TABLES = ("visit_sheet_record", "visit_sheet_question")


def _pain(phone: Phone, pid: str) -> str:
    """아픈 곳 하나와 그 기록 하나. 기록 id"""
    place, rec = nid(), nid()
    now = datetime.now(UTC)
    res = phone.push(
        up("symptom_place", {"id": place, "person_id": pid, "name": "머리"}),
        up(
            "symptom_record",
            {
                "id": rec,
                "person_id": pid,
                "place_id": place,
                "started_at": iso(now - timedelta(minutes=5)),
                "local_date": now.astimezone().date().isoformat(),
                "entered_via": "self",
            },
        ),
    )
    assert [r["status"] for r in res] == ["ok", "ok"], res
    return rec


def _pick(pid: str, rec: str, **kw: str) -> dict:
    row = {"id": nid(), "person_id": pid, "record_id": rec, "added_at": iso(datetime.now(UTC))}
    return up("visit_sheet_record", row | kw)


def _ask(pid: str, body: str = "낮에 졸려요", **kw: str) -> dict:
    row = {"id": nid(), "person_id": pid, "body": body, "added_at": iso(datetime.now(UTC))}
    return up("visit_sheet_question", row | kw)


def _patient(client) -> tuple[Phone, str]:  # noqa: ANN001
    ph = Phone(client)
    me = ph.post("/v1/me/person", {"display_name": "하늘이", "birth_year": 1985}, 201)["person_id"]
    consent_all(ph, me)
    return ph, me


def _guardian(client, pat: Phone, me: str, permission: str) -> Phone:  # noqa: ANN001
    share_ok(pat, me)
    inv = pat.post("/v1/invites", {"person_id": me, "role": "guardian_phone", "permission": permission}, 201)
    g = Phone(client)
    join(g, {"code": inv["code"], "name": "엄마"})
    return g


@pytest.mark.scenario("IT-X9-S01")
def test_patient_alone_round_trip(client):  # noqa: ANN001
    """환자 혼자: 넣고 적으면 그대로 돌아오고, 물어볼 글은 DB에 암호문으로만 있다. 고치기 · 빼기도 된다"""
    pat, me = _patient(client)
    rec = _pain(pat, me)
    pick, ask = _pick(me, rec), _ask(me)
    assert [r["status"] for r in pat.push(pick, ask)] == ["ok", "ok"]
    got = pat.pull_all()
    assert [r["record_id"] for r in rows_of(got, "visit_sheet_record")] == [rec]
    assert [r["body"] for r in rows_of(got, "visit_sheet_question")] == ["낮에 졸려요"]
    from dana.db import engine

    with engine().begin() as c:
        if c.dialect.name == "postgresql":
            c.execute(sa.text("SELECT set_config('dana.bypass', 'on', true)"))
        raw = c.execute(sa.text("SELECT body FROM visit_sheet_question")).scalar()
    assert "졸려".encode() not in bytes(raw)
    res = pat.push(
        up("visit_sheet_question", {"id": ask["row"]["id"], "body": "약을 늘린 뒤 졸려요"}, 1),
        up("visit_sheet_record", {"id": pick["row"]["id"]}, 1, op="delete"),
    )
    assert [r["status"] for r in res] == ["ok", "ok"], res
    got = pat.pull_all()
    assert rows_of(got, "visit_sheet_question")[-1]["body"] == "약을 늘린 뒤 졸려요"
    assert rows_of(got, "visit_sheet_record")[-1]["deleted_at"]


@pytest.mark.scenario("IT-X9-S02")
@pytest.mark.parametrize(("permission", "want"), [("manage", "ok"), ("view", "forbidden")])
def test_guardian_reads_and_writes_only_when_allowed(client, permission, want):  # noqa: ANN001
    """환자 + 보호자: 보호자도 보고, 넣고 적는 것은 '대신 적기'가 켜진 보호자만"""
    pat, me = _patient(client)
    rec = _pain(pat, me)
    assert {r["status"] for r in pat.push(_pick(me, rec), _ask(me))} == {"ok"}
    g = _guardian(client, pat, me, permission)
    got = g.pull_all()
    assert [len(rows_of(got, t)) for t in TABLES] == [1, 1]
    assert [r["status"] for r in g.push(_pick(me, rec), _ask(me, "밤에 깨요"))] == [want, want]


@pytest.mark.scenario("IT-X9-S03")
def test_guardian_only_family_and_child_phone(family):  # noqa: ANN001
    """보호자만(폰 없는 환자): 보호자가 넣고 적는다. 아이 폰: 볼 수는 있어도 쓰지 못한다(X9는 보호자 폰 화면)"""
    mom, gran, kid = family["mom"], family["gran"], family["kid"]
    consent_all(mom, gran)
    assert {r["status"] for r in mom.push(_pick(gran, _pain(mom, gran)), _ask(gran))} == {"ok"}
    consent_all(mom, kid, child=True)
    rec = _pain(mom, kid)
    share_ok(mom, kid)
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201)
    child = Phone(family["client"])
    join(child, {"link_token": inv["link_token"]})
    assert [r["status"] for r in child.push(_pick(kid, rec), _ask(kid))] == ["forbidden", "forbidden"]


@pytest.mark.scenario("IT-X9-S04")
def test_bad_rows_are_refused(family):  # noqa: ANN001
    """다른 사람의 기록 · 없는 기록 · 빈 글 · 미래 시각 · 동의 전은 받지 않는다"""
    mom, me, gran = family["mom"], family["me"], family["gran"]
    assert mom.push(_ask(gran))[0].get("message") == "consent_required"
    consent_all(mom, me)
    consent_all(mom, gran)
    later = iso(datetime.now(UTC) + timedelta(hours=1))
    mine = _pain(mom, me)
    res = mom.push(
        _pick(gran, mine),
        _pick(gran, nid()),
        _ask(gran, ""),
        _ask(gran, added_at=later),
        _pick(me, mine, added_at=later),
    )
    assert [r["status"] for r in res] == ["invalid"] * 5, res


@pytest.mark.scenario("IT-X9-S05")
@pytest.mark.skipif(not os.environ.get("DANA_TEST_DATABASE_URL"), reason="행 수준 보안은 PostgreSQL에서만")
def test_row_level_security_hides_other_families(client):  # noqa: ANN001
    """행 수준 보안: 세션에 넣은 사람 것만 보인다"""
    from dana.db import engine

    pat, me = _patient(client)
    assert {r["status"] for r in pat.push(_pick(me, _pain(pat, me)), _ask(me))} == {"ok"}
    with engine().begin() as c:
        for who, n in ((nid(), 0), (me, 1)):
            c.execute(sa.text("SELECT set_config('dana.person_ids', :p, true)"), {"p": who})
            for t in TABLES:
                q = sa.select(sa.func.count()).select_from(sa.table(t))
                assert c.execute(q).scalar() == n, (t, who)
