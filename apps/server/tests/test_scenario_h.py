"""시나리오 자동 연결 4차(서버 공통 UT-SV): 시험마다 시나리오 ID를 표시한다."""

from datetime import UTC, datetime

import pytest

from tests.test_drugs import db as db  # noqa: F401, PLC0414
from tests.test_drugs import fake
from tests.test_family_erase import _dad, nid
from tests.test_people_sync import Phone, consent_all, rows_of, up


@pytest.mark.scenario("UT-SV-02")
def test_view_only_guardian_cannot_write_lists_and_cards(family):  # noqa: ANN001
    """보기만 가족은 약 · 아픈 곳 목록 · 카드를 쓸 수 없다(403 forbidden)"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    dad, _ = _dad(family, "view")
    place = next(r for r in rows_of(dad.pull_all(), "symptom_place") if r["person_id"] == kid)
    card = dad.push(up("symptom_place", {"id": place["id"], "sick_card": "열이 나면 연락"}, place["version"]))
    assert card[0]["status"] == "forbidden"
    new = dad.push(up("symptom_place", {"id": nid(), "person_id": kid, "name": "새 곳", "sort_order": 99}))
    assert new[0]["status"] == "forbidden"
    med = dad.push(up("medication", {"id": nid(), "person_id": kid, "name": "약A", "source": "manual"}))
    assert med[0]["status"] == "forbidden"


@pytest.mark.scenario("UT-SV-04")
def test_same_id_push_overwrites_one_row(family):  # noqa: ANN001
    """같은 id를 다시 쓰면 줄이 늘지 않고 같은 줄을 덮어쓴다(판이 올라감)"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    place = next(r for r in rows_of(mom.pull_all(), "symptom_place") if r["person_id"] == kid)
    first = mom.push(up("symptom_place", {"id": place["id"], "sick_card": "첫 안내"}, place["version"]))
    assert first[0]["status"] == "ok"
    second = mom.push(up("symptom_place", {"id": place["id"], "sick_card": "고친 안내"}, first[0]["version"]))
    assert second[0]["status"] == "ok" and second[0]["version"] == first[0]["version"] + 1
    rows = [r for r in rows_of(mom.pull_all(), "symptom_place") if r["id"] == place["id"]]
    assert len(rows) == 1 and rows[0]["sick_card"] == "고친 안내"


@pytest.mark.scenario("UT-SV-17")
def test_drug_search_needs_two_chars_and_returns_ten(client, db):  # noqa: ANN001, F811
    from dana import drugs

    items = [
        {"ITEM_SEQ": str(500 + i), "ITEM_NAME": f"약에이정 {i}번", "ENTP_NAME": "가제약", "CANCEL_NAME": "정상"}
        for i in range(12)
    ]
    drugs.step(db, datetime(2026, 12, 6, tzinfo=UTC), fake({"item": items, "pill": [], "easy": []}, per=100), 30)
    phone = Phone(client)
    got = client.get("/v1/drugs/search", params={"q": "약에이"}, headers=phone.h).json()["items"]
    assert len(got) == 10  # 12개가 맞아도 10개까지
    assert (
        client.get("/v1/drugs/search", params={"q": "약"}, headers=phone.h).json()["items"] == []
    )  # 한 글자는 안 찾음


@pytest.mark.scenario("UT-SV-21")
def test_minimum_deploy_health_and_single_migration_head(client):  # noqa: ANN001
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    assert client.get("/healthz").json() == {"ok": True}
    heads = ScriptDirectory.from_config(Config("alembic.ini")).get_heads()
    assert len(heads) == 1  # 마이그레이션 길이 하나(갈라지지 않음)
