"""어르신 폰 묶음 1 · 서버 규칙(MVP2, 명세 v4.97, 요구사항 NFR-ACC-002).

페르소나: 어르신 환자 + 보호자(옛 3칸 · 새 5단계, 스위치 켬/끔) · 보통 어른. 예시 사람: 하늘이, 엄마(보호자).
"""

from datetime import UTC, date, datetime, timedelta

import pytest
import sqlalchemy as sa

from dana import history, people, support
from dana.access import bypass
from dana.db import session_factory
from dana.models import HouseholdAlias, TestHousehold
from dana.schema import TABLES
from tests.test_family_alerts_d1226 import _pain, _pair, _risks, sent  # noqa: F401 — sent는 fixture
from tests.test_invite_account import _set_knob
from tests.test_people_sync import TODAY, Phone, iso, nid, rows_of, up


def _set_person(pid: str, **values) -> None:  # noqa: ANN003
    """시험 준비: 예전 서버가 만든 줄처럼 직접 바꾼다"""
    p = TABLES["person"]
    with session_factory()() as db, bypass(db):  # PostgreSQL 행 보안(RLS)에 가려 0줄이 바뀌지 않게
        assert db.execute(sa.update(p).where(p.c.id == pid).values(**values)).rowcount == 1
        db.commit()


def _scale(pid: str) -> str:
    p = TABLES["person"]
    with session_factory()() as db, bypass(db):
        return str(db.execute(sa.select(p.c.severity_scale).where(p.c.id == pid)).scalar())


def _switch(on: bool) -> None:
    with session_factory()() as db:
        support.set_switches(db, {"elder_ui": on})
        db.commit()


def _record(p: Phone, me: str, level: int, word: str, place: dict | None = None) -> str:
    place = place or next(x for x in rows_of(p.pull_all(), "symptom_place") if x["person_id"] == me)
    row = {
        "id": nid(),
        "person_id": me,
        "place_id": place["id"],
        "place_name": place["name"],
        "severity": level,
        "severity_word": word,
        "started_at": iso(datetime.now(UTC)),
        "local_date": TODAY,
        "entered_via": "self",
    }
    return p.push(up("symptom_record", row))[0]["status"]


def _mark_important(p: Phone, me: str) -> dict:
    place = next(x for x in rows_of(p.pull_all(), "symptom_place") if x["person_id"] == me)
    change = {"id": place["id"], "person_id": me, "important": True}
    assert p.push(up("symptom_place", change, place["version"]))[0]["status"] == "ok"
    return place


@pytest.mark.scenario("UT-ELD-CMN-08")
def test_new_people_get_adult_scale():
    """UT-ELD-CMN-08: 65세 이상도 어른 5단계. 13세 이하만 아이 3단계"""
    day = date(2026, 12, 27)
    got = [people.severity_scale(y, day) for y in (1950, 1956, 1961, 1990, 2013, 2014, None)]
    assert got == ["adult5"] * 4 + ["child3", "child3", "adult5"]


def test_calm_motion_follows_elder_age(client):  # noqa: ANN001
    day = date(2026, 12, 27)
    ages = (2013, 1990, 1952, 1951, None)
    assert [people.calm_motion(None, y, day) for y in ages] == [True, False, False, True, False]
    _set_knob("elder_from_age", 70)
    with session_factory()() as db:
        assert people.calm_motion(db, 1956, day) and not people.calm_motion(db, 1957, day)


@pytest.mark.scenario("UT-ELD-CMN-09")
@pytest.mark.scenario("UT-ELD-CMN-10")
def test_old_elder_scale_accepts_both_words(client, sent):  # noqa: ANN001, F811
    """UT-ELD-CMN-09 · 10: 전에 3칸으로 정해진 사람. 새 앱의 5단계도 옛 앱의 말도 받고, 사람 줄은 그대로"""
    pat, me, _, _ = _pair(client)
    _set_person(me, severity_scale="elder3")
    assert _record(pat, me, 4, "a4") == "ok"
    assert _record(pat, me, 3, "e_quite") == "ok"
    assert _record(pat, me, 4, "e_quite") != "ok"  # 말과 숫자가 어긋나면 지금처럼 거절
    assert _scale(me) == "elder3"


