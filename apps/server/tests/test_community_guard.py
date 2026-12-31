"""지키기(COM-5): 신고 · 내보내기 추천 · 멈춤 · 처분 · 신호 · 정기 작업 · 단계 바꾸기(시나리오 커뮤니티 v4.1).

페르소나: 환자 혼자 여럿 · 14~19살 환자 · 운영자.
"""

import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
import sqlalchemy as sa

from tests.test_admin_a0 import admin  # noqa: F401
from tests.test_community import CM, _adm, _adult, _code, _enter, _groups, _ok, _profile, _run
from tests.test_community_entry import ALL, TEEN, _age, _list
from tests.test_community_posts import _posted
from tests.test_community_talk import _ago, _in, _old_words, _room, _said, _say, _texts
from tests.test_identity_idn1 import call, idn  # noqa: F401
from tests.test_settings_s0 import _put

G = f"{CM}/groups/{ALL}"


@pytest.fixture
def pushed(monkeypatch) -> list:  # noqa: ANN001
    """관리자 폰에 보낸 알림(내용 없음)"""
    from dana.community import signals

    out: list = []
    monkeypatch.setattr(signals, "push", lambda: out.append(1))
    return out


def _ref(p, name: str) -> str:  # noqa: ANN001
    d = call(p, "GET", f"{G}/people").json()
    return next(x["id"] for x in [*d["now"], *d["others"]] if x["nickname"] == name)


def _report(p, kind: str, target: str, reason: str = "abuse"):  # noqa: ANN001, ANN202
    return call(p, "POST", f"{G}/reports", {"kind": kind, "id": target, "reason": reason})


def _vote(p, ref: str, reason: str = "sell"):  # noqa: ANN001, ANN202
    return call(p, "POST", f"{G}/votes", {"person": ref, "reason": reason})


def _member(me: str, **v) -> None:  # noqa: ANN003
    from dana.models import CmMember

    _run(lambda s: s.execute(sa.update(CmMember).where(CmMember.person_id == me).values(**v)))


def _status(me: str) -> str:
    from dana.models import CmMember

    return _run(lambda s: s.scalar(sa.select(CmMember.status).where(CmMember.person_id == me)))


def _tick() -> dict:
    from dana.community import daily

    return _run(daily.tick)


def _names(n: int) -> list[str]:
    return ["가온", "나래", "다솜", "라온", "마루", "바다", "사랑"][:n]


def _five(idn) -> list:  # noqa: ANN001, F811
    """여섯 사람: 맨 앞 사람을 뒤 다섯이 추천한다"""
    six = _in(idn, *_names(6))
    ref = _ref(six[1], "가온")
    for p in six[1:]:
        assert _vote(p, ref).status_code == 200
    return six


def _case(c, state: str = "muted") -> str:  # noqa: ANN001
    return next(x["id"] for x in _ok(_adm(c, "GET", "/cases"))["items"] if x["state"] == state)


def _decide(c, cid: str, result: str, **more):  # noqa: ANN001, ANN003, ANN202
    return _adm(c, "POST", f"/cases/{cid}/decide", {"result": result, "reason": "대화를 보고 정함", **more})


# ── 신고 ────────────────────────────────────────────────────────


@pytest.mark.scenario("UT-CM9p-01")
def test_three_reports_fold(idn):  # noqa: ANN001, F811
    a, b, c, d, e = _in(idn, *_names(5))
    mid = _said(a, "거친 말")["id"]
    assert _report(b, "message", mid).json() == {"folded": False}
    _code(_report(b, "message", mid), 409, "CMU0016")  # 같은 사람 두 번은 한 번
    assert _report(c, "message", mid).json() == {"folded": False}
    assert _texts(_room(e)) == ["거친 말"]
    assert _report(d, "message", mid).json() == {"folded": True}
    seen = [m for m in _room(e)["messages"] if m["id"] == mid][0]
    assert (seen["text"], seen["folded"]) == ("", True)
    assert _status(a.me) == "active"  # 신고로는 멈추지 않는다


