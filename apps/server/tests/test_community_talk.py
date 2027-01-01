"""모임 대화(COM-3): 말 · 공감 · 저장 · 찾기 · 가리기 · 부탁 · 오늘의 질문 · 불빛 · 겪은 분께(시나리오 커뮤니티 v4.1).

페르소나: 환자 혼자 여럿 · 14~19살 환자. 보호자는 환우 가족 모임으로.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
import sqlalchemy as sa

from tests.test_community import CM, _adult, _code, _db, _enter, _groups, _profile, _run
from tests.test_community_entry import ALL, TEEN, _age
from tests.test_identity_idn1 import call, idn  # noqa: F401
from tests.test_settings_s0 import _put


def _in(idn, *names: str, gid: str = ALL, **more) -> list:  # noqa: ANN001, ANN003, F811
    """이름마다 가입한 어른 하나를 방에 앉힌다"""
    for key in ("cm_open", "cm_all_open"):
        _put(idn, key, "1")
    out = []
    for n in names:
        p, me = _adult(idn, n)
        p.me = me
        assert _profile(p, n, **more).status_code == 200
        r = _enter(p, gid)
        assert r.status_code == 200, r.text
        out.append(p)
    return out


def _say(p, text: str = "", gid: str = ALL, **more):  # noqa: ANN001, ANN003, ANN202
    return call(p, "POST", f"{CM}/groups/{gid}/messages", {"id": str(uuid.uuid4()), "text": text, **more})


def _said(p, text: str = "", gid: str = ALL, **more) -> dict:  # noqa: ANN001, ANN003
    r = _say(p, text, gid, **more)
    assert r.status_code == 200, r.text
    return r.json()["messages"][0]


def _room(p, gid: str = ALL, **q) -> dict:  # noqa: ANN001, ANN003
    r = p.c.get(f"{CM}/groups/{gid}/room", headers=p.h, params=q)
    assert r.status_code == 200, r.text
    return r.json()


def _texts(d: dict) -> list[str]:
    return [m["text"] for m in d["messages"] if m["kind"] != "system"]


def _set(mid: str, **v) -> None:  # noqa: ANN003
    from dana.models import CmMessage

    _run(lambda s: s.execute(sa.update(CmMessage).where(CmMessage.id == mid).values(**v)))


def _ago(**d: float) -> datetime:
    return datetime.now(UTC) - timedelta(**d)


M = f"{CM}/groups/{ALL}/messages"


def _old_words(p) -> None:  # noqa: ANN001
    """'탈퇴해도 남아요'가 없던 옛 문구에만 동의한 사람으로(탈퇴하면 모두 지워진다)"""
    from dana.models import CmConsent

    _run(lambda s: s.execute(sa.update(CmConsent).where(CmConsent.person_id == p.me).values(text_version="cm-1.0")))


@pytest.mark.scenario("UT-CM4-01", "UT-CM3p-01")
def test_say_and_receive(idn):  # noqa: ANN001, F811
    a, b = _in(idn, "햇살", "도토리")
    first = _room(b)
    joins = [m for m in first["messages"] if m["kind"] == "system"]
    assert [first["people"][m["who"]]["nickname"] for m in joins] == ["햇살", "도토리"]
    mid = str(uuid.uuid4())
    for _ in range(2):  # 두 번 눌러도 하나
        assert call(a, "POST", M, {"id": mid, "text": "안녕하세요"}).status_code == 200
    got = _room(b, since=first["since"])
    assert _texts(got) == ["안녕하세요"]
    me = _room(a)
    assert me["people"][me["messages"][-1]["who"]]["me"] is True
    # 다른 사람 폰에 사람 번호가 가지 않는다
    assert a.me not in str(got) and b.me not in str(got)
    # 남의 번호로 다시 보내면 거절
    _code(call(b, "POST", M, {"id": mid, "text": "바꿔치기"}), 422, "COM0004")


@pytest.mark.scenario("UT-CM4-02")
def test_seven_days_shown(idn):  # noqa: ANN001, F811
    (a,) = _in(idn, "햇살")
    six, eight = _said(a, "여섯째 날"), _said(a, "여덟째 날")
    _set(six["id"], sent_at=_ago(days=6))
    _set(eight["id"], sent_at=_ago(days=8))
    assert _texts(_room(a)) == ["여섯째 날"]
    # 저장했거나 찾은 말의 앞뒤는 그보다 앞이라도 보인다
    r = call(a, "GET", f"{M}/{eight['id']}/around").json()
    assert "여덟째 날" in _texts(r)


@pytest.mark.scenario("UT-CM4-04")
def test_care_and_urgent_lines(idn):  # noqa: ANN001, F811
    from dana.community import filter
    from dana.models import CmWord

    a, b = _in(idn, "햇살", "도토리")
    _run(
        lambda s: s.add_all(
            [
                CmWord(kind="care", word="약을 끊", word_key=filter.key("약을 끊")),
                CmWord(kind="urgent", word="[급한 낱말]", word_key=filter.key("[급한 낱말]")),
            ]
        )
    )
    assert _said(a, "약을 끊었더니 편했어요")["care"] is True
    assert _said(a, "저 [급한 낱말]이에요")["help"] is True
    seen = [m for m in _room(b)["messages"] if m["kind"] == "text"]
    assert [(m["care"], m["help"]) for m in seen] == [(True, False), (False, False)]  # 도움받을 곳은 본인만


@pytest.mark.scenario("UT-CM4-05")
def test_waiting_for_a_seat(idn):  # noqa: ANN001, F811
    gid = _groups(active_max=1, total_max=1)["patient"]
    a, b = _in(idn, "햇살", "도토리", gid=gid)
    d = _room(b, gid)
    assert (d["place"], d["messages"]) == (1, [])
    _code(_say(b, "안녕", gid), 403, "CMU0022")
    assert _said(a, "저만 있어요", gid)


@pytest.mark.scenario("UT-CM9-01", "UT-CM9r-01", "UT-CM4b-01")
def test_react_reply_save(idn):  # noqa: ANN001, F811
    a, b, c = _in(idn, "햇살", "도토리", "봄날")
    m = _said(a, "저는 서류를 날짜별로 나눠 넣었어요")
    at = f"{M}/{m['id']}"
    for code in ("feel", "thanks"):  # 한 가지만: 나중 것
        call(b, "PUT", f"{at}/reaction", {"code": code})
    got = call(c, "PUT", f"{at}/reaction", {"code": "feel"}).json()["messages"][0]
    assert (got["reactions"], got["mine"]) == ({"thanks": 1, "feel": 1}, "feel")
    r = call(a, "GET", f"{at}/reactions").json()
    assert [(p["nickname"], p["code"]) for p in r["people"]] == [("도토리", "thanks"), ("봄날", "feel")]
    assert call(b, "PUT", f"{at}/reaction", {"code": None}).json()["messages"][0]["reactions"] == {"feel": 1}
    reply = _said(b, "좋은 방법이네요", reply_to=m["id"])
    assert reply["reply"] == {"id": m["id"], "nickname": "햇살", "text": m["text"], "gone": False}
    assert call(b, "PUT", f"{at}/save", {"on": True}).status_code == 204
    saved = f"{CM}/groups/{ALL}/saved"
    assert _texts(call(b, "GET", saved).json()) == [m["text"]]
    assert _texts(call(a, "GET", saved).json()) == []  # 나만 본다
    call(b, "PUT", f"{at}/save", {"on": False})
    assert _texts(call(b, "GET", saved).json()) == []


@pytest.mark.scenario("UT-CM9-02")
def test_hide_person_only_for_me(idn):  # noqa: ANN001, F811
    a, b, c = _in(idn, "햇살", "도토리", "봄날")
    m = _said(b, "가려질 말")
    call(b, "PUT", f"{M}/{_said(a, '공감 받을 말')['id']}/reaction", {"code": "pat"})
    ref = m["who"]
    url = f"{CM}/groups/{ALL}/people/{ref}"
    assert call(a, "PUT", f"{url}/hide", {"on": True}).status_code == 204
    d = _room(a)
    assert _texts(d) == ["공감 받을 말"]
    mine = next(x for x in d["messages"] if x["kind"] == "text")
    assert mine["reactions"] == {"pat": 1}
    r = call(a, "GET", f"{M}/{mine['id']}/reactions").json()
    assert (r["counts"], r["people"]) == ({"pat": 1}, [])
    assert _texts(call(a, "POST", f"{CM}/groups/{ALL}/search", {"word": "가려질"}).json()) == []
    assert "가려질 말" in _texts(_room(c))
    folk = call(a, "GET", f"{CM}/groups/{ALL}/people").json()
    assert [p["nickname"] for p in folk["now"] + folk["others"] if p["hidden"]] == ["도토리"]
    call(a, "PUT", f"{url}/hide", {"on": False})
    assert "가려질 말" in _texts(_room(a))


@pytest.mark.scenario("UT-CM9me-01")
def test_edit_within_ten_minutes(idn):  # noqa: ANN001, F811
    a, b = _in(idn, "햇살", "도토리")
    m = _said(a, "오타가 있서요")
    _set(m["id"], sent_at=_ago(minutes=9))
    got = call(a, "PATCH", f"{M}/{m['id']}", {"text": "오타가 있어요"}).json()["messages"][0]
    assert (got["text"], got["edited"]) == ("오타가 있어요", True)
    _code(call(a, "PATCH", f"{M}/{m['id']}", {"text": "010-1234-5678"}), 422, "CMU0012")
    _code(call(b, "PATCH", f"{M}/{m['id']}", {"text": "남의 말"}), 404, "CMU0018")
    _set(m["id"], sent_at=_ago(minutes=11))
    _code(call(a, "PATCH", f"{M}/{m['id']}", {"text": "늦음"}), 409, "CMU0015")


@pytest.mark.scenario("UT-CM9me-02")
def test_delete_leaves_a_place(idn):  # noqa: ANN001, F811
    from dana.models import CmMessage

    a, b = _in(idn, "햇살", "도토리")
    m = _said(a, "지울 말")
    call(b, "PUT", f"{M}/{m['id']}/save", {"on": True})
    r = _said(b, "답글", reply_to=m["id"])
    before = _room(b)["since"]
    assert call(a, "DELETE", f"{M}/{m['id']}").json()["messages"][0]["gone"] is True
    d = {x["id"]: x for x in _room(b, since=before)["messages"]}
    assert (d[m["id"]]["gone"], d[m["id"]]["text"], d[r["id"]]["reply"]["gone"]) == (True, "", True)
    assert _texts(call(b, "GET", f"{CM}/groups/{ALL}/saved").json()) == []
    assert _run(lambda s: s.get(CmMessage, m["id"]).body) is None


@pytest.mark.scenario("UT-CM5t-01", "UT-CM5e-01")
def test_stickers_and_starters(idn):  # noqa: ANN001, F811
    from dana.models import CmSticker, CmStickerPack

    (a,) = _in(idn, "햇살")
    t = call(a, "GET", f"{CM}/stickers").json()
    assert [p["name"] for p in t["packs"]] == ["마음 전하기", "하루 이야기", "재미"]
    assert (len(t["packs"][0]["stickers"]), len(t["starters"])) == (16, 8)
    assert call(a, "GET", f"{CM}/stickers?version={t['version']}").json() == {"version": t["version"], "same": True}

    def more(s) -> None:  # noqa: ANN001
        p = CmStickerPack(name="새 묶음", ord=9, published=True)
        s.add(p)
        s.flush()
        s.add(CmSticker(pack_id=p.id, name="새 그림", image=b"\x89PNG", mime="image/png"))

    _run(more)
    new = call(a, "GET", f"{CM}/stickers?version={t['version']}").json()["packs"][-1]["stickers"][0]
    assert new["image"].startswith("data:image/png;base64,")
    m = _said(a, sticker_id=new["id"])
    assert (m["kind"], m["sticker_id"], m["text"]) == ("sticker", new["id"], "")
    _code(_say(a, "글도", sticker_id=new["id"]), 422, "COM0004")


@pytest.mark.scenario("UT-CM4s-01")
def test_search_ninety_days(idn, caplog):  # noqa: ANN001, F811
    from dana.community import talk

    (a,) = _in(idn, "햇살")
    for days in (5, 60, 91):
        m = _said(a, f"입원 준비 {days}")
        _set(m["id"], sent_at=_ago(days=days), expires_at=_ago(days=days - 90))
    _run(talk.purge)
    gone = _said(a, "입원 준비 지움")
    call(a, "DELETE", f"{M}/{gone['id']}")
    url = f"{CM}/groups/{ALL}/search"
    with caplog.at_level("DEBUG"):
        assert _texts(call(a, "POST", url, {"word": "입원준비", "all": True}).json()) == ["입원 준비 60", "입원 준비 5"]
        assert _texts(call(a, "POST", url, {"word": "입원 준비"}).json()) == ["입원 준비 5"]
    assert "입원" not in caplog.text


@pytest.mark.scenario("UT-CM4x-01", "UT-CM4x-02", "IT-COM-15")
def test_blocked_and_encrypted(idn, caplog):  # noqa: ANN001, F811
    from dana.models import CmMessage

    (a,) = _in(idn, "햇살")
    with caplog.at_level("DEBUG"):
        for text in ("공일공 말고 010 1234 5678", "https://abc.com 오세요", "a@b.com 으로", "123-456-789012 입금"):
            _code(_say(a, text), 422, "CMU0012")
        for text in ("혈압 120/80, 약 2.5mg 하루 3번", "12월 27일 검사 수치 1234"):
            assert _say(a, text).status_code == 200
    assert "1234 5678" not in caplog.text and "혈압" not in caplog.text
    raw = _run(lambda s: [bytes(m.body or b"") for m in s.scalars(sa.select(CmMessage))])
    assert all("혈압".encode() not in b for b in raw)
    assert _run(lambda s: s.scalar(sa.select(sa.func.count()).where(CmMessage.kind == "text"))) == 2


@pytest.mark.scenario("UT-CM4x-03")
def test_repeat_and_burst(idn):  # noqa: ANN001, F811
    (a,) = _in(idn, "햇살")
    assert [_say(a, "같은 말").status_code for _ in range(4)] == [200] * 4  # 1단계는 끔
    _put(idn, "cm_stage", "2")
    _code(_say(a, "같은 말!"), 429, "CMU0013")
    codes = [_say(a, f"다른 말 {n}").status_code for n in range(12)]
    assert codes == [200] * 11 + [429]  # 1분에 15개


@pytest.mark.scenario("UT-CM4x-04")
def test_new_member_daily_limit(idn):  # noqa: ANN001, F811
    _put(idn, "cm_burst_max", "60")
    (a,) = _in(idn, "햇살")
    _put(idn, "cm_new_days", "3")
    assert [_say(a, f"말 {n}").status_code for n in range(21)] == [200] * 20 + [429]


@pytest.mark.scenario("UT-CM4r-01")
def test_ask_to_write_a_post(idn):  # noqa: ANN001, F811
    a, b, c = _in(idn, "햇살", "도토리", "봄날")
    m = _said(a, "저는 서류를 나눠 넣었어요")
    assert call(b, "POST", f"{M}/{m['id']}/ask").status_code == 204
    _code(call(b, "POST", f"{M}/{m['id']}/ask"), 409, "CMU0016")
    assert _room(a)["asks"] == [{"message_id": m["id"], "nickname": "도토리", "text": m["text"]}]
    assert _room(b)["asks"] == _room(c)["asks"] == []
    assert call(a, "POST", f"{M}/{m['id']}/ask/decline").status_code == 204
    assert _room(a)["asks"] == []
    _code(call(a, "POST", f"{M}/{m['id']}/ask"), 422, "COM0004")  # 내 말에는 부탁할 수 없다


@pytest.mark.scenario("UT-CM3-03")
def test_rename_tells_the_room(idn):  # noqa: ANN001, F811
    a, b = _in(idn, "햇살", "도토리")
    assert _profile(a, "봄볕").status_code == 200
    last = _room(b)["messages"][-1]
    assert (last["kind"], last["text"]) == ("system", "rename")
    _code(_profile(a, "가을볕"), 409, "CMU0011")


@pytest.mark.scenario("UT-CM4c-01")
def test_person_card_shows_only_chosen(idn):  # noqa: ANN001, F811
    a, b = _in(idn, "햇살", "도토리", since="1년쯤")
    ref = next(p for p in _room(a)["people"].values() if p["nickname"] == "도토리")["id"]
    p = call(a, "GET", f"{CM}/groups/{ALL}/people/{ref}").json()
    assert (p["shown"], p["hidden"], p["age"]) == ({"since": "1년쯤"}, False, None)
    assert b.me not in str(p)


@pytest.mark.scenario("UT-CM4d-01")
def test_notify_is_per_group(idn):  # noqa: ANN001, F811
    gid = _groups()["patient"]
    (a,) = _in(idn, "햇살")
    assert _enter(a, gid).status_code == 200
    assert call(a, "PUT", f"{CM}/groups/{ALL}/notify", {"on": False}).status_code == 204
    assert (_room(a)["notify"], _room(a, gid)["notify"]) == (False, True)


def test_unread_counts(idn):  # noqa: ANN001, F811
    a, b = _in(idn, "햇살", "도토리")
    _room(a)
    _said(b, "하나")
    _said(b, "둘")

    def unread(p) -> int:  # noqa: ANN001
        return call(p, "GET", f"{CM}/groups").json()["groups"][0]["mine"]["unread"]

    assert (unread(a), unread(b)) == (2, 0)
    _room(a)
    assert unread(a) == 0

    def last(p) -> str | None:  # noqa: ANN001
        return call(p, "GET", f"{CM}/groups").json()["groups"][0]["mine"]["last_at"]

    # 대화 목록 오른쪽 시각: 내 말이든 남의 말이든 마지막 말의 때
    at = last(a)
    assert at and at == last(b)
    _said(a, "셋")
    assert last(b) > at


@pytest.mark.scenario("UT-CMG2-01")
def test_everyone_room_is_never_split(idn):  # noqa: ANN001, F811
    from tests.test_community import _crowd

    _put(idn, "cm_stage", "2")
    _in(idn, "도토리")
    _crowd(ALL, 101)
    (a,) = _in(idn, "햇살")
    assert _room(a)["place"] is None and _said(a, "안녕하세요")


@pytest.mark.scenario("UT-CMG2a-01")
def test_question_of_the_day(idn, monkeypatch):  # noqa: ANN001, F811
    from dana.community import daily_card
    from dana.models import CmQuestion

    a, b = _in(idn, "햇살", "도토리")
    assert _room(a)["question"] is None
    _run(lambda s: s.execute(sa.delete(CmQuestion)))  # 처음 목록(0077)은 빼고 본다
    _run(lambda s: s.add_all([CmQuestion(body="질문 하나"), CmQuestion(body="또래 질문", age_band="teen")]))
    monkeypatch.setattr(daily_card, "ASK_HOUR", 0)
    assert [_run(daily_card.ask_today) for _ in range(2)] == [2, 0]
    q = _room(a)["question"]
    assert (q["text"], q["answers"], q["mine"]) == ("질문 하나", 0, False)
    _said(a, "저는 알람이요", question_id=q["id"])
    _said(a, "하나 더", question_id=q["id"])
    _said(b, "저는 표로요", question_id=q["id"])
    assert (_room(a)["question"]["answers"], _room(a)["question"]["mine"]) == (2, True)
    _run(lambda s: s.execute(sa.update(CmQuestion).values(asked_date=daily_card.today() - timedelta(days=1))))
    assert _run(daily_card.ask_today) == 0 and _room(a)["question"] is None
    _code(_say(a, "어제 질문에", question_id=q["id"]), 404, "CMU0018")


@pytest.mark.scenario("UT-CMG3s-01", "UT-CMG3-01", "UT-CMG3-02")
def test_lights(idn):  # noqa: ANN001, F811
    from dana.community import daily_card
    from dana.models import CmLight

    folk = _in(idn, *(f"사람{n}" for n in range(5)))
    url = f"{CM}/groups/{ALL}/light"
    assert _room(folk[0])["light"] == {"mine": False, "count": None}
    got = [call(p, "PUT", url, {"on": True}).json() for p in folk]
    assert [g["count"] for g in got] == [None] * 4 + [5]
    assert _run(lambda s: {x.created_by for x in s.scalars(sa.select(CmLight))}) == {None}
    assert call(folk[0], "PUT", url, {"on": False}).json() == {"mine": False, "count": None}
    _run(lambda s: s.execute(sa.update(CmLight).values(local_date=daily_card.today() - timedelta(days=1))))
    assert _room(folk[1])["light"] == {"mine": False, "count": None}  # 자정이 지나면 지우기 전에도 안 보인다
    assert _run(daily_card.purge) == 4


@pytest.mark.scenario("UT-CMG5-01")
def test_ask_people_who_went_through(idn):  # noqa: ANN001, F811
    from dana.models import CmLivedAsk

    a, b, c = _in(idn, "햇살", "도토리", "봄날")
    _code(_say(a, "무엇을 챙길까요?", lived="admit"), 422, "COM0004")  # 1단계에는 없다
    _put(idn, "cm_stage", "2")
    for p, n in ((b, "도토리"), (c, "봄날")):
        assert _profile(p, n, lived=["admit"]).json()["profile"]["lived"] == ["admit"]
    old = _said(a, "예전 물음")
    _run(lambda s: s.add(CmLivedAsk(message_id=old["id"], person_id=c.me, sent_at=_ago(days=3))))
    m = _said(a, "무엇을 챙길까요?", lived="admit")
    assert (m["kind"], m["lived"]) == ("lived", "admit")
    sent = _run(lambda s: set(s.scalars(sa.select(CmLivedAsk.person_id).where(CmLivedAsk.message_id == m["id"]))))
    assert sent == {b.me}
    _code(_say(a, "또 물어요", lived="back"), 429, "CMU0013")


@pytest.mark.scenario("UT-CMT2-01")
def test_teen_room_shows_age_and_reads_after_twenty(idn):  # noqa: ANN001, F811
    for key in ("cm_open", "cm_all_open", "cm_peer"):
        _put(idn, key, "1")
    p, me = _adult(idn, "t")
    _age(me, 17)
    assert _profile(p, "햇살").status_code == 200 and _enter(p, TEEN).status_code == 200
    d = _room(p, TEEN)
    assert [x["age"] for x in d["people"].values()] == [17]
    _age(me, 20)
    assert _room(p, TEEN)["read_only"] is True
    assert TEEN in {g["id"] for g in call(p, "GET", f"{CM}/groups").json()["groups"]}
    _code(_say(p, "안녕", TEEN), 403, "CMU0003")


@pytest.mark.scenario("IT-COM-23")
def test_new_consent_text_stops_writing_only(idn, monkeypatch):  # noqa: ANN001, F811
    from dana.community import entry

    (a,) = _in(idn, "햇살")
    monkeypatch.setattr(entry, "CONSENT_VERSION", "cm-9.9")
    assert _room(a)["agreed"] is False
    _code(_say(a, "안녕"), 422, "CMU0021")
    r = call(a, "POST", f"{CM}/groups/{ALL}/join", {"consent_version": "cm-9.9"})
    assert r.status_code == 200 and _say(a, "안녕").status_code == 200


def test_outsider_and_muted(idn):  # noqa: ANN001, F811
    from dana.models import CmMember

    a, b = _in(idn, "햇살", "도토리")
    m = _said(a, "안녕")
    call(b, "POST", f"{CM}/groups/{ALL}/leave")
    for r in (call(b, "GET", f"{CM}/groups/{ALL}/room"), _say(b, "밖에서"), call(b, "GET", f"{M}/{m['id']}/around")):
        _code(r, 403, "CMU0006")
    _run(lambda s: s.execute(sa.update(CmMember).where(CmMember.person_id == a.me).values(status="muted")))
    assert _room(a)["status"] == "muted"
    _code(_say(a, "멈춤"), 403, "CMU0007")


def test_erase_hides_words_and_lights(idn):  # noqa: ANN001, F811
    from dana.community import erasing
    from dana.models import CmLight, CmMessage

    a, b = _in(idn, "햇살", "도토리")
    m = _said(a, "지워질 말")
    call(a, "PUT", f"{M}/{m['id']}/reaction", {"code": "feel"})
    call(a, "PUT", f"{CM}/groups/{ALL}/light", {"on": True})
    _old_words(a)
    _run(lambda s: erasing.hide(s, a.me, datetime.now(UTC)))
    assert _texts(_room(b)) == [""]
    assert _run(lambda s: s.scalar(sa.select(sa.func.count()).select_from(CmLight))) == 0
    _run(lambda s: erasing.purge(s, a.me))
    assert _run(lambda s: list(s.scalars(sa.select(CmMessage).where(CmMessage.person_id == a.me)))) == []


def test_first_questions_come_with_migration(idn):  # noqa: ANN001, F811
    from dana.community.first_questions import QUESTIONS, load
    from dana.models import CmQuestion

    with _db() as s:
        assert s.scalar(sa.select(sa.func.count()).select_from(CmQuestion)) == sum(map(len, QUESTIONS.values()))
        assert load(s) == 0
