"""D-1226-05: 푼 키가 메모리에 없을 때(서버가 막 켜졌거나 10분이 지남) 보호자가 있는 환자 폰의 받기.

환자 폰은 이어진 보호자의 사람 줄(이름)도 받는데(R-03), 그 보호자의 키 줄은 행 수준 보안에 가려져
받기 전체가 500이 났다. 행 수준 보안은 PostgreSQL에만 있어 이 시험은 PostgreSQL에서 뜻이 있다.
"""

import pytest

from dana import crypto
from tests.test_pair_rule import _invite, _patient
from tests.test_people_sync import Phone, rows_of


@pytest.mark.scenario("IT-AC-017N")
def test_patient_full_pull_opens_guardian_name_without_cached_key(client):  # noqa: ANN001
    pat, me = _patient(client)
    mom = Phone(client)
    gid = mom.post("/v1/invites/accept", {"link_token": _invite(pat, me)["link_token"]})["me"]
    crypto.clear_cache()
    people = {p["id"]: p["display_name"] for p in rows_of(pat.pull_all(), "person")}
    assert people[me] == "하늘이"
    assert people[gid]
    # 보호자 폰도 같은 상태에서 환자 이름을 받는다
    crypto.clear_cache()
    assert me in {p["id"] for p in rows_of(mom.pull_all(), "person")}


def test_alone_patient_still_does_not_see_others(client):  # noqa: ANN001
    """키를 찾는 길을 넓혀도 받는 줄은 그대로: 이어지지 않은 사람은 오지 않는다"""
    pat, me = _patient(client)
    other, other_me = _patient(client)
    crypto.clear_cache()
    assert {p["id"] for p in rows_of(pat.pull_all(), "person")} == {me}
    assert {p["id"] for p in rows_of(other.pull_all(), "person")} == {other_me}
