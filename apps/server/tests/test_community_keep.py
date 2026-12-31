"""탈퇴해도 모임 글 남기기 · 나갈 때 최근 말 지우기(FR-COM-026 · 015, 시나리오 커뮤니티 v4.1).

페르소나: 환자 혼자 여럿 · 14~19살 환자 · 옛 동의만 한 환자.
"""

import uuid
from datetime import UTC, datetime

import pytest
import sqlalchemy as sa

from tests.test_community import CM, _code, _groups, _profile, _run
from tests.test_community_entry import ALL
from tests.test_community_guard import G, _ref, _report, _vote
from tests.test_community_posts import _posted
from tests.test_community_talk import M, _ago, _in, _room, _said, _set, _texts
from tests.test_identity_idn1 import call, idn  # noqa: F401
from tests.test_settings_s0 import _put


def _hide(p) -> None:  # noqa: ANN001
    from dana.community import erasing

    _run(lambda s: erasing.hide(s, p.me, datetime.now(UTC)))


def _purge(p) -> None:  # noqa: ANN001
    """30일 뒤: 모임 자료를 정리하고 그 사람 열쇠를 버린다(erase.purge와 같은 차례)"""
    from dana import crypto
    from dana.community import erasing

    def go(s) -> None:  # noqa: ANN001
        erasing.purge(s, p.me)
        crypto.forget(s, p.me)

    _run(go)


def _count(model: str, **by) -> int:  # noqa: ANN003
    from dana import models

    m = getattr(models, model)
    return _run(lambda s: s.scalar(sa.select(sa.func.count()).select_from(m).filter_by(**by)))


@pytest.mark.scenario("IT-COM-14")
def test_words_and_posts_stay_under_the_name(idn):  # noqa: ANN001, F811
    from dana import crypto

    a, b, c = _in(idn, "햇살", "도토리", "봄날", intro="반가워요", shown={"condition": "[병 이름 1]"})
    said = _said(a, "남을 말")
    pid = _posted(a, "남을 글")
    other = _posted(b, "남의 글")
    call(a, "POST", f"{G}/posts/{other}/comments", {"id": str(uuid.uuid4()), "text": "남을 댓글"})
    ref = _ref(b, "햇살")
    call(c, "PUT", f"{G}/people/{ref}/hide", {"on": True})
    since = _room(b)["since"]
    _hide(a)

    def seen() -> None:
        d = _room(b)
        assert _texts(d) == ["남을 말"]
        who = d["people"][d["messages"][-1]["who"]]
        assert (who["id"], who["nickname"], who["role"], who["left"]) == (ref, "햇살", "patient", True)
        assert who["intro"] == "" and who["avatar"] is not None
        one = call(b, "GET", f"{G}/people/{ref}").json()
        assert one["shown"] == {} and one["left"] is True
        p = call(b, "GET", f"{G}/posts/{pid}").json()
        assert (p["title"], p["who"]["nickname"], p["condition"]) == ("남을 글", "햇살", "")
        assert [x["text"] for x in call(b, "GET", f"{G}/posts/{other}").json()["thread"]] == ["남을 댓글"]
        people = call(b, "GET", f"{G}/people").json()
        assert "햇살" not in [x["nickname"] for x in [*people["now"], *people["others"]]]
        # 이름은 다른 사람이 못 쓰고, 없는 사람을 내보내거나 부탁할 수 없다
        _code(_profile(c, "햇살"), 409, "CMU0009")
        _code(_vote(b, ref), 404, "CMU0018")
        _code(call(b, "POST", f"{M}/{said['id']}/ask"), 404, "CMU0018")

    assert _texts(_room(b, since=since)) == ["남을 말"]  # 열어 둔 폰도 '모임에 없어요'를 받는다
    seen()
    _purge(a)
    crypto.clear_cache()
    seen()
    # 계정 쪽 번호로는 아무것도 찾을 수 없다
    for model in ("CmProfile", "CmMember", "CmConsent", "CmMessage", "CmPost", "CmComment"):
        assert _count(model, person_id=a.me) == 0, model
        assert _count(model, created_by=a.me) == _count(model, updated_by=a.me) == 0, model
    assert "남을 말" not in _texts(_room(c))  # 가린 사람에게는 계속 안 보인다


@pytest.mark.scenario("IT-COM-14")
def test_kept_writer_is_not_purged_again_and_goes_with_the_last_word(idn):  # noqa: ANN001, F811
    from dana import erase
    from dana.community import daily
    from dana.models import CmMessage
    from dana.schema import TABLES

    a, b = _in(idn, "햇살", "도토리")
    _said(a, "남을 말")
    _hide(a)
    p = TABLES["person"]
    _run(lambda s: s.execute(p.update().where(p.c.id == a.me).values(deleted_at=_ago(days=40))))
    assert _run(erase.purge) == 1
    assert _run(erase.purge) == 0  # 옮긴 사람을 또 지우지 않는다
    assert _run(daily.tick)["cm_left_swept"] == 0
    assert _texts(_room(b)) == ["남을 말"]
    _run(lambda s: s.execute(sa.update(CmMessage).values(expires_at=_ago(days=1))))
    assert _run(daily.tick)["cm_left_swept"] == 1
    assert _count("CmProfile", cut=True) == 0


