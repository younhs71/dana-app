"""K-03(알림 비교검토 v4.0, 희성님 12/19 22:38 승인): 보호자 GM8 '진료 전날' · '약 끝나기 전'이 실제로 간다.
예시 사람: 하늘이(환자), 엄마(보호자). 병원 · 약 이름은 알림 글에 넣지 않는다(R22)."""

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from tests.test_pair_rule import _invite, _patient
from tests.test_people_sync import Phone, add_med_and_schedule, iso, nid, rows_of, up

SEOUL = ZoneInfo("Asia/Seoul")


def _tick(at: datetime) -> dict:
    from dana import alerts
    from dana import db as dbm

    s = dbm.session_factory()()
    try:
        return alerts.tick(s, at)
    finally:
        s.close()


def test_visit_eve_and_end_soon_reach_guardian(client, monkeypatch):  # noqa: ANN001
    from dana import push

    monkeypatch.setattr(push, "sender", lambda: lambda t: True)
    pat, me = _patient(client)
    add_med_and_schedule(pat, me)  # 오늘부터 7일분 → 끝나는 날 = 오늘 + 6
    mom = Phone(client)
    mom.post("/v1/invites/accept", {"link_token": _invite(pat, me)["link_token"]})
    today = date.today()
    visit_at = datetime.combine(today + timedelta(days=1), datetime.min.time().replace(hour=10, minute=30), SEOUL)
    res = pat.push(
        up("visit", {"id": nid(), "person_id": me, "starts_at": iso(visit_at), "hospital": "[병원 1]", "dept": "소아과"})
    )
    assert res[0]["status"] == "ok", res
    eve = datetime.combine(today, datetime.min.time().replace(hour=19, minute=50), SEOUL)
    _tick(eve)  # 20시 전에는 없음
    _tick(eve + timedelta(minutes=20))
    _tick(eve + timedelta(minutes=40))  # 한 번만
    lines = [m for m in rows_of(mom.pull_all(), "chat_message") if str(m["subject_key"]).startswith("alert:visit:")]
    assert len(lines) == 1 and lines[0]["body"] == "하늘이의 진료가 내일이에요\n10:30 진료"
    # 약 끝나기 3일 전(끝나는 날 = 오늘 + 6 → 3일 뒤 날의 9시)
    three = datetime.combine(today + timedelta(days=3), datetime.min.time().replace(hour=9, minute=5), SEOUL)
    _tick(three)
    _tick(three + timedelta(minutes=20))
    ends = [m for m in rows_of(mom.pull_all(), "chat_message") if str(m["subject_key"]).startswith("alert:end_soon:")]
    assert len(ends) == 1 and ends[0]["body"].startswith("하늘이의 약이 3일 뒤 떨어져요")
    assert all("약A" not in m["body"] and "[병원 1]" not in m["body"] for m in lines + ends)
