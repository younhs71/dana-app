"""모임 알림과 자동 점검(COM-6, 시나리오 커뮤니티 v4.1): 간격 · 밤 · 답글 · 열림 · 자리 · 처분 · 부탁 · 보호자.

페르소나: 환자 혼자 여럿 · 14~19살 환자와 보호자 둘 · 보호자만.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
import sqlalchemy as sa

from tests.test_admin_a0 import admin  # noqa: F401
from tests.test_community import CM, _adm, _adult, _code, _enter, _groups, _ok, _profile, _run
from tests.test_community_entry import ALL, TEEN, _age
from tests.test_community_guard import _five, _member
from tests.test_community_posts import _posted
from tests.test_community_talk import _in, _room, _said
from tests.test_identity_idn1 import call, idn  # noqa: F401
from tests.test_settings_s0 import _put


@pytest.fixture
def phone(monkeypatch):  # noqa: ANN001, ANN201
    """가짜 FCM과 시계. at(시각)으로 옮기고 go()로 정기 작업을 돌려 새로 나간 (받은 폰, 종류, 번호)를 받는다.

    말의 시각은 실제 시계라, 가짜 시계는 '지금'에서 얼마나 떨어졌나와 밤인지만 정한다"""
    from dana import push
    from dana.community import daily, notify

    out: list = []

    class Fake:
        def try_send(self, token: str, kind: str = "sync", more: dict | None = None) -> tuple[bool, str]:
            assert kind == "club" and set(more or {}) == {"k", "id"}  # 종류와 번호 말고는 아무것도 안 나간다
            out.append((token, more["k"], more["id"]))
            return True, "ok"

    monkeypatch.setattr(push, "tester", lambda: Fake())

    class Phone:
        night = False
        later = timedelta(0)

        def has(self, p) -> None:  # noqa: ANN001
            r = call(p, "POST", "/v1/devices/push", {"token": f"token-of-{p.me}"})
            assert r.status_code == 204, r.text

        def go(self) -> list[tuple[str, str, str]]:
            from dana.access import bypass
            from dana.db import session_factory

            out.clear()
            with session_factory()() as db:
                with bypass(db):
                    daily.tick(db)
                db.commit()
                with bypass(db):
                    notify.flush(db)
                db.commit()
            return [(t.removeprefix("token-of-"), k, i) for t, k, i in out]

    ph = Phone()
    monkeypatch.setattr(notify, "clock", lambda: datetime.now(UTC) + ph.later)
    monkeypatch.setattr(notify, "is_night", lambda db, at: ph.night)
    monkeypatch.setattr(notify, "_woke", lambda db, now: now - timedelta(hours=12))
    monkeypatch.setattr(notify, "_after_night", lambda db, at: at + timedelta(hours=8) if ph.night else at)
    return ph


def _kinds(got: list) -> list[tuple[str, str]]:
    return [(who, k) for who, k, _ in got]


def _look(p, push_id: str):  # noqa: ANN001, ANN202
    return call(p, "GET", f"{CM}/pushes/{push_id}")


def test_night_hours(client):  # noqa: ANN001, ARG001
    from dana.community import notify

    def at(h: int, m: int = 0) -> datetime:
        return datetime(2026, 12, 28, h, m, tzinfo=notify.SEOUL)

    def check(db) -> None:  # noqa: ANN001
        assert [h for h in range(24) if notify.is_night(db, at(h))] == [0, 1, 2, 3, 4, 5, 6, 22, 23]
        assert notify._after_night(db, at(23, 30)) == at(7) + timedelta(days=1)
        assert notify._after_night(db, at(3)) == at(7)
        assert notify._after_night(db, at(12)) == at(12)
        assert notify._woke(db, at(12)) == at(7) and notify._woke(db, at(3)) == at(7) - timedelta(days=1)

    _run(check)


@pytest.mark.scenario("IT-COM-22")
def test_gap_and_night(idn, phone):  # noqa: ANN001, F811
    a, b, c = _in(idn, "햇살", "도토리", "봄날")
    for p in (a, b):
        phone.has(p)
    for i in range(10):
        _said(c, f"이야기 {i}")
    got = phone.go()
    assert sorted(_kinds(got)) == sorted([(a.me, "talk"), (b.me, "talk")])  # 열 번 말해도 한 번, 말한 사람은 빼고
    assert _look(a, got[0][2] if got[0][0] == a.me else got[1][2]).json() == {
        "to": "room",
        "group": {"id": ALL, "name": "다나 모두의 방"},
        "ref": None,
    }
    _said(c, "또 이야기")
    assert phone.go() == []  # 30분 안에는 다시 안 울린다
    phone.later = timedelta(minutes=29)
    assert phone.go() == []
    _room(b)  # 도토리는 그새 봤다
    phone.later = timedelta(minutes=31)
    from dana.models import CmMessage

    _run(lambda s: s.execute(sa.update(CmMessage).values(sent_at=CmMessage.sent_at + timedelta(minutes=5))))
    from dana.models import CmMember

    _run(
        lambda s: s.execute(
            sa.update(CmMember)
            .where(CmMember.person_id == b.me)
            .values(last_read_at=sa.func.now() + timedelta(hours=1))
        )
    )
    assert _kinds(phone.go()) == [(a.me, "talk")]
    phone.later, phone.night = timedelta(minutes=70), True
    _run(lambda s: s.execute(sa.update(CmMessage).values(sent_at=CmMessage.sent_at + timedelta(minutes=60))))
    assert phone.go() == []


def test_reply_and_comment(idn, phone):  # noqa: ANN001, F811
    a, b = _in(idn, "햇살", "도토리")
    phone.has(a)
    m = _said(a, "처음 말")
    r = _said(b, "답글이에요", reply_to=m["id"])
    got = phone.go()
    assert _kinds(got) == [(a.me, "reply")]  # 답글을 알렸으면 새 이야기로 또 울리지 않는다
    assert _look(a, got[0][2]).json()["ref"] == r["id"]
    _code(_look(b, got[0][2]), 404, "CMU0018")  # 남의 알림은 없는 것과 같다
    post = _posted(a)
    call(b, "POST", f"{CM}/groups/{ALL}/posts/{post}/comments", {"id": str(uuid.uuid4()), "text": "고마워요"})
    got = [x for x in phone.go() if x[1] == "comment"]
    assert _look(a, got[0][2]).json()["to"] == "post"
    # 내 말에 내가 답하면 안 울린다 · 알림을 끈 모임도 안 울린다
    _said(a, "혼잣말", reply_to=m["id"])
    _member(a.me, notify=False)
    _said(b, "또 답글", reply_to=m["id"])
    phone.later = timedelta(minutes=40)
    assert phone.go() == []


def test_closed_switch_only_test_homes(idn, phone):  # noqa: ANN001, F811
    a, b = _in(idn, "햇살", "도토리")
    phone.has(a)
    _said(b, "안녕하세요")
    _put(idn, "cm_open", "0")
    assert phone.go() == []


def test_held_waits_for_morning(idn, phone):  # noqa: ANN001, F811
    phone.night = True
    six = _five(idn)
    a = six[0]
    phone.has(a)
    assert phone.go() == []
    phone.night, phone.later = False, timedelta(hours=9)
    got = phone.go()
    assert _kinds(got) == [(a.me, "held")]
    assert _look(a, got[0][2]).json()["to"] == "held"
    _member(a.me, status="active")
    assert _look(a, got[0][2]).json()["to"] == "room"


def test_group_opened(idn, admin, phone):  # noqa: ANN001, F811
    from dana.models import CmGroup

    gid = _groups()["patient"]
    _put(idn, "cm_open", "1")
    _run(lambda s: s.execute(sa.update(CmGroup).where(CmGroup.id == gid).values(status="ready")))
    p, p.me = _adult(idn, "a")
    phone.has(p)
    r = call(p, "POST", f"{CM}/groups/{gid}/want")
    assert r.status_code == 200, r.text
    c, _ = admin
    _ok(_adm(c, "PUT", f"/groups/{gid}", {"open": True, "reason": "열 때"}))
    got = phone.go()
    assert _kinds(got) == [(p.me, "open")]
    seen = _look(p, got[0][2]).json()
    assert (seen["to"], seen["group"]["id"]) == ("entry", gid)


def test_seat_opened(idn, phone):  # noqa: ANN001, F811
    gid = _groups(active_max=1, total_max=1)["patient"]
    a, b = _in(idn, "햇살", "도토리", gid=gid)
    phone.has(b)
    assert phone.go() == []
    call(a, "POST", f"{CM}/groups/{gid}/leave", {})
    got = phone.go()
    assert (b.me, "seat") in _kinds(got)
    assert _look(b, got[0][2]).json()["to"] == "room"


@pytest.mark.scenario("UT-CMG5a-01")
def test_lived_asked(idn, phone):  # noqa: ANN001, F811
    a, b, c = _in(idn, "햇살", "도토리", "봄날")
    _put(idn, "cm_stage", "2")
    for p, n in ((b, "도토리"), (c, "봄날")):
        assert _profile(p, n, lived=["admit"]).status_code == 200
        phone.has(p)
    phone.has(a)
    m = _said(a, "무엇을 챙길까요?", lived="admit")
    got = {who: i for who, k, i in phone.go() if k == "lived"}
    assert set(got) == {b.me, c.me}
    aid = _look(b, got[b.me]).json()["ref"]
    seen = call(b, "GET", f"{CM}/lived/{aid}").json()
    assert (seen["code"], seen["text"], seen["status"], seen["gap_days"]) == ("admit", "무엇을 챙길까요?", "sent", 7)
    _code(call(c, "GET", f"{CM}/lived/{aid}"), 404, "CMU0018")
    mid = str(uuid.uuid4())
    for _ in range(2):  # 두 번 눌러도 답은 하나
        r = call(b, "POST", f"{CM}/lived/{aid}/answer", {"id": mid, "text": "슬리퍼요"})
        assert r.status_code == 200, r.text
    mine = [x for x in _room(a)["messages"] if x["text"] == "슬리퍼요"]
    assert len(mine) == 1 and mine[0]["reply"]["id"] == m["id"]
    # 넘어가도 물은 사람에게는 아무것도 안 간다
    other = _look(c, got[c.me]).json()["ref"]
    assert call(c, "POST", f"{CM}/lived/{other}/skip").status_code == 204
    assert [x for x in phone.go() if x[0] == a.me and x[1] not in ("reply",)] == []
    # 그만 받으면 '겪어 본 일'이 꺼진다
    assert call(c, "DELETE", f"{CM}/lived").status_code == 204
    assert call(c, "GET", f"{CM}/profile").json()["profile"]["lived"] == []


@pytest.mark.scenario("UT-CMT3-01")
def test_guardian_told_once(idn, phone):  # noqa: ANN001, F811
    from dana.models import CmPush, Device
    from dana.schema import TABLES

    for key in ("cm_open", "cm_all_open", "cm_peer"):
        _put(idn, key, "1")
    kid, kid.me = _adult(idn, "a")
    _age(kid.me, 16)
    moms = []
    for n in ("b", "c"):
        g, g.me = _adult(idn, n)
        phone.has(g)
        moms.append(g)
    now = datetime.now(UTC)

    def link(s) -> None:  # noqa: ANN001
        cl = TABLES["care_link"]
        for g in moms:
            s.execute(
                sa.insert(cl).values(
                    id=str(uuid.uuid4()),
                    person_id=kid.me,
                    guardian_id=g.me,
                    seq=moms.index(g) + 1,
                    guardian_name=b"-",
                    permission="view",
                    updated_by=kid.me,
                    updated_device=s.scalar(sa.select(Device.id).where(Device.person_id == g.me).limit(1)),
                    created_at=now,
                    updated_at=now,
                )
            )

    _run(link)
    _profile(kid, "별명이")
    assert _enter(kid, TEEN).status_code == 200
    got = phone.go()
    assert sorted(_kinds(got)) == sorted([(g.me, "peer") for g in moms])
    first = next(i for who, _, i in got if who == moms[0].me)
    seen = _look(moms[0], first).json()
    assert seen["to"] == "peer" and set(seen["peer"]) == {"name", "date"}
    assert "별명이" not in str(seen)
    call(kid, "POST", f"{CM}/groups/{TEEN}/leave", {})
    assert _enter(kid, TEEN).status_code == 200
    assert phone.go() == []
    assert _run(lambda s: s.scalar(sa.select(sa.func.count()).select_from(CmPush))) == 2
    # 연결이 끊긴 보호자에게는 보이지 않는다
    cl = TABLES["care_link"]
    _run(lambda s: s.execute(sa.update(cl).where(cl.c.guardian_id == moms[0].me).values(deleted_at=now)))
    _code(_look(moms[0], first), 404, "CMU0018")


@pytest.mark.scenario("IT-COM-17")
def test_autocheck_closed(idn, admin, monkeypatch):  # noqa: ANN001, F811
    from dana.config import settings

    a, b = _in(idn, "햇살", "도토리")
    m = _said(a, "안녕하세요")
    _said(b, "반가워요")
    monkeypatch.setattr(settings(), "internal_secret", "s" * 20, raising=False)
    h = {"x-dana-internal": "s" * 20}
    url = "/internal/auto/community"
    r = a.c.get(url, headers=h)
    assert r.status_code == 404 and "안녕" not in r.text
    assert a.c.post(url, headers=h, json={}).status_code in (404, 422)
    c, _ = admin
    assert _ok(_adm(c, "GET", "/watch"))["checks"] == []
    # 켰을 때(법률 검토 뒤): 누구인지 없이 차례만 나가고, 보고를 받으면 다음 시각까지 쉰다
    _put(idn, "cm_autocheck", "1")
    room = a.c.get(url, headers=h).json()["rooms"][0]
    assert [(x["who"], x["text"]) for x in room["lines"]] == [(1, "안녕하세요"), (2, "반가워요")]
    assert a.me not in str(room) and "햇살" not in str(room)
    body = {k: room[k] for k in ("room_id", "from_at", "to_at")} | {
        "summary": "인사를 나눴어요",
        "worry": [{"id": m["id"], "reason": "확인"}, {"id": str(uuid.uuid4()), "reason": "모르는 말"}],
    }
    assert a.c.post(url, headers=h, json=body).json()["worry"] == 1
    assert a.c.get(url, headers=h).json()["rooms"] == []
    (line,) = _ok(_adm(c, "GET", "/watch"))["checks"]
    assert line["summary"] == "인사를 나눴어요"
    assert _adm(c, "POST", f"/checks/{line['id']}/seen").json()["checks"] == []
    assert _ok(_adm(c, "GET", "/watch"))["checks"] == []
