"""모임 운영(COM-5): 운영 한 장 · 열기 요청 · 살펴보기 · 안내 · 고른 글 · 이모티콘 · 찾는 말(시나리오 커뮤니티)."""

import base64
from datetime import UTC, datetime, timedelta

import pytest
import sqlalchemy as sa

from tests.test_admin_a0 import admin  # noqa: F401
from tests.test_community import CM, _adm, _adult, _code, _groups, _ok, _profile, _run
from tests.test_community_entry import ALL, _list
from tests.test_community_posts import _posted
from tests.test_community_talk import _ago, _in, _room, _said, _say, _set, _texts
from tests.test_identity_idn1 import call, idn  # noqa: F401
from tests.test_settings_s0 import _put

G = f"{CM}/groups/{ALL}"


def _room_id(c, gid: str = ALL) -> str:  # noqa: ANN001
    return next(r["id"] for r in _ok(_adm(c, "GET", "/watch"))["rooms"] if r["group_id"] == gid)


def _want(gid: str, n: int) -> None:
    """알림 받기를 켠 사람 n명"""
    from dana.models import CmRequest
    from dana.schema import TABLES

    def make(s) -> None:  # noqa: ANN001
        import uuid

        p = TABLES["person"]
        base = s.execute(sa.select(p).limit(1)).one()._mapping
        for i in range(n):
            pid = str(uuid.uuid4())
            row = {**base, "id": pid, "seq": -(5000 + i + uuid.UUID(pid).int % 10**9)}
            if "person_id" in row:
                row["person_id"] = pid
            s.execute(p.insert().values(**row))
            s.add(CmRequest(person_id=pid, group_id=gid, role="patient"))

    _run(make)


@pytest.mark.scenario("UT-CMAH-02")
def test_sheet_numbers(idn, admin):  # noqa: ANN001, F811
    from dana.models import CmGroup, CmNameAsk

    c, _ = admin
    two = _groups()
    a, b = _in(idn, "가온", "나래")
    _run(lambda s: s.execute(sa.update(CmGroup).where(CmGroup.id.in_(two.values())).values(status="ready")))
    _want(two["patient"], 10)
    _want(two["family"], 9)
    _run(
        lambda s: s.add_all(
            [CmNameAsk(name="[병 8]", name_key="병8", hits=5), CmNameAsk(name="[병 9]", name_key="병9", hits=4)]
        )
    )
    mid = _said(a, "처음 뵙겠습니다")["id"]
    _set(mid, sent_at=_ago(days=1, hours=1))
    d = _ok(_adm(c, "GET", "/today"))
    assert [(w["count"], w["ripe"]) for w in d["wants"]] == [(10, True), (9, False)]
    assert [(n["count"], n["ripe"]) for n in d["names"]] == [(5, True), (4, False)]
    assert d["joined"] == 2 and d["joined_max"] == 10000
    assert [h["nickname"] for h in d["hellos"]] == ["가온"]
    assert "처음 뵙겠습니다" not in str(d)  # 말의 내용은 없다
    assert set(d["yesterday"][0]) >= {"messages", "people", "blocked", "urgent"}
    call(b, "PUT", f"{G}/messages/{mid}/reaction", {"code": "feel"})
    assert _ok(_adm(c, "GET", "/today"))["hellos"] == []


