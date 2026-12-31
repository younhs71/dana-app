"""경험 나눔(COM-4): 글 · 꼬리표 · 평가 · 댓글 · 운영팀 글 · 운영팀에 묻기(시나리오 커뮤니티 v4.1).

페르소나: 환자 혼자 · 환자+보호자 · 14~19살 환자.
"""

import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
import sqlalchemy as sa

from tests.test_admin_a0 import HOST, admin, token  # noqa: F401
from tests.test_community import CM, _adult, _born, _code, _enter, _groups, _profile, _run
from tests.test_community_entry import ALL, TEEN, _age
from tests.test_community_talk import _in, _old_words, _room, _said
from tests.test_identity_idn1 import call, idn, link  # noqa: F401
from tests.test_pair_rule import _invite
from tests.test_people_sync import Phone, join
from tests.test_settings_s0 import _put

CELLS = {"situation": "첫 입원을 준비했어요", "tried": "서류를 날짜별로 나눴어요", "outcome": "찾기 쉬웠어요"}


def _post(p, title: str = "서류 정리", gid: str = ALL, **more):  # noqa: ANN001, ANN003, ANN202
    body = {"id": str(uuid.uuid4()), "title": title, **CELLS, "topic": "visit", **more}
    return call(p, "POST", f"{CM}/groups/{gid}/posts", body)


def _posted(p, title: str = "서류 정리", gid: str = ALL, **more) -> str:  # noqa: ANN001, ANN003
    r = _post(p, title, gid, **more)
    assert r.status_code == 200, r.text
    return r.json()["id"]


def _list(p, gid: str = ALL, tail: str = "", **q) -> dict:  # noqa: ANN001, ANN003
    r = p.c.get(f"{CM}/groups/{gid}/posts{tail}", headers=p.h, params=q)
    assert r.status_code == 200, r.text
    return r.json()


def _titles(d: dict) -> list[str]:
    return [x["title"] for x in d["posts"]]


def _notice(**v) -> str:  # noqa: ANN003
    from dana.models import CmNotice

    def make(s) -> str:  # noqa: ANN001
        base = {"scope": "all", "place": "room", "title": "공지", "body": "글", "published_at": datetime.now(UTC)}
        n = CmNotice(**{**base, **v})
        s.add(n)
        s.flush()
        return n.id

    return _run(make)


def _tickets(c) -> dict:  # noqa: ANN001
    h = {"host": HOST, "Cf-Access-Jwt-Assertion": token()}
    return c.get("/admin/api/support/tickets", headers=h).json()["items"][0]


def _find(p, word: str, gid: str = ALL) -> list[str]:  # noqa: ANN001
    return _titles(call(p, "POST", f"{CM}/groups/{gid}/posts/search", {"word": word}).json())


@pytest.mark.scenario("UT-CM6-01", "UT-CM12w-01")
def test_all_groups_share_one_place(idn):  # noqa: ANN001, F811
    gid = _groups()["patient"]
    a, b = _in(idn, "햇살", "도토리")
    assert _enter(a, gid).status_code == 200
    one = _posted(a, "입원 서류", gid)
    # b는 모두의 방에만 있다: 내 묶음에는 없고 주제를 고르면 보인다
    assert _titles(_list(b)) == []
    d = _list(b, topic="visit")
    assert _titles(d) == ["입원 서류"]
    card = d["posts"][0]
    assert (card["board"], card["role"], card["topic"]) == ("[큰 묶음 1]", "patient", "visit")
    assert card["excerpt"] == CELLS["tried"]
    assert _titles(_list(a, gid)) == _titles(_list(a)) == ["입원 서류"]
    full = call(b, "GET", f"{CM}/groups/{ALL}/posts/{one}").json()
    assert [full[c] for c in ("situation", "tried", "outcome", "again")] == [*CELLS.values(), ""]
    # 같은 번호로 두 번 눌러도 글은 하나
    body = {"id": one, "title": "다른 제목", **CELLS, "topic": "life"}
    assert call(a, "POST", f"{CM}/groups/{gid}/posts", body).json()["title"] == "입원 서류"
    # 빠진 칸 · 긴 제목 · 모르는 주제는 거절
    assert _post(a, tried=" ").status_code == 400 or _post(a, tried=" ").status_code == 422
    assert _post(a, "가" * 41).status_code >= 400
    assert _post(a, topic="etc").status_code == 422
    assert _find(b, "날짜별로") == ["입원 서류"]


