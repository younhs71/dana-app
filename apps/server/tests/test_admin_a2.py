"""관리자 웹 A2 대화 스튜디오(계획서 v4.0 SRV-ADM-05 · 결정 D-A3 '시험 가구 실제 실행만').

시험 ID: AT-ADM-S1-01~ · AT-ADM-S2-01~ · AT-ADM-S3-01~ · AT-ADM-S4-01~ · AT-ADM-F1-4-01~.
예시는 엄마 · 하늘이(실명 · 약 이름 없음).
"""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from dana.sync import occurrence_id
from tests.test_admin_a0 import get, token
from tests.test_admin_a1 import post, sql
from tests.test_people_sync import (
    _bundle_of,
    _child_phone,
    add_med_and_schedule,
    consent_all,
    iso,
    rows_of,
    up,
)


def _alias(kid: str) -> str:
    from dana import history
    from dana.db import session_factory

    db = session_factory()()
    try:
        a = history.household(db, kid)
        db.commit()
        return a
    finally:
        db.close()


def _marked(c, family) -> str:
    alias = _alias(family["kid"])
    r = post(c, "/admin/api/studio/households", {"household": alias, "label": "T-01", "reason": "에뮬레이터 2대 가족"})
    assert r.status_code == 200, r.text
    return alias


def test_scenarios_list_with_actions(admin, family):
    """AT-ADM-S2-01: SC01~SC16 목록 · 버튼은 글자 + 동작 이름(F-02) · 등급 · 여정 · 7일 건수"""
    c, _ = admin
    r = get(c, "/admin/api/studio/scenarios", token())
    assert r.status_code == 200, r.text
    j = r.json()
    codes = [s["code"] for s in j["scenarios"]]
    assert codes[0] == "SC01" and "SC16" in codes and len(codes) == 16
    sc03 = next(s for s in j["scenarios"] if s["code"] == "SC03")
    assert [b["action"] for b in sc03["buttons"]] == ["change_time", "proxy_record", "close_no_record"]
    assert sc03["buttons"][1]["word"].startswith("대신 적기") and sc03["where"] == "server"
    assert sc03["grade"] == "D" and sc03["week"]["sent"] == 0
    assert len(j["journeys"]) == 4 and len(j["policy"]) == 4
    one = get(c, "/admin/api/studio/scenarios/SC01", token()).json()
    assert one["trigger"].startswith("기록 저장") and one["counted"] is True and one["conditions"]
    assert get(c, "/admin/api/studio/scenarios/SC99", token()).status_code == 404
    assert get(c, "/admin/api/studio/scenarios").status_code == 401


def test_test_run_only_for_test_household(admin, family):
    """AT-ADM-S3-01: 시험 가구가 아니면 409, 지정은 이유 필수 · 감사, 실제로 보내면 아이 폰이 받아 감"""
    c, _ = admin
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    child = _child_phone(family)
    alias = _alias(kid)
    assert (
        post(c, "/admin/api/studio/scenarios/SC01/test-run", {"household": alias, "reason": "시험"}).status_code == 409
    )
    r = post(c, "/admin/api/studio/households", {"household": alias, "label": "T-01", "reason": " "})
    assert r.status_code == 422
    _marked(c, family)
    assert get(c, "/admin/api/studio/households", token()).json()["items"] == [{"label": "T-01", "household": alias}]
    assert (
        post(c, "/admin/api/studio/households", {"household": alias, "label": "T-02", "reason": "x"}).status_code == 409
    )
    r = post(c, "/admin/api/studio/scenarios/SC01/test-run", {"household": "T-01", "reason": "새 약 몸 묻기 확인"})
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["event_id"].startswith(f"studio:SC01:{alias}:") and j["label"] == "T-01"
    # 1분 안 같은 시험은 막음(중복)
    assert post(c, "/admin/api/studio/scenarios/SC01/test-run", {"household": "T-01", "reason": "x"}).status_code == 409
    msgs = [m for m in rows_of(child.pull_all(), "chat_message") if m.get("scenario_code") == "SC01"]
    assert len(msgs) == 1 and msgs[0]["state"] == "open" and msgs[0]["body"].startswith("(시험) ")
    # 사건 따라가기(F1-2)에 보낸 단계 + 받아 감
    ev = get(c, f"/admin/api/events/{j['event_id']}", token()).json()
    titles = [s["title"] for s in ev["steps"]]
    assert "대화 스튜디오 시험 물음 보냄(운영자)" in titles
    assert any("받아 감" in t for t in titles) and ev["alias"] == f"studio:SC01·{alias}"
    acts = [a[0] for a in sql("SELECT action FROM admin_audit ORDER BY at").all()]
    assert acts == ["test_household_mark", "studio_test_run", "event_view"]