@pytest.mark.scenario("UT-CMA2-01", "UT-CM4m-01")
def test_reading_a_room_is_logged(idn, admin):  # noqa: ANN001, F811
    from dana.models import AdminAccessLog

    c, _ = admin
    a, b = _in(idn, "가온", "나래")
    mid = _said(a, "안녕하세요")["id"]
    rid = _room_id(c)
    d = _ok(_adm(c, "GET", f"/rooms/{rid}/messages"))
    assert ("가온", "안녕하세요") in {(m["nickname"], m["text"]) for m in d["messages"]}
    logs = _run(
        lambda s: list(s.scalars(sa.select(AdminAccessLog.target).where(AdminAccessLog.action == "cm_room_read")))
    )
    assert len(logs) == 1 and logs[0].startswith(rid[:28])
    _ok(_adm(c, "POST", f"/rooms/{rid}/say", {"text": "운영팀이에요"}))
    seen = _room(b)
    assert seen["messages"][-1] | {} and _texts(seen)[-1] == "운영팀이에요" and seen["messages"][-1]["who"] is None
    people = call(b, "GET", f"{G}/people").json()
    assert seen["members"] == 2 and len(people["now"]) + len(people["others"]) == 2  # 운영팀은 세지 않는다
    # 살펴보다가 검토로 넘기기 · 대화방 잠깐 멈춤
    cid = _ok(_adm(c, "POST", f"/rooms/{rid}/case", {"message_id": mid, "reason": "살펴볼 말"}))["case_id"]
    assert _ok(_adm(c, "GET", f"/cases/{cid}"))["said"][0]["text"] == "안녕하세요"
    _ok(_adm(c, "POST", f"/rooms/{rid}/pause", {"on": True, "reason": "다툼"}))
    _code(_say(a, "멈췄나요"), 409, "CMU0019")
    _ok(_adm(c, "POST", f"/rooms/{rid}/pause", {"on": False, "reason": "풀림"}))
    assert _say(a, "다시").status_code == 200


@pytest.mark.scenario("UT-CMA5-01", "UT-CM1w-01")
def test_one_request_opens_two_groups(idn, admin):  # noqa: ANN001, F811
    from dana.models import CmCondition

    c, _ = admin
    big = _groups()
    _put(idn, "cm_open", "1")
    p, _me = _adult(idn, "a")
    _profile(p, "하늘이")
    cid = _run(lambda s: s.scalar(sa.select(CmCondition.id).order_by(CmCondition.name)))
    assert call(p, "POST", f"{CM}/requests", {"condition_id": cid, "nickname": "하늘이"}).status_code in (200, 201, 204)
    asked = _ok(_adm(c, "GET", "/groups"))["requests"]
    assert [(r["patients"], r["families"]) for r in asked] == [(1, 0)]
    out = _ok(_adm(c, "POST", f"/requests/{cid}/open", {"reason": "요청"}))
    assert out["requests"] == []
    name = asked[0]["name"]
    made = [g for g in out["groups"] if g["name"].startswith(name)]
    assert sorted(g["kind"] for g in made) == ["family", "patient"] and all(g["status"] == "open" for g in made)
    assert {g["id"]: g["status"] for g in out["groups"]}[big["patient"]] == "open"
    assert call(p, "GET", f"{CM}/requests").json()["requests"][0]["status"] == "opened"
    assert {g["id"] for g in made if g["kind"] == "patient"} <= {g["id"] for g in _list(p)["groups"]}


def test_closed_group_is_read_only(idn, admin):  # noqa: ANN001, F811
    c, _ = admin
    a = _in(idn, "가온")[0]
    _said(a, "남는 말")
    _ok(_adm(c, "PUT", f"/groups/{ALL}", {"open": False, "reason": "쉬어요"}))
    room = _room(a)
    assert (room["read_only"], room["closed"]) == (True, True) and _texts(room) == ["남는 말"]
    _code(_say(a, "더"), 404, "CMU0001")
    q, _me = _adult(idn, "b")
    _profile(q, "나래")
    _code(call(q, "POST", f"{G}/join", {"consent_version": "cm-1.1"}), 404, "CMU0001")
    assert ALL not in {g["id"] for g in _list(q)["groups"]} and ALL in {g["id"] for g in _list(a)["groups"]}
    _ok(_adm(c, "PUT", f"/groups/{ALL}", {"open": True, "reason": "다시"}))
    assert _say(a, "다시").status_code == 200


def test_more_rooms_and_limits(idn, admin):  # noqa: ANN001, F811
    c, _ = admin
    a, b = _in(idn, "가온", "나래")
    g = next(x for x in _ok(_adm(c, "POST", f"/groups/{ALL}/rooms", {"reason": "늘림"}))["groups"] if x["id"] == ALL)
    assert [r["no"] for r in g["rooms"]] == [1, 2] and g["rooms"][0]["people"] == 2
    rid = g["rooms"][0]["id"]
    out = _ok(_adm(c, "PUT", f"/rooms/{rid}", {"total_max": 2, "reason": "한도"}))
    assert next(x for x in out["groups"] if x["id"] == ALL)["rooms"][0]["total_max"] == 2
    d = _in(idn, "다솜")[0]
    assert _texts(_room(d)) == []