@pytest.mark.scenario("UT-CM6-02")
def test_patients_only(idn):  # noqa: ANN001, F811
    _groups()
    (kid,) = _in(idn, "햇살")
    mom = Phone(idn)
    me = join(mom, {"code": _invite(kid, kid.me)["code"], "name": "엄마"})["me"]
    link(mom, "mom")
    _born(me, 1980)
    assert _profile(mom, "봄날").status_code == 200
    assert _enter(mom, ALL).status_code == 200
    pid = _posted(kid, "환자끼리", audience="patient")
    assert _titles(_list(kid)) == ["환자끼리"]
    assert _titles(_list(mom)) == _titles(_list(mom, topic="visit")) == _find(mom, "환자끼리") == []
    _code(call(mom, "GET", f"{CM}/groups/{ALL}/posts/{pid}"), 404, "CMU0018")
    _code(
        call(mom, "POST", f"{CM}/groups/{ALL}/posts/{pid}/comments", {"id": str(uuid.uuid4()), "text": "안녕"}),
        404,
        "CMU0018",
    )
    assert _post(mom, audience="patient").status_code >= 400  # 가족은 고를 수 없다


@pytest.mark.scenario("UT-CM6-03")
def test_tags_only_when_shown(idn):  # noqa: ANN001, F811
    (a,) = _in(idn, "햇살", condition="[병 1]", stage="치료 중")
    (b,) = _in(idn, "도토리")
    _posted(a, "켠 사람")
    _posted(b, "끈 사람")
    got = {x["title"]: (x["condition"], x["stage"]) for x in _list(a)["posts"]}
    assert got == {"켠 사람": ("[병 1]", "치료 중"), "끈 사람": ("", "")}


@pytest.mark.scenario("UT-CM12w-02")
def test_new_member_waits_to_write(idn):  # noqa: ANN001, F811
    from dana.models import CmMember

    a, b = _in(idn, "햇살", "도토리")
    pid = _posted(a)
    _put(idn, "cm_new_days", "3")

    def joined(days: float) -> None:
        at = datetime.now(UTC) - timedelta(days=days)
        _run(lambda s: s.execute(sa.update(CmMember).where(CmMember.person_id == b.me).values(joined_at=at)))

    joined(2)
    assert _code(_post(b), 403, "CMU0014")["days"] == 3
    assert _list(b)["write_days"] == 3
    said = {"id": str(uuid.uuid4()), "text": "댓글은 돼요"}
    assert call(b, "POST", f"{CM}/groups/{ALL}/posts/{pid}/comments", said).status_code == 200
    joined(3.01)
    assert _list(b)["write_days"] == 0
    assert _post(b).status_code == 200


@pytest.mark.scenario("UT-CM12-01")
def test_only_my_words_become_a_post(idn):  # noqa: ANN001, F811
    a, b = _in(idn, "햇살", "도토리")
    m = _said(a, "서류를 나눴어요")
    call(b, "POST", f"{CM}/groups/{ALL}/messages/{m['id']}/ask")
    assert len(_room(a)["asks"]) == 1
    _code(_post(b, from_message=m["id"]), 404, "CMU0018")
    assert _post(a, from_message=m["id"]).status_code == 200
    assert _room(a)["asks"] == []