def test_money_folds_at_once_and_self_report_refused(idn):  # noqa: ANN001, F811
    a, b = _in(idn, *_names(2))
    mid = _said(a, "보내 주세요")["id"]
    _code(_report(a, "message", mid), 422, "COM0004")
    assert _report(b, "message", mid, "money").json() == {"folded": True}
    _put(idn, "cm_report_once", "0")
    mid = _said(a, "또 보내 주세요")["id"]
    assert _report(b, "message", mid, "money").json() == {"folded": False}


def test_report_post_comment_person_group(idn, admin):  # noqa: ANN001, F811
    a, b = _in(idn, *_names(2))
    pid = _posted(a, "이상한 글")
    cid = str(uuid.uuid4())
    call(a, "POST", f"{G}/posts/{pid}/comments", {"id": cid, "text": "이상한 댓글"})
    assert _report(b, "comment", cid).status_code == 200
    assert _report(b, "post", pid, "privacy").json() == {"folded": True}
    _code(call(b, "GET", f"{G}/posts/{pid}"), 404, "CMU0018")
    assert _report(b, "person", _ref(b, "가온")).status_code == 200
    assert _report(b, "group", ALL).status_code == 200
    items = _ok(_adm(admin[0], "GET", "/cases"))["items"]
    # 한 사람에 대한 것은 한 건에 모이고, 모임 신고는 따로
    assert sorted((x["nickname"], x["reports"]) for x in items) == [("가온", 3), ("모임 전체", 1)]
    one = _ok(_adm(admin[0], "GET", f"/cases/{next(x['id'] for x in items if x['reports'] == 3)}"))
    assert {s["kind"] for s in one["said"]} == {"post", "comment"} and "이상한 글" in str(one["said"])
    whole = next(x["id"] for x in items if x["reports"] == 1)
    _code(_decide(admin[0], whole, "remove", shown="abuse"), 422, "ADM0093")
    _ok(_decide(admin[0], whole, "none"))


# ── 추천 ────────────────────────────────────────────────────────


@pytest.mark.scenario("IT-COM-09", "UT-CM11-01")
def test_fifth_vote_mutes(idn, pushed):  # noqa: ANN001, F811
    six = _in(idn, *_names(6))
    a = six[0]
    mid = _said(six[1], "안녕하세요")["id"]
    pid = _posted(six[1])
    ref = _ref(six[1], "가온")
    for p in six[1:5]:
        assert _vote(p, ref).status_code == 200
    _code(_vote(six[1], ref), 409, "CMU0016")
    assert _status(a.me) == "active" and not pushed
    _vote(six[5], ref)
    assert _status(a.me) == "muted"
    assert _wait(pushed)
    # 읽기와 내 이야기 한 번만 된다
    assert _texts(_room(a)) == ["안녕하세요"] and call(a, "GET", f"{G}/posts").status_code == 200
    other = _ref(a, "나래")
    for r in (
        _say(a, "왜요"),
        call(a, "PUT", f"{G}/messages/{mid}/reaction", {"code": "feel"}),
        call(
            a,
            "POST",
            f"{G}/posts",
            {"id": str(uuid.uuid4()), "title": "글", "situation": "가", "tried": "나"}
            | {"outcome": "다", "topic": "life"},
        ),
        call(a, "POST", f"{G}/posts/{pid}/comments", {"id": str(uuid.uuid4()), "text": "댓글"}),
        _vote(a, other),
    ):
        _code(r, 403, "CMU0007")
    case = call(a, "GET", f"{G}/case").json()
    assert (case["status"], case["reason"], case["told"]) == ("muted", "sell", False)
    assert call(a, "POST", f"{G}/case/story", {"text": "오해예요"}).json()["told"] is True
    _code(call(a, "POST", f"{G}/case/story", {"text": "한 번 더"}), 409, "CMU0020")


def _wait(out: list) -> bool:
    import time

    for _ in range(50):
        if out:
            return True
        time.sleep(0.02)
    return False


