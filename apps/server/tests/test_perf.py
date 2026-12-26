"""성능 기준(아키텍처정의서 7장): 오래 써도 느려지지 않는다 — 서버 응답 p95 0.3초.

6개월치(하루 약 3번·아픈 곳 2번·말 3개) 기록을 넣은 뒤, 1일차와 같은 요청을 잰다.
PostgreSQL에서만(CI). 시험 서버(TestClient)라 네트워크 시간은 빠진 값이다.
"""

import gc
import os
import statistics
import time
import uuid
import warnings
from datetime import UTC, date, datetime, timedelta

import pytest

from dana import schema_spec as spec

from .test_people_sync import Phone, consent_all, family, iso, nid, rows_of, up  # noqa: F401

pytestmark = pytest.mark.skipif(not os.environ.get("DANA_TEST_DATABASE_URL"), reason="성능은 PostgreSQL에서만")

DAYS = 180
P95_LIMIT = 0.3
NS = uuid.UUID(spec.DOSE_NAMESPACE)


def p95(xs: list[float]) -> float:
    return statistics.quantiles(xs, n=20)[-1]


def timed(fn, n: int = 20) -> float:  # noqa: ANN001
    out = []
    for _ in range(n):
        t = time.perf_counter()
        fn()
        out.append(time.perf_counter() - t)
    return p95(out)


def seed(mom: Phone, kid: str) -> None:
    start = date.today() - timedelta(days=DAYS)  # 어제까지(오늘 낮은 아직 미래일 수 있음)
    bundle, med = nid(), nid()
    scheds = {s: nid() for s in ("morning", "lunch", "dinner")}
    base = [
        up("med_bundle", {"id": bundle, "person_id": kid, "kind": "bundle", "name": "받은 약"}),
        up(
            "medication",
            {"id": med, "person_id": kid, "bundle_id": bundle, "name": "약A", "source": "manual"},
        ),
    ]
    for slot, sid in scheds.items():
        base.append(
            up(
                "dose_schedule",
                {"id": sid, "person_id": kid, "bundle_id": bundle, "slot": slot, "starts_date": start.isoformat()},
            )
        )
        base.append(up("schedule_item", {"id": nid(), "person_id": kid, "schedule_id": sid, "medication_id": med}))
    assert all(r["status"] == "ok" for r in mom.push(*base))
    place = next(p for p in rows_of(mom.pull_all(), "symptom_place") if p["person_id"] == kid)
    room = next(r for r in rows_of(mom.pull_all(), "chat_room") if r["person_id"] == kid and r["kind"] == "family")

    batch: list[dict] = []
    for i in range(DAYS):
        d = start + timedelta(days=i)
        noon = datetime(d.year, d.month, d.day, 3, tzinfo=UTC)  # 한국 낮 12시
        for sid in scheds.values():
            batch.append(
                up(
                    "dose_occurrence",
                    {
                        "id": str(uuid.uuid5(NS, f"{sid}:{d.isoformat()}")),
                        "person_id": kid,
                        "schedule_id": sid,
                        "bundle_id": bundle,
                        "local_date": d.isoformat(),
                        "planned_at": iso(noon),
                        "status": "taken",
                        "taken_at": iso(noon),
                        "entered_via": "guardian",
                    },
                )
            )
        for _ in range(2):
            batch.append(
                up(
                    "symptom_record",
                    {
                        "id": nid(),
                        "person_id": kid,
                        "place_id": place["id"],
                        "place_name": place["name"],
                        "severity": 1,
                        "severity_word": "c_little",
                        "started_at": iso(noon),
                        "local_date": d.isoformat(),
                        "entered_via": "guardian",
                    },
                )
            )
        for _ in range(3):
            batch.append(
                up(
                    "chat_message",
                    {
                        "id": nid(),
                        "person_id": kid,
                        "room_id": room["id"],
                        "sender_kind": "guardian",
                        "kind": "cheer",
                        "body": "오늘도 고마워",
                        "quiet": False,
                    },
                )
            )
        if len(batch) >= 200:
            res = mom.push(*batch)
            assert all(r["status"] == "ok" for r in res), [r for r in res if r["status"] != "ok"][:2]
            batch = []
    if batch:
        res = mom.push(*batch)
        assert all(r["status"] == "ok" for r in res), [r for r in res if r["status"] != "ok"][:2]


@pytest.fixture
def quiet_heap():
    """앞 시험 수백 개가 남긴 객체(약 100만 개)를 전체 메모리 청소(약 0.6초) 대상에서 뺀다.

    청소가 재는 도중 한 번 끼면 서버 속도와 상관없이 기준을 넘었다(12/26 main). 기준값과 요청은 그대로다.
    """
    gc.collect()
    gc.freeze()
    yield
    gc.unfreeze()


@pytest.mark.scenario("UT-SV-20")
@pytest.mark.scenario("UT-SV-20")
def test_six_months_stays_fast(family, quiet_heap):  # noqa: ANN001, F811
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)

    # 1일차: 기록이 거의 없을 때
    head = mom.c.get("/v1/sync/pull?since=0", headers=mom.h).json()
    day1_incremental = timed(lambda: mom.c.get(f"/v1/sync/pull?since={head['next']}", headers=mom.h))

    seed(mom, kid)
    all_rows = mom.pull_all()
    assert len(rows_of(all_rows, "dose_occurrence")) == DAYS * 3

    latest = 0
    while True:
        j = mom.c.get(f"/v1/sync/pull?since={latest}", headers=mom.h).json()
        latest = j["next"]
        if not j["more"]:
            break
    incremental = timed(lambda: mom.c.get(f"/v1/sync/pull?since={latest}", headers=mom.h))
    first_page = timed(lambda: mom.c.get("/v1/sync/pull?since=0", headers=mom.h), n=10)

    occ = rows_of(all_rows, "dose_occurrence")[-1]

    def answer() -> None:
        r = mom.c.post(
            "/v1/sync/push",
            json={"changes": [up("dose_occurrence", {**occ, "status": "taken"}, None)]},
            headers=mom.h,
        )
        assert r.status_code == 200

    push_one = timed(answer)
    # CI 로그에 남겨 1일차·180일차 비교 — print는 통과하면 안 보여서 경고 요약에 남긴다
    warnings.warn(
        f"[성능] 1일차 바뀐 것 받기 p95={day1_incremental * 1000:.0f}ms · "
        f"{DAYS}일치 뒤 바뀐 것 받기 p95={incremental * 1000:.0f}ms · "
        f"첫 쪽(500줄) p95={first_page * 1000:.0f}ms · 한 줄 보내기 p95={push_one * 1000:.0f}ms",
        stacklevel=1,
    )
    assert incremental < P95_LIMIT
    assert first_page < P95_LIMIT * 2  # 새 폰 처음 받기(쪽 단위, 화면은 안 막음)
    assert push_one < P95_LIMIT
    assert incremental < max(day1_incremental * 3, 0.05)  # 쌓여도 느려지지 않음