def test_adult_scale_still_rejects_elder_words(client, sent):  # noqa: ANN001, F811
    pat, me, _, _ = _pair(client)
    assert _record(pat, me, 3, "e_quite") != "ok"


@pytest.mark.parametrize(("level", "word", "n"), [(3, "a3", 0), (4, "a4", 1), (3, "e_quite", 0), (5, "e_much", 1)])
@pytest.mark.scenario("UT-ELD-CMN-12")
@pytest.mark.scenario("UT-ELD-CMN-13")
@pytest.mark.scenario("UT-ELD-CMN-14")
def test_elder_alert_starts_at_four(client, sent, level, word, n):  # noqa: ANN001, F811
    """UT-ELD-CMN-12 · 13 · 14: 어르신도 4단계부터. 옛 앱의 '꽤'(3)는 알리지 않는다"""
    pat, me, mom, _ = _pair(client)
    _set_person(me, severity_scale="elder3")
    _record(pat, me, level, word)
    assert len(_risks(mom)) == n
    assert sent == ["fcm-token-mom-phone"] * n


@pytest.mark.parametrize(
    ("switch", "large", "via", "n"),
    [(True, True, "self", 1), (False, True, "self", 0), (True, False, "self", 0), (True, True, "other", 0)],
)
@pytest.mark.scenario("UT-ELD-CMN-16")
def test_important_place_tells_family_only_from_elder_screen(client, sent, switch, large, via, n):  # noqa: ANN001, F811
    """정할 것 2: 중요 증상으로 정한 곳은 어르신 화면에서 본인이 적으면 2 중간이어도 알린다. 나머지는 지금 그대로"""
    pat, me, mom, _ = _pair(client)
    place = _mark_important(pat, me)
    _set_person(me, large_text=large)
    _switch(switch)
    if via == "other":  # 다른 곳(중요 표시 없음)
        place = next(x for x in rows_of(pat.pull_all(), "symptom_place") if x["name"] != place["name"])
    assert _record(pat, me, 2, "a2", place) == "ok"
    assert _risks(mom) == ["하늘이가 중요 증상을 기록했어요"] * n


@pytest.mark.parametrize(("switch", "n"), [(True, 1), (False, 0)])
@pytest.mark.scenario("UT-ELD-E5-04")
def test_raising_level_tells_family_once(client, sent, switch, n):  # noqa: ANN001, F811
    """E5 고치기: 3을 4로 올리면 그때 알리고, 다시 5로 올려도 한 번만. 어르신 화면이 아니면 지금처럼 알리지 않는다"""
    pat, me, mom, _ = _pair(client)
    _set_person(me, large_text=True)
    _switch(switch)
    assert _record(pat, me, 3, "a3") == "ok"
    assert _risks(mom) == []
    rec = rows_of(pat.pull_all(), "symptom_record")[-1]
    for i, (level, word) in enumerate([(4, "a4"), (5, "a5")]):
        row = {"id": rec["id"], "person_id": me, "severity": level, "severity_word": word}
        assert pat.push(up("symptom_record", row, rec["version"] + i))[0]["status"] == "ok"
    assert len(_risks(mom)) == n
    assert sent == ["fcm-token-mom-phone"] * n


@pytest.mark.parametrize("switch", [True, False])
def test_seen_by_family_wakes_elder_phone(client, sent, switch):  # noqa: ANN001, F811
    """E5m '딸이 확인했어요': 보호자가 누르면 어르신 폰에 바로 신호. 어르신 화면이 아니면 지금처럼 신호 없음"""
    pat, me, mom, _ = _pair(client)
    _set_person(me, large_text=True)
    _switch(switch)
    _pain(pat, me, 5)
    sent.clear()
    news = next(m for m in rows_of(mom.pull_all(), "chat_message") if str(m["subject_key"]).startswith("alert:risk:"))
    done = {"id": news["id"], "person_id": me, "state": "answered"}
    assert mom.push(up("chat_message", done, news["version"]))[0]["status"] == "ok"
    assert sent == ["fcm-token-patient-phone"] * switch