@pytest.mark.scenario("UT-CM10-01")
def test_who_may_vote_in_stage_three(idn):  # noqa: ANN001, F811
    six = _in(idn, *_names(6))
    _put(idn, "cm_vote_member_days", "7")
    _put(idn, "cm_vote_daily_max", "3")
    a = six[0]
    _member(a.me, joined_at=_ago(days=6))
    refs = [_ref(a, n) for n in _names(6)[1:]]
    assert _code(_vote(a, refs[0]), 403, "CMU0017")["days"] == 7
    _member(a.me, joined_at=_ago(days=8))
    for r in refs[:3]:
        assert _vote(a, r).status_code == 200
    assert _code(_vote(a, refs[3]), 403, "CMU0017")["why"] == "daily"
    _code(_vote(a, refs[0]), 409, "CMU0016")


@pytest.mark.scenario("IT-COM-10")
def test_never_removed_by_itself(idn, pushed):  # noqa: ANN001, F811
    from dana.models import CmCase

    a = _five(idn)[0]
    assert _wait(pushed)
    assert _tick()["cm_reminded"] == 0
    _run(lambda s: s.execute(sa.update(CmCase).values(muted_at=_ago(days=60))))
    assert _tick()["cm_reminded"] == 1
    assert _tick()["cm_reminded"] == 0  # 24시간마다 한 번
    _run(lambda s: s.execute(sa.update(CmCase).values(reminded_at=_ago(hours=25))))
    assert _tick()["cm_reminded"] == 1
    _member(a.me, last_seen_at=datetime.now(UTC))
    assert _status(a.me) == "muted"


def test_leaving_does_not_unmute(idn, pushed):  # noqa: ANN001, F811
    a = _five(idn)[0]
    assert call(a, "POST", f"{G}/leave").status_code in (200, 204)
    assert _enter(a, ALL).json()["status"] == "muted"


# ── 처분 ────────────────────────────────────────────────────────


@pytest.mark.scenario("IT-COM-11", "UT-CMA1-01")
def test_nothing_wrong(idn, admin, pushed):  # noqa: ANN001, F811
    six = _five(idn)
    c, _ = admin
    cid = _case(c)
    _code(_adm(c, "POST", f"/cases/{cid}/decide", {"result": "none", "reason": " "}), 422, "ADM0003")
    assert _status(six[0].me) == "muted"
    _ok(_decide(c, cid, "none"))
    assert _status(six[0].me) == "active" and _say(six[0], "고마워요").status_code == 200
    ref = _ref(six[2], "나래")
    for p in six[2:]:
        assert _code(_vote(p, ref), 403, "CMU0017")["why"] == "blocked"
    from dana.models import AdminAudit, CmCase

    _run(lambda s: s.execute(sa.update(CmCase).values(decided_at=_ago(days=31))))
    assert _vote(six[2], ref).status_code == 200
    log = _run(lambda s: s.scalar(sa.select(AdminAudit.reason).where(AdminAudit.action == "cm_case_decide")))
    assert log == "대화를 보고 정함"


def test_hide_only(idn, admin):  # noqa: ANN001, F811
    a, b = _in(idn, *_names(2))
    mid = _said(a, "이건 좀")["id"]
    _report(b, "message", mid)
    _ok(_decide(admin[0], _case(admin[0], "waiting"), "hide", shown="abuse"))
    assert _texts(_room(b)) == [""] and _say(a, "네").status_code == 200