def test_day_map_and_sc10_retest(admin, family):
    """AT-ADM-S1-01 · AT-ADM-F1-4-01: 하루 지도(내용 없음) · SC10 재시험 물음 → 보호자 대신 적기 → 조용히 닫힘"""
    c, _ = admin
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    _, _, sched = add_med_and_schedule(mom, kid)
    child = _child_phone(family)
    alias = _marked(c, family)
    r = post(c, "/admin/api/studio/retest/sc10", {"household": "T-01", "reason": "SC10 양쪽 화면"})
    assert r.status_code == 200, r.text
    j = r.json()
    # 서버는 그 사람 시간대(기본 서울)의 오늘로 회차를 고름 → 시험도 같은 날짜로(UTC 15시~24시엔 하루 다름)
    day = datetime.now(ZoneInfo("Asia/Seoul")).date().isoformat()
    occ = occurrence_id(sched, day)
    assert j["event_id"] == f"dose:{occ}" and j["slot_word"] == "아침"
    child.pull_all()
    planned = datetime.now(UTC).replace(microsecond=0) - timedelta(minutes=5)
    res = mom.push(
        up(
            "dose_occurrence",
            {
                "id": occ,
                "person_id": kid,
                "schedule_id": sched,
                "bundle_id": _bundle_of(mom, sched),
                "local_date": day,
                "planned_at": iso(planned),
                "status": "taken",
                "taken_at": iso(planned),
                "entered_via": "guardian",
            },
        )
    )
    assert res[0]["status"] == "ok", res
    ev = get(c, f"/admin/api/events/dose:{occ}", token()).json()
    assert ev["scenario"] == "SC10" and any("조용히 닫음" in s["title"] for s in ev["steps"])
    # 같은 회차는 다시 열지 않음 → 남은 회차가 없으면 409
    assert post(c, "/admin/api/studio/retest/sc10", {"household": "T-01", "reason": "x"}).status_code == 409
    d = get(c, f"/admin/api/studio/day?household={alias}", token())
    assert d.status_code == 200, d.text
    dj = d.json()
    assert dj["label"] == "T-01" and dj["household"] == alias
    lanes = {i["lane"] for i in dj["items"]}
    assert "patient" in lanes
    assert any(i["title"] == "대신 적어서 닫힘 한 줄(SC10)" for i in dj["items"])
    assert dj["checks"]["proxy_closed"] == 1
    for word in ("하늘이", "엄마", "약A", "소아과"):
        assert word not in d.text
    assert get(c, "/admin/api/studio/day?household=H-ZZZ", token()).status_code == 404


def test_campaigns_lists_notices(admin, family):
    """AT-ADM-S4-01: 다나 소식 방 공지 목록 · 읽음 수 · 이번 주 건수"""
    c, _ = admin
    from dana.db import session_factory
    from dana.models import Notice

    db = session_factory()()
    db.add(Notice(title="12/10 서버 점검 안내", body="잠시 기록이 늦게 올라가요", important=True))
    db.commit()
    db.close()
    j = get(c, "/admin/api/studio/campaigns", token()).json()
    assert j["items"][0]["title"] == "12/10 서버 점검 안내" and j["items"][0]["state"] == "게시 중"
    assert j["items"][0]["reads"] == 0 and j["week_sent"] == 1 and j["week_limit"] == 1
