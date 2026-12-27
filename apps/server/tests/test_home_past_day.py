"""홈 어제 고치기(명세 v4.91 H1y): 지난 날 것을 나중에 적어도 가족 폰 알림은 안 울린다.

페르소나: 어른 환자 + 보호자(알림), 환자 혼자는 알림 대상이 없어 영향 없음. 예시 사람: 하늘이, 엄마.
"""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from dana import guardian
from tests.test_family_alerts_d1226 import _pair, _risks, sent  # noqa: F401
from tests.test_people_sync import iso, nid, rows_of, up

SEOUL = ZoneInfo("Asia/Seoul")


def _session():  # noqa: ANN202
    from dana.db import session_factory

    return session_factory()()


def _severe(p, me: str, when: datetime) -> None:  # noqa: ANN001
    place = next(x for x in rows_of(p.pull_all(), "symptom_place") if x["person_id"] == me)
    row = {
        "id": nid(),
        "person_id": me,
        "place_id": place["id"],
        "place_name": place["name"],
        "severity": 5,
        "severity_word": "a5",
        "started_at": iso(when),
        "local_date": when.astimezone(SEOUL).date().isoformat(),
        "entered_via": "self",
    }
    assert [r["status"] for r in p.push(up("symptom_record", row))] == ["ok"]


def test_past_day_pain_is_quiet_today_pain_is_not(client, sent):  # noqa: ANN001, F811
    pat, me, mom, _ = _pair(client)
    _severe(pat, me, datetime.now(UTC) - timedelta(days=1, hours=3))
    assert _risks(mom) == []
    assert sent == []
    _severe(pat, me, datetime.now(UTC))
    assert len(_risks(mom)) == 1


def test_past_day_edges(client):  # noqa: ANN001
    _, me, _, _ = _pair(client)
    now = datetime.now(UTC)
    today = now.astimezone(SEOUL).date()
    yesterday = (today - timedelta(days=1)).isoformat()
    with _session() as db:
        assert not guardian.past_day(db, me, today.isoformat())
        assert not guardian.past_day(db, me, None)
        assert guardian.past_day(db, me, yesterday)
        assert guardian.past_day(db, me, yesterday, iso(now - timedelta(hours=20)))
        # 자정을 막 넘겨 답한 것은 지금 일로 본다
        assert not guardian.past_day(db, me, yesterday, iso(now - timedelta(minutes=20)))