@pytest.mark.scenario("IT-COM-12", "UT-CM11b-01")
def test_back_after_thirty_days(idn, admin, pushed):  # noqa: ANN001, F811
    a = _five(idn)[0]
    _ok(_decide(admin[0], _case(admin[0]), "remove", shown="abuse"))
    day = date.today() + timedelta(days=30)
    mine = call(a, "GET", f"{G}/case").json()
    assert (mine["status"], mine["reason"]) == ("removed", "abuse")
    assert abs((date.fromisoformat(mine["date"]) - day).days) <= 1
    _code(call(a, "GET", f"{G}/room"), 403, "CMU0008")
    assert call(a, "GET", f"{G}/posts").status_code == 200  # 경험 나눔은 읽을 수 있다
    _tick()
    assert _status(a.me) == "removed"
    _member(a.me, return_date=date.today() - timedelta(days=1))
    assert _tick()["cm_back"] == 1
    assert next(g for g in _list(a)["groups"] if g["id"] == ALL)["mine"] is None
    # 원래 방이 찼으면 기다리거나 자리 있는 방으로
    r = _enter(a, ALL).json()
    assert (r["status"], r["waiting"]) == ("active", False)


@pytest.mark.scenario("IT-COM-13")
def test_banned_account_stays_out_after_reset(idn, admin, pushed):  # noqa: ANN001, F811
    from dana.models import CmBan

    a = _five(idn)[0]
    cid = _case(admin[0])
    _code(_decide(admin[0], cid, "ban", shown="sell"), 422, "ADM0093")  # 까닭 넷 가운데 하나
    _ok(_decide(admin[0], cid, "ban", shown="sell", ban="sell"))
    _code(_enter(a, ALL), 403, "CMU0008")
    hashes = _run(lambda s: list(s.scalars(sa.select(CmBan.account_hash))))
    assert len(hashes) == 1 and "@" not in hashes[0] and len(hashes[0]) == 64
    # 초기화하고 같은 계정으로 다시 가입
    _reborn(a)
    p, _ = _adult(idn, "가온")
    _profile(p, "새이름")
    assert _code(_enter(p, ALL), 403, "CMU0008")["date"] is None
    assert next(g for g in _list(p)["groups"] if g["id"] == ALL)["mine"]["status"] == "banned"
    # 다른 계정은 들어온다
    q, _ = _adult(idn, "다른 사람")
    _profile(q, "다른이름")
    assert _enter(q, ALL).status_code == 200


def _reborn(p) -> None:  # noqa: ANN001
    """앱 초기화: 계정 연결을 끊고 모임 자료를 지운다"""
    from dana.community import erasing
    from dana.models import AccountIdentity, AccountPerson

    def go(s) -> None:  # noqa: ANN001
        now = datetime.now(UTC)
        erasing.hide(s, p.me, now)
        erasing.purge(s, p.me)
        acc = s.scalar(sa.select(AccountPerson.account_id).where(AccountPerson.person_id == p.me))
        s.execute(sa.update(AccountPerson).where(AccountPerson.person_id == p.me).values(ended_at=now))
        s.execute(sa.update(AccountIdentity).where(AccountIdentity.account_id == acc).values(revoked_at=now))

    _run(go)


@pytest.mark.scenario("IT-COM-14")
def test_erase_takes_reports_too(idn):  # noqa: ANN001, F811
    from dana.community import erasing
    from dana.models import CmCase, CmReport, CmSignal

    a, b, c = _in(idn, *_names(3))
    mid = _said(a, "말")["id"]
    pid = _posted(b, "남의 글")
    ca, cb = str(uuid.uuid4()), str(uuid.uuid4())
    call(a, "POST", f"{G}/posts/{pid}/comments", {"id": ca, "text": "하나"})
    call(c, "POST", f"{G}/posts/{pid}/comments", {"id": cb, "text": "둘", "parent": ca})
    _report(b, "message", mid)
    _old_words(a)
    _run(lambda s: erasing.hide(s, a.me, datetime.now(UTC)))
    assert _texts(_room(b)) == [""]
    _run(lambda s: erasing.purge(s, a.me))
    for model in (CmCase, CmReport, CmSignal):
        assert _run(lambda s, m=model: s.scalar(sa.select(sa.func.count()).select_from(m))) == 0
    assert [x["text"] for x in call(b, "GET", f"{G}/posts/{pid}").json()["thread"]] == ["둘"]


# ── 신호 ────────────────────────────────────────────────────────


