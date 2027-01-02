"""환자 방 가족 메모(FR-SHR-025, 명세 v4.160, 0088).

예시 사람: 하늘이(환자 · 본인 폰), 엄마(보호자 폰). 글은 지어낸 것.
"""

from datetime import UTC, datetime, timedelta

import pytest
import sqlalchemy as sa

from tests.test_pair_rule import _patient
from tests.test_people_sync import Phone, consent_all, iso, nid, rows_of, up
from tests.test_profile_photo import _pair
from tests.test_record_lines import _dad
from tests.test_reset import _child_phone

MEMO = {
    "topic": "visit",
    "title": "다음 검사 전에 지킬 것",
    "body": "전날 저녁 8시부터 먹지 않기.\n아침 약은 검사 뒤에",
}


def call(phone: Phone, method: str, path: str, body: dict | None = None, status: int = 200):  # noqa: ANN201
    r = phone.c.request(method, path, json=body, headers=phone.h)
    assert r.status_code == status, r.text
    return r.json() if r.content else None


def memo(phone: Phone, pid: str, **over: str) -> dict:
    return call(phone, "POST", f"/v1/people/{pid}/memos", {"id": nid(), **MEMO, **over})


@pytest.fixture()
def pair(client):  # noqa: ANN001, ANN201
    pat, me, mom, mom_id = _pair(client)
    return pat, me, mom, mom_id, f"/v1/people/{me}/memos"


@pytest.mark.scenario("IT-FM-01")
def test_memo_goes_both_ways_and_counts_new(pair):  # noqa: ANN001
    """엄마가 남기면 하늘이 폰에 새 메모 1 · 대화 줄 재료. 탭을 열면 0. 쓴 사람에게는 새 메모가 아니다"""
    pat, me, mom, mom_id, at = pair
    m = memo(mom, me)
    assert m["mine"] and m["writer"] == mom_id and m["body"] == MEMO["body"] and m["comments"] == 0
    assert call(mom, "GET", f"{at}/news")["unread"] == 0
    got = call(pat, "GET", f"{at}/news")
    assert got["unread"] == 1
    assert [(x["id"], x["title"], x["writer"]) for x in got["lines"]] == [(m["id"], MEMO["title"], mom_id)]
    call(pat, "PUT", f"{at}/read", status=204)
    call(pat, "PUT", f"{at}/read", status=204)
    assert call(pat, "GET", f"{at}/news")["unread"] == 0
    memo(pat, me, topic="food", title="잘 먹은 것")
    assert call(mom, "GET", f"{at}/news")["unread"] == 1
    every = call(pat, "GET", at)
    assert [x["title"] for x in every["memos"]] == ["잘 먹은 것", MEMO["title"]] and not every["more"]
    assert every["memos"][1]["excerpt"].startswith("전날 저녁 8시부터 먹지 않기. 아침")
    assert [x["title"] for x in call(pat, "GET", f"{at}?topic=food")["memos"]] == ["잘 먹은 것"]


@pytest.mark.scenario("IT-FM-02")
def test_same_id_twice_is_one_memo(pair):  # noqa: ANN001
    pat, me, mom, _, at = pair
    body = {"id": nid(), **MEMO}
    a, b = call(mom, "POST", at, body), call(mom, "POST", at, {**body, "title": "다른 제목"})
    assert a["id"] == b["id"] and b["title"] == MEMO["title"]
    assert len(call(pat, "GET", at)["memos"]) == 1
    call(pat, "POST", at, body, 404)  # 남의 번호로는 쓸 수 없다