@pytest.mark.scenario("UT-CMA4-01")
def test_guide_needs_a_source(idn, admin):  # noqa: ANN001, F811
    c, _ = admin
    a = _in(idn, "가온")[0]
    base = {"title": "지원 제도 한눈에 보기", "body": "글", "link": "https://example.org"}
    out = _ok(_adm(c, "POST", "/notices", {**base, "place": "guide"}))
    _code(_adm(c, "POST", f"/notices/{out['id']}/up", {"up": True}), 422, "ADM0093")
    old = (datetime.now(UTC) - timedelta(days=200)).date().isoformat()
    _ok(_adm(c, "PUT", f"/notices/{out['id']}", {**base, "place": "guide", "source": "[기관 1]", "checked": old}))
    up = _ok(_adm(c, "POST", f"/notices/{out['id']}/up", {"up": True}))
    assert [(n["state"], n["recheck"]) for n in up["items"]] == [("up", True)]
    note = _ok(_adm(c, "POST", "/notices", {**base, "place": "room", "title": "1월 1일 새벽 점검"}))
    assert _room(a)["notice"] is None  # 올리기 전에는 안 보인다
    _ok(_adm(c, "POST", f"/notices/{note['id']}/up", {"up": True}))
    assert _room(a)["notice"]["title"] == "1월 1일 새벽 점검"
    _ok(_adm(c, "POST", f"/notices/{note['id']}/up", {"up": False}))
    assert _room(a)["notice"] is None


@pytest.mark.scenario("UT-CMA4-02")
def test_questions_in_order(idn, admin, monkeypatch):  # noqa: ANN001, F811
    from dana.community import daily_card
    from dana.models import CmQuestion

    c, _ = admin
    _run(lambda s: s.execute(sa.delete(CmQuestion)))
    for t in ("하나", "둘", "셋"):
        d = _ok(_adm(c, "POST", "/questions", {"text": t}))
    by = {q["text"]: q["id"] for q in d["questions"]}
    d = _ok(_adm(c, "POST", f"/questions/{by['셋']}/move", {"up": True}))
    assert [q["text"] for q in d["questions"]] == ["하나", "셋", "둘"]
    _ok(_adm(c, "PUT", f"/questions/{by['셋']}", {"text": "셋", "published": False}))
    monkeypatch.setattr(daily_card, "ASK_HOUR", 0)
    first = datetime.now(UTC).date()
    got = []
    for n in range(3):
        monkeypatch.setattr(daily_card, "today", lambda n=n: first + timedelta(days=n))
        _run(daily_card.ask_today)
        got.append(
            _run(
                lambda s, n=n: s.scalar(
                    sa.select(CmQuestion.body).where(CmQuestion.asked_date == first + timedelta(days=n))
                )
            )
        )
    assert got == ["하나", "둘", None]


@pytest.mark.scenario("UT-CMA6-01")
def test_three_picked(idn, admin):  # noqa: ANN001, F811
    c, _ = admin
    a, b = _in(idn, "가온", "나래")
    ids = [_posted(a, f"글 {i}") for i in range(4)]
    d = _ok(_adm(c, "GET", "/posts"))
    assert len(d["posts"]) == 4 and d["posts"][0]["nickname"] == "가온"
    bid = d["posts"][0]["board_id"]
    _code(_adm(c, "PUT", f"/boards/{bid}/picked", {"posts": ids}), 422, "ADM0093")
    _ok(_adm(c, "PUT", f"/boards/{bid}/picked", {"posts": [ids[2], ids[0], ids[1]]}))
    seen = call(b, "GET", f"{G}/posts").json()["posts"]
    assert [p["id"] for p in seen[:3]] == [ids[2], ids[0], ids[1]] and [p["picked"] for p in seen] == [True] * 3 + [
        False
    ]
    _ok(_adm(c, "POST", f"/posts/{ids[2]}/fold", {"on": True, "reason": "개인정보"}))
    assert ids[2] not in [p["id"] for p in call(b, "GET", f"{G}/posts").json()["posts"]]