@pytest.mark.scenario("IT-COM-16")
def test_urgent_word_goes_and_rings(idn, admin, pushed):  # noqa: ANN001, F811
    from dana.models import CmWord

    a, b = _in(idn, *_names(2))
    _run(lambda s: s.add(CmWord(kind="urgent", word="급한말", word_key="급한말")))
    m = _said(a, "급한말 이에요")
    assert m["help"] is True and _wait(pushed)
    assert [x["help"] for x in _room(b)["messages"] if x["kind"] == "text"] == [False]
    w = _ok(_adm(admin[0], "GET", "/watch"))
    room = next(r for r in w["rooms"] if r["group_id"] == ALL)
    assert room["state"] == "urgent" and w["people"][0]["kinds"] == {"urgent": 1}
    assert "급한말" not in str(w)
    w = _ok(_adm(admin[0], "POST", f"/rooms/{room['id']}/ok"))
    assert next(r for r in w["rooms"] if r["group_id"] == ALL)["state"] == "quiet" and w["people"] == []


def test_blocked_words_are_counted_not_kept(idn, admin):  # noqa: ANN001, F811
    a, _b = _in(idn, *_names(2))
    for _ in range(2):
        _code(_say(a, "010-1234-5678로 주세요"), 422, "CMU0012")
    w = _ok(_adm(admin[0], "GET", "/watch"))
    assert next(r for r in w["rooms"] if r["group_id"] == ALL)["blocked"] == 2
    assert w["people"][0]["nickname"] == "가온" and "1234" not in str(w)


# ── 정기 작업 ───────────────────────────────────────────────────


@pytest.mark.scenario("IT-COM-07")
def test_idle_seat_is_freed(idn):  # noqa: ANN001, F811
    from dana.models import CmMember

    a, b = _in(idn, *_names(2))
    _said(a, "제 말")
    _member(a.me, last_seen_at=_ago(days=31))
    _member(b.me, last_seen_at=_ago(days=29))
    assert _tick()["cm_seats_freed"] == 1

    def seat(me: str) -> tuple:
        q = sa.select(CmMember.status, CmMember.room_id).where(CmMember.person_id == me)
        return _run(lambda s: tuple(s.execute(q).one()))

    assert seat(a.me) == ("active", None) and seat(b.me)[1] is not None
    assert _texts(_room(b)) == ["제 말"]
    assert _texts(_room(a)) == ["제 말"]  # 다시 열면 앉는다
    assert seat(a.me)[1] is not None


@pytest.mark.scenario("IT-COM-08")
def test_ninety_days(idn):  # noqa: ANN001, F811
    from dana.models import CmMessage, CmReaction, CmSave

    a, b = _in(idn, *_names(2))
    old, new = _said(a, "오래된 말")["id"], _said(a, "새 말")["id"]
    call(b, "PUT", f"{G}/messages/{old}/reaction", {"code": "feel"})
    call(b, "PUT", f"{G}/messages/{old}/save", {"on": True})
    _posted(a, "남을 글")

    def age(mid: str, days: int) -> None:
        when = _ago(days=days)
        v = {"sent_at": when, "expires_at": when + timedelta(days=90)}
        _run(lambda s: s.execute(sa.update(CmMessage).where(CmMessage.id == mid).values(**v)))

    age(old, 91)
    age(new, 89)
    assert _tick()["cm_messages_purged"] == 1 and _tick()["cm_messages_purged"] == 0
    left = _run(lambda s: set(s.scalars(sa.select(CmMessage.id).where(CmMessage.kind == "text"))))
    assert left == {new}
    for model in (CmReaction, CmSave):
        assert _run(lambda s, m=model: s.scalar(sa.select(sa.func.count()).select_from(m))) == 0
    assert len(call(b, "GET", f"{G}/posts").json()["posts"]) == 1


