"""시나리오 단위 서버 시험: 초대(UT-SV-08 · IT-V4-009N). 실명·약 이름 없음."""

from datetime import UTC, datetime, timedelta

import pytest
import sqlalchemy as sa

from tests.test_people_sync import Phone, family  # noqa: F401


def _parse(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


@pytest.mark.scenario("UT-SV-08")
def test_invite_code_six_digits_ten_minutes_link_seven_days(family):  # noqa: ANN001, F811
    inv = family["mom"].post("/v1/invites", {"person_id": family["kid"], "role": "patient_phone"}, 201)
    assert len(inv["code"]) == 6 and inv["code"].isdigit()
    now = datetime.now(UTC)
    assert timedelta(minutes=9) < _parse(inv["code_expires_at"]) - now <= timedelta(minutes=10, seconds=5)
    assert timedelta(days=6, hours=23) < _parse(inv["link_expires_at"]) - now <= timedelta(days=7, seconds=5)
    # 링크는 한 번만
    phone = Phone(family["client"])
    phone.post("/v1/invites/accept", {"link_token": inv["link_token"]})
    again = Phone(family["client"])
    r = again.c.post("/v1/invites/accept", json={"link_token": inv["link_token"]}, headers=again.h)
    assert r.status_code == 404 and r.json()["code"] == "FAM0003"


@pytest.mark.scenario("IT-V4-009N")
def test_invite_link_once_and_expired_codes(family):  # noqa: ANN001, F811
    from dana.db import session_factory
    from dana.schema import TABLES

    mom, kid, c = family["mom"], family["kid"], family["client"]
    first = mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201)
    ok = Phone(c)
    ok.post("/v1/invites/accept", {"link_token": first["link_token"]})
    dup = Phone(c)
    r = dup.c.post("/v1/invites/accept", json={"link_token": first["link_token"]}, headers=dup.h)
    assert (r.status_code, r.json()["code"]) == (404, "FAM0003")
    # 7일이 지난 링크 → FAM0004
    second = mom.post("/v1/invites", {"person_id": family["gran"], "role": "patient_phone"}, 201)
    inv = TABLES["invite"]
    from dana.access import bypass

    with session_factory()() as s, bypass(s):
        s.execute(
            sa.update(inv)
            .values(link_expires_at=datetime.now(UTC) - timedelta(minutes=1))
            .where(inv.c.status == "open")
        )
        s.commit()
    late = Phone(c)
    r = late.c.post("/v1/invites/accept", json={"link_token": second["link_token"]}, headers=late.h)
    assert r.json()["code"] == "FAM0004"