@pytest.mark.scenario("UT-CM7-01")
def test_marks_and_comments(idn):  # noqa: ANN001, F811
    a, b = _in(idn, "햇살", "도토리")
    first, second = _posted(a, "먼저"), _posted(a, "나중")
    at = f"{CM}/groups/{ALL}/posts/{first}"
    for _ in range(2):
        d = call(b, "PUT", f"{at}/marks/helped", {"on": True}).json()
    assert (d["counts"], d["marks"]) == ({"helped": 1, "tried": 0}, ["helped"])
    assert call(b, "PUT", f"{at}/marks/tried", {"on": True}).json()["marks"] == ["helped", "tried"]
    assert call(a, "PUT", f"{at}/marks/helped", {"on": True}).status_code >= 400  # 내 글에는 안 함
    # 주제로 보면 평가를 많이 받은 글이 위, 내 묶음은 새 글이 위
    assert _titles(_list(b, topic="visit")) == ["먼저", "나중"]
    assert _titles(_list(b)) == ["나중", "먼저"]
    assert call(b, "PUT", f"{at}/marks/helped", {"on": False}).json()["counts"]["helped"] == 0

    c1, c2 = str(uuid.uuid4()), str(uuid.uuid4())
    assert call(b, "POST", f"{at}/comments", {"id": c1, "text": "좋네요"}).status_code == 200
    d = call(a, "POST", f"{at}/comments", {"id": c2, "text": "고마워요", "parent": c1}).json()
    assert [(c["text"], c["parent"], c["writer"]) for c in d["thread"]] == [
        ("좋네요", None, False),
        ("고마워요", c1, True),
    ]
    # 답글의 답글은 없다
    deep = {"id": str(uuid.uuid4()), "text": "또", "parent": c2}
    assert call(b, "POST", f"{at}/comments", deep).status_code >= 400
    assert call(a, "PUT", f"{at}/comments/{c1}/like", {"on": True}).json()["thread"][0]["hearts"] == 1
    # 답글이 달린 댓글을 지우면 자리만 남고, 답글까지 지우면 둘 다 사라진다
    _code(call(a, "DELETE", f"{at}/comments/{c1}"), 404, "CMU0018")
    d = call(b, "DELETE", f"{at}/comments/{c1}").json()
    assert [(c["gone"], c["text"]) for c in d["thread"]] == [(True, ""), (False, "고마워요")]
    assert call(a, "DELETE", f"{at}/comments/{c2}").json()["thread"] == []
    # 저장
    assert call(b, "PUT", f"{at}/save", {"on": True}).status_code == 204
    assert _titles(_list(b, tail="/saved")) == ["먼저"]
    # 고치기 · 지우기는 내 글만
    new = {"title": "고친 제목", **CELLS, "topic": "life"}
    _code(call(b, "PUT", at, new), 404, "CMU0018")
    assert call(a, "PUT", at, new).json()["title"] == "고친 제목"
    _code(call(b, "DELETE", at), 404, "CMU0018")
    assert call(a, "DELETE", at).status_code == 204
    assert _titles(_list(b, tail="/saved")) == []
    _code(call(b, "GET", at), 404, "CMU0018")
    assert _titles(_list(b)) == ["나중"] and second


def test_hide_writer_and_blocked_text(idn, caplog):  # noqa: ANN001, F811
    from dana.models import CmPost

    a, b = _in(idn, "햇살", "도토리")
    pid = _posted(a, "숨길 글")
    raw = _run(lambda s: s.get(CmPost, pid).tried)
    assert CELLS["tried"].encode() not in raw
    at = f"{CM}/groups/{ALL}/posts/{pid}/hide"
    assert call(b, "PUT", at, {"on": True}).status_code == 204
    assert _titles(_list(b)) == _find(b, "숨길") == []
    assert call(b, "PUT", at, {"on": False}).status_code == 204
    assert _titles(_list(b)) == ["숨길 글"]
    _code(_post(b, outcome="010-1234-5678로 연락 주세요"), 422, "CMU0012")
    assert "010-1234" not in caplog.text
    # 스스로를 해치려는 말은 막지 않고 쓴 사람에게만 도움받을 곳을 보인다
    _run(lambda s: _word(s, "urgent", "사라지고 싶"))
    assert _post(b, outcome="사라지고 싶었어요").json()["help"] is True


def _word(s, kind: str, word: str) -> None:  # noqa: ANN001
    from dana.community import filter
    from dana.models import CmWord

    if s.scalar(sa.select(CmWord.id).where(CmWord.word_key == filter.key(word))) is None:
        s.add(CmWord(kind=kind, word=word, word_key=filter.key(word)))