@pytest.mark.scenario("IT-COM-06")
def test_ten_waiting_open_a_room(idn):  # noqa: ANN001, F811
    from dana.models import CmRoom

    gid = _groups()["patient"]
    _put(idn, "cm_open", "1")
    _put(idn, "cm_room_total_max", "1")
    _put(idn, "cm_wait_open_max", "3")
    out = []
    for n in _names(4):
        p, _ = _adult(idn, n)
        _profile(p, n)
        out.append(_enter(p, gid).json()["waiting"])
    # 셋째로 기다린 사람이 오면 새 방 하나가 열린다
    assert out[:3] == [False, True, True]
    assert _run(lambda s: s.scalar(sa.select(sa.func.count()).select_from(CmRoom).where(CmRoom.group_id == gid))) >= 2


@pytest.mark.scenario("IT-COM-27")
def test_new_year_turns_teen_into_adult(idn, monkeypatch):  # noqa: ANN001, F811
    from dana.community import people

    for key in ("cm_open", "cm_all_open", "cm_peer"):
        _put(idn, key, "1")
    p, me = _adult(idn, "a")
    _age(me, 19)
    _profile(p, "하늘이")
    assert _enter(p, TEEN).status_code == 200
    assert _say(p, "안녕", gid=TEEN).status_code == 200
    year = datetime.now(UTC).astimezone().year
    monkeypatch.setattr(people, "today", lambda: date(year, 12, 31))
    assert ALL not in {g["id"] for g in _list(p)["groups"]}
    monkeypatch.setattr(people, "today", lambda: date(year + 1, 1, 1))
    assert {ALL, TEEN} <= {g["id"] for g in _list(p)["groups"]}
    room = _room(p, TEEN)
    assert room["read_only"] is True and _texts(room) == ["안녕"]
    _code(_say(p, "더", gid=TEEN), 403, "CMU0003")


# ── 단계 바꾸기 ─────────────────────────────────────────────────


@pytest.mark.scenario("UT-CMAH-01", "UT-CMA8-03")
def test_stage_waits_seven_days(idn, admin):  # noqa: ANN001, F811
    from dana.models import CmStageChange

    a = _in(idn, "가온")[0]
    c, _ = admin
    _ok(_adm(c, "PUT", "/settings/cm_room_active_max", {"value": 50, "reason": "넓게", "confirm": True}))
    up = {"to": 2, "reason": "열린 시범"}
    _code(_adm(c, "POST", "/stage", up), 409, "ADM0091")
    got = _ok(_adm(c, "POST", "/stage", up | {"legal": True}))["stage"]
    assert (got["now"], got["pending"]["to"]) == (1, 2)
    note = _room(a)["notice"]
    assert "모임 규칙이 바뀌어요" in note["title"]
    body = call(a, "GET", f"{G}/notices/{note['id']}").json()
    assert "30명까지" in body["body"]
    _code(_adm(c, "POST", "/stage", up | {"legal": True}), 422, "ADM0093")  # 예약은 하나

    def shift(days: float) -> None:
        _run(lambda s: s.execute(sa.update(CmStageChange).values(apply_at=CmStageChange.apply_at - timedelta(days))))
        _tick()

    shift(6)
    assert _ok(_adm(c, "GET", "/today"))["stage"]["now"] == 1
    _ok(_adm(c, "POST", "/stage/cancel", {"reason": "아직"}))
    shift(2)
    assert _ok(_adm(c, "GET", "/today"))["stage"] | {"notice_days": 7} == {"now": 1, "notice_days": 7, "pending": None}
    assert _room(a)["notice"] is None
    _ok(_adm(c, "POST", "/stage", up | {"legal": True}))
    shift(7.1)
    assert _ok(_adm(c, "GET", "/today"))["stage"]["now"] == 2
    by = {x["key"]: x["value"] for x in _ok(_adm(c, "GET", "/guard"))["settings"]}
    assert by["cm_room_active_max"] == 30  # 따로 고친 값은 지워지고 단계의 값으로
    assert _ok(_adm(c, "POST", "/stage", {"to": 1, "reason": "되돌림"}))["stage"]["now"] == 1  # 내리기는 바로