@pytest.mark.scenario("IT-COM-14")
def test_old_consent_and_teen_group_are_erased_as_before(idn):  # noqa: ANN001, F811
    from dana.models import CmConsent, CmGroup

    a, b, c = _in(idn, "햇살", "도토리", "봄날")
    _said(a, "옛 동의로 쓴 말")
    _run(lambda s: s.execute(sa.update(CmConsent).where(CmConsent.person_id == a.me).values(text_version="cm-1.0")))
    _hide(a)
    assert _texts(_room(c)) == [""]
    _said(b, "또래 모임에서 쓴 말")
    _run(lambda s: s.execute(sa.update(CmGroup).where(CmGroup.id == ALL).values(age_band="teen")))
    _hide(b)
    _run(lambda s: s.execute(sa.update(CmGroup).where(CmGroup.id == ALL).values(age_band="adult")))
    assert _texts(_room(c)) == ["", ""]
    _purge(a)
    _purge(b)
    assert _texts(_room(c)) == [] and _count("CmProfile", cut=True) == 0


@pytest.mark.scenario("IT-COM-14")
def test_open_case_and_no_push_after_leaving(idn):  # noqa: ANN001, F811
    a, b, c = _in(idn, "햇살", "도토리", "봄날")
    mid = _said(a, "신고된 말")["id"]
    pid = _posted(a, "남을 글")
    _report(b, "message", mid)
    _hide(a)
    _said(b, "답글", reply_to=mid)
    call(b, "POST", f"{G}/posts/{pid}/comments", {"id": str(uuid.uuid4()), "text": "댓글"})
    assert _count("CmPush", person_id=a.me) == 0
    _purge(a)
    assert _count("CmCase", status="open") == 1 and _count("CmCase", about_id=a.me) == 0
    assert _report(c, "message", mid).status_code == 200
    assert _count("CmCase") == 1  # 옮긴 뒤의 신고도 같은 건에 모인다


@pytest.mark.scenario("IT-COM-14")
def test_reset_screen_tells_what_stays(idn):  # noqa: ANN001, F811
    a, b = _in(idn, "햇살", "도토리")
    _said(a, "남을 말")
    look = call(a, "GET", "/v1/me/reset").json()
    assert (look["community"], look["community_stays"]) == (True, True)


@pytest.mark.scenario("IT-IOS-21")
def test_leaver_can_choose_to_drop_words_too(idn):  # noqa: ANN001, F811
    """아이폰 X7e '모임에 쓴 말과 글도 지우기'(API-IOS-06). 고르지 않은 사람의 것과 남의 것은 그대로"""
    from dana import crypto

    a, b, c = _in(idn, "햇살", "도토리", "봄날")
    _said(a, "지울 말")
    _said(b, "남을 말")
    pid, other = _posted(a, "지울 글"), _posted(b, "남의 글")
    for p, text in ((a, "지울 댓글"), (b, "남을 댓글")):
        call(p, "POST", f"{G}/posts/{other}/comments", {"id": str(uuid.uuid4()), "text": text})
    ref = _ref(c, "햇살")
    assert call(a, "GET", "/v1/me/reset").json()["community_stays"] is True
    assert call(a, "POST", "/v1/me/reset", {"confirm": True, "drop_words": True}).status_code == 200
    assert call(b, "POST", "/v1/me/reset", {"confirm": True}).status_code == 200

    def seen() -> None:
        d = _room(c)
        assert _texts(d) == ["", "남을 말"]
        assert "햇살" not in [x["nickname"] for x in d["people"].values()]
        assert call(c, "GET", f"{G}/people/{ref}").status_code == 404
        gone = call(c, "GET", f"{G}/posts/{pid}")
        assert "지울 글" not in gone.text
        thread = call(c, "GET", f"{G}/posts/{other}").json()["thread"]
        assert [x["text"] for x in thread if x["text"]] == ["남을 댓글"]

    seen()
    _purge(a)
    crypto.clear_cache()
    for model in ("CmProfile", "CmMember", "CmConsent", "CmMessage", "CmPost", "CmComment"):
        assert _count(model, person_id=a.me) == 0, model
    assert _count("CmProfile", cut=True) == 0  # 이름만 남은 줄도 만들지 않는다
    assert [t for t in _texts(_room(c)) if t] == ["남을 말"]


@pytest.mark.scenario("UT-CM2-07")
def test_old_screen_cannot_agree_to_new_words(idn):  # noqa: ANN001, F811
    a, _ = _in(idn, "햇살", "도토리")
    got = call(a, "GET", f"{CM}/groups/{ALL}/entry").json()["consent"]
    assert got["version"] != got["text"]
    _code(call(a, "POST", f"{CM}/groups/{ALL}/join", {"consent_version": got["version"]}), 422, "CMU0021")


@pytest.mark.scenario("UT-CM4o-02")
def test_leave_with_recent_words(idn):  # noqa: ANN001, F811
    gid = _groups()["patient"]
    a, b = _in(idn, "햇살", "도토리")
    for p in (a, b):
        assert call(p, "POST", f"{CM}/groups/{gid}/join", {"consent_version": "cm-1.1"}).status_code == 200
    old, new = _said(a, "여드레 전"), _said(a, "오늘")
    _set(old["id"], sent_at=_ago(days=8))
    _said(a, "다른 모임", gid)
    _said(b, "남의 말")
    d = _room(a)
    assert (d["my_words"], d["leave_days"]) == (1, 7)
    _put(idn, "cm_show_days", "30")
    call(b, "PUT", f"{M}/{new['id']}/save", {"on": True})
    assert call(a, "POST", f"{CM}/groups/{ALL}/leave", {"words": True}).status_code == 204
    assert sorted(_texts(_room(b))) == sorted(["여드레 전", "", "남의 말"])
    assert _texts(_room(b, gid)) == ["다른 모임"]
    assert _count("CmSave") == 0
    # 고르지 않으면 그대로
    assert call(b, "POST", f"{CM}/groups/{gid}/leave").status_code == 204
    assert _texts(_room(a, gid)) == ["다른 모임"]