@pytest.mark.scenario("UT-CMT2-01")
def test_teen_posts_stay_with_teens(idn):  # noqa: ANN001, F811
    (grown,) = _in(idn, "햇살")
    _posted(grown, "어른 글")
    _put(idn, "cm_peer", "1")
    kid, me = _adult(idn, "kid")
    _age(me, 15)
    assert _profile(kid, "단풍").status_code == 200
    assert _enter(kid, TEEN).status_code == 200
    _notice(place="share", title="모두에게")
    pid = _posted(kid, "또래 글", TEEN)
    d = _list(kid, TEEN, topic="visit")
    assert _titles(d) == ["또래 글"]
    assert (d["band"], d["posts"][0]["age"], d["notice"]["title"]) == ("teen", 15, "모두에게")
    assert _titles(_list(grown, topic="visit")) == ["어른 글"]
    _code(call(grown, "GET", f"{CM}/groups/{ALL}/posts/{pid}"), 404, "CMU0018")


@pytest.mark.scenario("UT-CME3-01")
def test_digest_follows_posts(idn):  # noqa: ANN001, F811
    from dana.models import CmDigestItem, CmDigestPost

    a, b = _in(idn, "햇살", "도토리")
    ids = [_posted(a, f"글 {n}", topic="med") for n in range(3)]
    nid = _notice(place="digest", topic="med", title="약 먹는 시간")
    _notice(place="guide", topic="med", title="공식 글", source="[기관 1]", link_url="https://example.org")

    def tie(s) -> list[str]:  # noqa: ANN001
        items = [CmDigestItem(notice_id=nid, ord=n, title=f"요약 {n}", body="글") for n in range(2)]
        s.add_all(items)
        s.flush()
        for item, pid in ((0, 0), (0, 1), (1, 1), (1, 2)):
            s.add(CmDigestPost(item_id=items[item].id, post_id=ids[pid]))
        return [i.id for i in items]

    one, two = _run(tie)
    assert _list(b)["digest"] | {"at": ""} == {"id": nid, "title": "약 먹는 시간", "posts": 3, "at": ""}
    assert _list(b, topic="side")["digest"] is None
    d = call(b, "GET", f"{CM}/groups/{ALL}/notices/{nid}").json()
    assert (d["posts"], [i["posts"] for i in d["items"]], d["guide"]["source"]) == (3, [2, 2], "[기관 1]")
    assert sorted(_titles(_list(b, item=one))) == ["글 0", "글 1"]
    assert call(a, "DELETE", f"{CM}/groups/{ALL}/posts/{ids[1]}").status_code == 204
    d = call(b, "GET", f"{CM}/groups/{ALL}/notices/{nid}").json()
    assert (d["posts"], [i["posts"] for i in d["items"]]) == (2, [1, 1])
    assert _titles(_list(b, item=two)) == ["글 2"]


@pytest.mark.scenario("UT-CME3-02")
def test_notice_goes_to_its_place_and_people(idn):  # noqa: ANN001, F811
    ids = _groups()
    (a,) = _in(idn, "햇살")
    assert _enter(a, ids["patient"]).status_code == 200
    now = datetime.now(UTC)
    _notice(title="옛 공지", published_at=now - timedelta(days=2))
    _notice(title="이 모임만", scope="group", scope_id=ids["patient"], published_at=now - timedelta(days=1))
    far = _notice(title="가족 모임만", scope="group", scope_id=ids["family"])
    _notice(title="아직", published_at=None)
    _notice(title="내린 것", withdrawn_at=now)
    _notice(place="share", title="글 쓰기 전에")
    _notice(place="rule", title="모두의 약속")
    _notice(place="rule", title="이 모임 약속", scope="group", scope_id=ids["patient"])
    assert _room(a)["notice"]["title"] == "옛 공지"
    here = _room(a, ids["patient"])
    assert (here["notice"]["title"], here["rule"]["title"]) == ("이 모임만", "이 모임 약속")
    assert _room(a)["rule"]["title"] == "모두의 약속"
    assert _list(a)["notice"]["title"] == "글 쓰기 전에"
    _code(call(a, "GET", f"{CM}/groups/{ids['patient']}/notices/{far}"), 404, "CMU0018")