def test_digest_links_posts(idn, admin):  # noqa: ANN001, F811
    c, _ = admin
    a, b = _in(idn, "가온", "나래")
    pid = _posted(a, "서류 정리")
    body = {"place": "digest", "topic": "visit", "title": "서류, 이렇게 챙겨요", "body": "모은 글"}
    n = _ok(_adm(c, "POST", "/notices", body))
    _code(_adm(c, "POST", f"/notices/{n['id']}/up", {"up": True}), 422, "ADM0093")
    items = [{"title": "날짜별로 나눠요", "body": "요약", "posts": [pid]}]
    _ok(_adm(c, "PUT", f"/notices/{n['id']}", {**body, "items": items}))
    _ok(_adm(c, "POST", f"/notices/{n['id']}/up", {"up": True}))
    d = call(b, "GET", f"{G}/posts").json()["digest"]
    assert (d["title"], d["posts"]) == ("서류, 이렇게 챙겨요", 1)


@pytest.mark.scenario("UT-CMA7-01")
def test_tie_a_name(idn, admin):  # noqa: ANN001, F811
    from dana.models import CmCondition, CmNameAsk

    c, _ = admin
    _groups()
    _put(idn, "cm_open", "1")
    p, _me = _adult(idn, "a")
    _profile(p, "하늘이")
    call(p, "POST", f"{CM}/requests", {"typed_name": "[다른 이름]", "nickname": "하늘이"})
    _run(lambda s: s.add(CmNameAsk(name="[다른 이름]", name_key="다른이름", hits=2)))
    d = _ok(_adm(c, "GET", "/names"))
    assert [(n["name"], n["count"], n["asked"]) for n in d["names"]] == [("[다른 이름]", 2, 1)]
    cid = _run(lambda s: s.scalar(sa.select(CmCondition.id).order_by(CmCondition.name)))
    assert _ok(_adm(c, "POST", "/names/tie", {"key": "다른이름", "condition_id": cid}))["names"] == []
    lists = _ok(_adm(c, "GET", "/conditions"))
    one = next(x for x in lists["conditions"] if x["id"] == cid)
    assert "[다른 이름]" in one["aliases"] and one["waiting"] == 1


def test_stickers(idn, admin):  # noqa: ANN001, F811
    c, _ = admin
    a = _in(idn, "가온")[0]
    d = _ok(_adm(c, "POST", "/packs", {"name": "새 묶음", "published": True}))
    pack = next(p["id"] for p in d["packs"] if p["name"] == "새 묶음")

    def add(raw: bytes, mime: str = "image/svg+xml"):  # noqa: ANN202
        return _adm(
            c,
            "POST",
            f"/packs/{pack}/stickers",
            {"name": "고마워요", "mime": mime, "image": base64.b64encode(raw).decode()},
        )

    _ok(add(b'<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>'))
    for raw, mime in (
        (b"<svg><script>1</script></svg>", "image/svg+xml"),
        (b'<svg onload="1"></svg>', "image/svg+xml"),
        (b"<svg></svg>" + b" " * 61 * 1024, "image/svg+xml"),
        (b"GIF89a", "image/png"),
    ):
        _code(add(raw, mime), 422, "ADM0093")
    seen = call(a, "GET", f"{CM}/stickers").json()["packs"]
    assert next(p for p in seen if p["id"] == pack)["stickers"][0]["name"] == "고마워요"
    _ok(_adm(c, "PUT", f"/packs/{pack}", {"name": "새 묶음", "published": False}))
    assert pack not in {p["id"] for p in call(a, "GET", f"{CM}/stickers").json()["packs"]}
    first = d["packs"][0]["id"]
    moved = _ok(_adm(c, "POST", f"/stickers/{pack}/move", {"kind": "pack", "up": True})) if first != pack else d
    assert len(moved["packs"]) == len(d["packs"])