@pytest.mark.scenario("IT-FM-03")
def test_only_writer_edits_and_removes(pair):  # noqa: ANN001
    pat, me, mom, _, at = pair
    m = memo(mom, me)
    c = call(pat, "POST", f"{at}/{m['id']}/comments", {"id": nid(), "text": "알람 맞춰 둘게"})
    assert c["comments"] == 1
    new = {"topic": "etc", "title": "고친 제목", "body": "고친 내용"}
    call(pat, "PUT", f"{at}/{m['id']}", new, 403)
    call(pat, "DELETE", f"{at}/{m['id']}", status=403)
    done = call(mom, "PUT", f"{at}/{m['id']}", new)
    assert (done["topic"], done["title"], done["edited"]) == ("etc", "고친 제목", True)
    assert call(pat, "GET", f"{at}/news")["lines"][0]["title"] == "고친 제목"
    call(mom, "DELETE", f"{at}/{m['id']}", status=204)
    call(pat, "GET", f"{at}/{m['id']}", status=404)
    assert call(pat, "GET", f"{at}/news") == {"unread": 0, "lines": []}
    from dana.access import bypass
    from dana.db import session_factory
    from dana.models import FamilyMemo, FamilyMemoComment

    with session_factory()() as s, bypass(s):  # 지운 글은 남기지 않는다
        row = s.get(FamilyMemo, m["id"])
        assert row.title is None and row.body is None
        assert s.scalar(sa.select(FamilyMemoComment).where(FamilyMemoComment.memo_id == m["id"])).body is None


@pytest.mark.scenario("IT-FM-04")
def test_comments_replies_hearts(pair):  # noqa: ANN001
    pat, me, mom, mom_id, at = pair
    mid = memo(mom, me)["id"]
    talk = f"{at}/{mid}/comments"
    a, b = nid(), nid()
    call(pat, "POST", talk, {"id": a, "text": "물은 마셔도 돼?"})
    got = call(mom, "POST", talk, {"id": b, "text": "전화로 물어볼게", "parent": a})
    assert [(c["id"], c["parent"], c["writer"]) for c in got["thread"]] == [(a, None, me), (b, a, mom_id)]
    call(pat, "POST", talk, {"id": nid(), "text": "답글의 답글", "parent": b}, 422)
    call(mom, "PUT", f"{talk}/{a}/like", {"on": True})
    liked = call(mom, "PUT", f"{talk}/{a}/like", {"on": True})["thread"][0]
    assert (liked["hearts"], liked["liked"]) == (1, True)
    assert call(pat, "GET", f"{at}/{mid}")["thread"][0]["liked"] is False
    assert call(mom, "PUT", f"{talk}/{a}/like", {"on": False})["thread"][0]["hearts"] == 0
    call(mom, "DELETE", f"{talk}/{a}", status=403)
    gone = call(pat, "DELETE", f"{talk}/{a}")
    assert gone["comments"] == 1
    assert (gone["thread"][0]["gone"], gone["thread"][0]["text"], gone["thread"][0]["writer"]) == (True, "", None)
    assert call(mom, "DELETE", f"{talk}/{b}")["thread"] == []  # 답글까지 지우면 자리도 사라진다


@pytest.mark.scenario("IT-FM-05")
def test_bad_values(pair):  # noqa: ANN001
    _, me, mom, _, at = pair
    for bad in ({"title": "  "}, {"title": "가" * 41}, {"body": ""}, {"body": "가" * 1001}, {"topic": "work"}):
        call(mom, "POST", at, {"id": nid(), **MEMO, **bad}, 422)
    mid = memo(mom, me, title="가" * 40, body="가" * 1000)["id"]
    call(mom, "POST", f"{at}/{mid}/comments", {"id": nid(), "text": "가" * 501}, 422)


@pytest.mark.scenario("IT-FM-06")
def test_stranger_and_unlinked_guardian_see_nothing(client, pair):  # noqa: ANN001
    """연결이 끊기면 바로 못 보고, 그 사람이 쓴 메모는 환자 방에 남는다. 모르는 사람은 처음부터 못 본다"""
    pat, me, mom, mom_id, at = pair
    mid = memo(mom, me)["id"]
    other, _ = _patient(client)
    for path in (at, f"{at}/news", f"{at}/{mid}"):
        call(other, "GET", path, status=403)
    call(other, "POST", at, {"id": nid(), **MEMO}, 403)
    call(pat, "DELETE", f"/v1/people/{me}/guardians/{mom_id}", status=204)
    call(mom, "GET", at, status=403)
    call(mom, "DELETE", f"{at}/{mid}", status=403)
    assert call(pat, "GET", f"{at}/{mid}")["body"] == MEMO["body"]