@pytest.mark.scenario("UT-CM8q-01")
def test_ask_the_team(idn, admin):  # noqa: ANN001, F811
    gid = _groups()["patient"]
    (a,) = _in(idn, "햇살")
    body = {"id": str(uuid.uuid4()), "kind": "question", "category": "cm_wrong", "body": "틀렸어요", "cm_group_id": ALL}
    r = call(a, "POST", "/v1/support/tickets", body)
    assert r.status_code == 201, r.text
    assert call(a, "GET", "/v1/support/tickets").json()["items"][0]["category"] == "cm_wrong"
    line = _tickets(admin[0])
    assert line["group"] == "다나 모두의 방 · 햇살"
    # 들어가 본 적 없는 모임 · 모임이 아닌 물음의 분류는 거절
    _code(call(a, "POST", "/v1/support/tickets", {**body, "id": str(uuid.uuid4()), "cm_group_id": gid}), 403, "CMU0006")
    plain = {**body, "id": str(uuid.uuid4()), "cm_group_id": None}
    assert call(a, "POST", "/v1/support/tickets", plain).status_code >= 400


@pytest.mark.scenario("UT-CM8q-02")
def test_ordinary_question_unchanged(idn, admin):  # noqa: ANN001, F811
    a, _ = _adult(idn, "a")
    body = {"id": str(uuid.uuid4()), "kind": "question", "category": "use", "body": "궁금해요"}
    assert call(a, "POST", "/v1/support/tickets", body).status_code == 201
    line = _tickets(admin[0])
    assert (line["category"], line["group"]) == ("use", None)


def test_removed_person_only_reads(idn):  # noqa: ANN001, F811
    from dana.models import CmMember

    a, b = _in(idn, "햇살", "도토리")
    pid = _posted(a)
    until = date.today() + timedelta(days=30)

    def put(status: str) -> None:
        q = sa.update(CmMember).where(CmMember.person_id == b.me).values(status=status, return_date=until)
        _run(lambda s: s.execute(q))

    put("removed")
    d = _list(b)
    assert (_titles(d), d["can_write"]) == (["서류 정리"], False)
    _code(_post(b), 403, "CMU0008")
    _code(call(b, "PUT", f"{CM}/groups/{ALL}/posts/{pid}/marks/helped", {"on": True}), 403, "CMU0008")
    put("banned")
    _code(b.c.get(f"{CM}/groups/{ALL}/posts", headers=b.h), 403, "CMU0008")
    put("muted")
    assert _titles(_list(b)) == ["서류 정리"]
    _code(_post(b), 403, "CMU0007")


def test_leave_with_posts_and_erase(idn):  # noqa: ANN001, F811
    from dana.community import erasing, posts
    from dana.models import CmComment, CmPost

    gid = _groups()["patient"]
    a, b, c = _in(idn, "햇살", "도토리", "봄날")
    assert _enter(a, gid).status_code == 200
    _posted(a, "모두의 방 글")
    _posted(a, "병 모임 글", gid)
    mine = _posted(b, "남의 글")
    for p, text in ((a, "내 댓글"), (b, "답")):
        body = {"id": str(uuid.uuid4()), "text": text}
        assert call(p, "POST", f"{CM}/groups/{ALL}/posts/{mine}/comments", body).status_code == 200
    assert call(a, "GET", f"{CM}/groups/{gid}/room").json()["my_posts"] == 1
    assert call(a, "POST", f"{CM}/groups/{gid}/leave", {"posts": True}).status_code == 204
    assert _titles(_list(c, topic="visit")) == ["남의 글", "모두의 방 글"]
    _old_words(a)
    _run(lambda s: erasing.hide(s, a.me, datetime.now(UTC)))
    assert _titles(_list(c, topic="visit")) == ["남의 글"]
    thread = call(c, "GET", f"{CM}/groups/{ALL}/posts/{mine}").json()["thread"]
    assert [x["text"] for x in thread] == ["답"]
    # 지운 지 30일이 지나면 줄도 지운다
    old = datetime.now(UTC) - timedelta(days=31)
    _run(lambda s: s.execute(sa.update(CmPost).where(CmPost.person_id == a.me).values(deleted_at=old)))
    assert _run(posts.purge) == 2
    _run(lambda s: erasing.purge(s, a.me))
    count = sa.select(sa.func.count()).select_from(CmComment).where(CmComment.person_id == a.me)
    assert _run(lambda s: s.scalar(count)) == 0