def test_switch_is_off_until_turned_on(client):  # noqa: ANN001
    assert client.get("/v1/app/version").json()["switches"]["elder_ui"] is False


def test_test_household_gets_elder_screen_before_everyone(client, sent):  # noqa: ANN001, F811
    """두 폰 시험: 스위치를 끈 채로도 시험 가구의 폰(환자 · 보호자)은 켜짐으로 받고, 서버 규칙도 같이 켜진다"""
    pat, me, mom, _ = _pair(client)
    other, _, _, _ = _pair(client)
    with session_factory()() as db, bypass(db):
        alias = history.household(db, me)
        hid = db.scalar(sa.select(HouseholdAlias.id).where(HouseholdAlias.alias == alias))
        db.add(TestHousehold(label="T-01", household_id=hid))
        db.commit()

    def elder(p: Phone) -> bool:
        return client.get("/v1/app/version", headers=p.h).json()["switches"]["elder_ui"]

    assert [elder(p) for p in (pat, mom, other)] == [True, True, False]
    # 병 고르기 · 모임 스위치도 같은 길이다(COM-2)
    for p, on in ((pat, True), (other, False)):
        sw = client.get("/v1/app/version", headers=p.h).json()["switches"]
        assert (sw["cond_pick"], sw["community"]) == (on, on)
    place = _mark_important(pat, me)
    _set_person(me, large_text=True)
    assert _record(pat, me, 2, "a2", place) == "ok"
    assert _risks(mom) == ["하늘이가 중요 증상을 기록했어요"]


@pytest.mark.scenario("UT-ELD-CMN-17")
def test_text_size_150_is_saved(client):  # noqa: ANN001
    """X6f 150%: 허용 값만 넓힘. 모르는 값은 지금처럼 거절"""
    pat, me, _, _ = _pair(client)
    ps = next(x for x in rows_of(pat.pull_all(), "person_setting") if x["person_id"] == me)
    row = {"id": ps["id"], "person_id": me, "text_size": "xxlarge"}
    assert pat.push(up("person_setting", row, ps["version"]))[0]["status"] == "ok"
    bad = {**row, "text_size": "huge"}
    assert pat.push(up("person_setting", bad, ps["version"] + 1))[0]["status"] != "ok"


def test_symptom_recorded_at_is_phone_time(client):  # noqa: ANN001
    """D-1226-73: 인터넷 없이 적은 기록도 적은 때(폰 시계)가 남아 다시 여쭤보기를 제때 센다. 미래면 서버 시각"""
    pat, me, _, _ = _pair(client)
    place = next(x for x in rows_of(pat.pull_all(), "symptom_place") if x["person_id"] == me)
    wrote = datetime.now(UTC).replace(microsecond=0) - timedelta(minutes=50)
    base = {
        "person_id": me,
        "place_id": place["id"],
        "place_name": place["name"],
        "severity": 4,
        "severity_word": "a4",
        "started_at": iso(wrote),
        "local_date": TODAY,
        "entered_via": "self",
    }
    a, b = nid(), nid()
    ahead = datetime.now(UTC) + timedelta(hours=2)
    res = pat.push(
        up("symptom_record", {**base, "id": a, "created_at": iso(wrote), "recorded_at": iso(ahead)}),
        up("symptom_record", {**base, "id": b, "created_at": iso(ahead)}),
    )
    assert [r["status"] for r in res] == ["ok", "ok"], res
    got = {r["id"]: r for r in rows_of(pat.pull_all(), "symptom_record")}

    def at(row: str, col: str) -> datetime:
        return datetime.fromisoformat(got[row][col].replace("Z", "+00:00"))

    assert at(a, "recorded_at") == wrote and at(a, "created_at") > wrote + timedelta(minutes=49)
    assert at(b, "recorded_at") <= datetime.now(UTC) + timedelta(seconds=5)
    # 고쳐도 적은 때는 그대로
    fix = {"id": a, "severity": 3, "severity_word": "a3", "recorded_at": iso(ahead)}
    assert pat.push(up("symptom_record", fix, 1))[0]["status"] == "ok"
    got = {r["id"]: r for r in rows_of(pat.pull_all(), "symptom_record")}
    assert at(a, "recorded_at") == wrote