@pytest.mark.scenario("IT-FM-07")
def test_child_phone_gets_nothing_view_only_guardian_writes(family):  # noqa: ANN001
    """아이 폰은 못 부르고 동기화로도 제목이 내려가지 않는다. '대신 적기'가 꺼진 보호자도 메모는 쓴다"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    dad, dad_id = _dad(family, perm="view")
    at = f"/v1/people/{kid}/memos"
    assert memo(dad, kid)["writer"] == dad_id
    assert call(mom, "GET", f"{at}/news")["unread"] == 1
    child = _child_phone(family)
    call(child, "GET", at, status=403)
    call(child, "GET", f"{at}/news", status=403)
    assert not [m for m in rows_of(child.pull_all(), "chat_message") if MEMO["title"] in str(m["body"])]


@pytest.mark.scenario("IT-FM-08")
def test_withdrawn_consent_stops_writing_not_deleting(pair):  # noqa: ANN001
    pat, me, mom, _, at = pair
    mine = memo(pat, me)["id"]
    row = {"id": nid(), "person_id": me, "given_by": me, "kind": "overseas", "granted": False}
    later = iso(datetime.now(UTC) + timedelta(seconds=1))
    res = pat.push(up("consent", {**row, "method": "screen_check", "text_version": "v1", "at": later}))
    assert res[0]["status"] == "ok"
    out = call(pat, "POST", at, {"id": nid(), **MEMO}, 403)
    assert out["code"] == "FAM0020"
    call(pat, "POST", f"{at}/{mine}/comments", {"id": nid(), "text": "댓글"}, 403)
    call(pat, "DELETE", f"{at}/{mine}", status=204)


@pytest.mark.scenario("IT-FM-09")
def test_purge_patient_removes_all_purge_writer_keeps(pair):  # noqa: ANN001
    """쓴 가족을 지워도 환자는 읽는다(환자 열쇠). 환자를 지우면 네 표에서 모두 사라진다"""
    from dana import crypto, family_memo
    from dana.access import bypass
    from dana.db import session_factory
    from dana.models import FamilyMemo, FamilyMemoComment, FamilyMemoLike, FamilyMemoRead

    pat, me, mom, mom_id, at = pair
    mid, cid = memo(mom, me)["id"], nid()
    call(pat, "POST", f"{at}/{mid}/comments", {"id": cid, "text": "알았어"})
    call(mom, "POST", f"{at}/{mid}/comments", {"id": nid(), "text": "응", "parent": cid})
    call(mom, "PUT", f"{at}/{mid}/comments/{cid}/like", {"on": True})
    call(mom, "PUT", f"{at}/read", status=204)
    with session_factory()() as s, bypass(s):
        family_memo.purge(s, mom_id)
        crypto.forget(s, mom_id)
        s.commit()
    left = call(pat, "GET", f"{at}/{mid}")
    assert left["body"] == MEMO["body"] and len(left["thread"]) == 2 and left["thread"][0]["hearts"] == 0
    with session_factory()() as s, bypass(s):
        family_memo.purge(s, me)
        s.commit()
        for t in (FamilyMemo, FamilyMemoComment, FamilyMemoLike, FamilyMemoRead):
            assert s.scalar(sa.select(sa.func.count()).select_from(t)) == 0, t.__tablename__


def test_more_than_a_page(pair):  # noqa: ANN001
    _, me, mom, _, at = pair
    for i in range(21):
        memo(mom, me, title=f"메모 {i}")
    first = call(mom, "GET", at)
    assert len(first["memos"]) == 20 and first["more"]
    rest = call(mom, "GET", f"{at}?skip=20")
    assert [m["title"] for m in rest["memos"]] == ["메모 0"] and not rest["more"]
