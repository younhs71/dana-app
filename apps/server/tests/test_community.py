"""같은 병 모임 바탕(COM-1, 요구사항 v4.31 FR-COM-001~003 · 011~016 · 021 · 026, 시나리오 커뮤니티 v4.0).

병 이름은 [병 1]처럼 지어낸 이름만 쓴다. 페르소나: 환자 혼자 · 환자 + 보호자 · 보호자만 · 아이 폰.
"""

import re
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
import sqlalchemy as sa

from tests.test_admin_a0 import HOST, admin, token  # noqa: F401
from tests.test_identity_idn1 import call, idn, link  # noqa: F401
from tests.test_pair_rule import _invite, _patient
from tests.test_people_sync import Phone, consent_all, join
from tests.test_settings_s0 import _put

ROOT = Path(__file__).resolve().parents[3]
CM = "/v1/community"
BEAR = {"kind": "animal", "animal": "bear", "mood": "smile", "ground": "peach"}


def _db():  # noqa: ANN202
    from dana.db import session_factory

    return session_factory()()


def _run(fn):  # noqa: ANN001, ANN202
    """행 보안을 지나 바로 읽고 쓰기(시험 준비 · 확인)"""
    from dana.access import bypass

    with _db() as s, bypass(s):
        out = fn(s)
        s.commit()
        return out


def _groups(**room: int) -> dict[str, str]:
    """모임 둘을 연 상태. {kind: group_id}"""
    from dana.models import CmBoard, CmBoardCondition, CmCondition, CmGroup, CmRoom

    def make(s) -> dict[str, str]:  # noqa: ANN001
        c, b = CmCondition(name="[병 1]"), CmBoard(name="[큰 묶음 1]")
        s.add_all([c, b])
        s.flush()
        s.add(CmBoardCondition(board_id=b.id, condition_id=c.id))
        out = {}
        for kind in ("patient", "family"):
            g = CmGroup(board_id=b.id, kind=kind, name=f"[큰 묶음 1] {kind}", status="open")
            s.add(g)
            s.flush()
            s.add(CmRoom(group_id=g.id, **room))
            out[kind] = g.id
        return out

    return _run(make)


def _adult(c, sub: str) -> tuple[Phone, str]:  # noqa: ANN001
    """가입한 어른 환자"""
    p, me = _patient(c)
    link(p, sub)
    return p, me


def _profile(p: Phone, name: str, **more):  # noqa: ANN003, ANN202
    return call(p, "PUT", f"{CM}/profile", {"nickname": name, "avatar": BEAR, "intro": "반가워요", **more})


def _enter(p: Phone, gid: str):  # noqa: ANN202
    return call(p, "POST", f"{CM}/groups/{gid}/join", {"consent_version": "cm-1.1"})


def _code(r, status: int, code: str) -> dict:  # noqa: ANN001
    assert (r.status_code, r.json().get("code")) == (status, code), r.text
    return r.json()


# ── 여닫기 ──────────────────────────────────────────────────────


POST = {"title": "제목", "situation": "가", "tried": "나", "outcome": "다", "topic": "life"}


@pytest.mark.scenario("IT-COM-01")
def test_closed_refuses_everything_but_condition_list(idn):  # noqa: ANN001, F811
    gid = _groups()["patient"]
    p, _ = _adult(idn, "a")
    rid = "00000000-0000-4000-8000-000000000001"
    for method, path, body in (
        ("GET", "/groups", None),
        ("GET", f"/groups/{gid}/entry", None),
        ("POST", f"/groups/{gid}/join", {"consent_version": "cm-1.1"}),
        ("POST", f"/groups/{gid}/leave", None),
        ("GET", "/profile", None),
        ("PUT", "/profile", {"nickname": "하늘이", "avatar": BEAR, "intro": "안녕"}),
        ("POST", f"/groups/{gid}/want", None),
        ("DELETE", f"/groups/{gid}/want", None),
        ("GET", "/requests", None),
        ("POST", "/requests", {"typed_name": "[병 9]", "nickname": "하늘이"}),
        ("DELETE", f"/requests/{rid}", None),
        ("GET", "/stickers", None),
        ("GET", f"/groups/{gid}/room", None),
        ("GET", f"/groups/{gid}/messages?before=9", None),
        ("POST", f"/groups/{gid}/messages", {"id": rid, "text": "안녕"}),
        ("PATCH", f"/groups/{gid}/messages/{rid}", {"text": "안녕"}),
        ("DELETE", f"/groups/{gid}/messages/{rid}", None),
        ("GET", f"/groups/{gid}/messages/{rid}/around", None),
        ("PUT", f"/groups/{gid}/messages/{rid}/reaction", {"code": "feel"}),
        ("GET", f"/groups/{gid}/messages/{rid}/reactions", None),
        ("PUT", f"/groups/{gid}/messages/{rid}/save", {"on": True}),
        ("GET", f"/groups/{gid}/saved", None),
        ("POST", f"/groups/{gid}/search", {"word": "안녕"}),
        ("POST", f"/groups/{gid}/messages/{rid}/ask", None),
        ("POST", f"/groups/{gid}/messages/{rid}/ask/decline", None),
        ("GET", f"/groups/{gid}/people", None),
        ("GET", f"/groups/{gid}/people/{rid}", None),
        ("PUT", f"/groups/{gid}/people/{rid}/hide", {"on": True}),
        ("PUT", f"/groups/{gid}/notify", {"on": True}),
        ("PUT", f"/groups/{gid}/light", {"on": True}),
        ("POST", f"/groups/{gid}/reports", {"kind": "message", "id": rid, "reason": "sell"}),
        ("POST", f"/groups/{gid}/votes", {"person": rid, "reason": "sell"}),
        ("GET", f"/groups/{gid}/case", None),
        ("POST", f"/groups/{gid}/case/story", {"text": "안녕"}),
        ("GET", f"/groups/{gid}/posts", None),
        ("POST", f"/groups/{gid}/posts/search", {"word": "안녕"}),
        ("GET", f"/groups/{gid}/posts/saved", None),
        ("POST", f"/groups/{gid}/posts", {"id": rid, **POST}),
        ("GET", f"/groups/{gid}/posts/{rid}", None),
        ("PUT", f"/groups/{gid}/posts/{rid}", POST),
        ("DELETE", f"/groups/{gid}/posts/{rid}", None),
        ("PUT", f"/groups/{gid}/posts/{rid}/marks/helped", {"on": True}),
        ("PUT", f"/groups/{gid}/posts/{rid}/save", {"on": True}),
        ("PUT", f"/groups/{gid}/posts/{rid}/hide", {"on": True}),
        ("POST", f"/groups/{gid}/posts/{rid}/comments", {"id": rid, "text": "안녕"}),
        ("DELETE", f"/groups/{gid}/posts/{rid}/comments/{rid}", None),
        ("PUT", f"/groups/{gid}/posts/{rid}/comments/{rid}/like", {"on": True}),
        ("GET", f"/groups/{gid}/notices/{rid}", None),
    ):
        _code(call(p, method, CM + path, body), 404, "CMU0001")
    assert call(p, "GET", f"{CM}/conditions").status_code == 200
    # 주소를 더하면 위 목록에도 더해야 한다
    from dana.routers.community import router
    from dana.routers.community_guard import router as guard
    from dana.routers.community_posts import router as posts
    from dana.routers.community_talk import router as talk

    # 병 목록과 이름 보내기(/names, test_community_names.py)는 닫혀 있어도 된다
    assert len([1 for r in (*router.routes, *talk.routes, *posts.routes, *guard.routes) for _ in r.methods]) == 50  # type: ignore[attr-defined]


@pytest.mark.scenario("IT-COM-02")
def test_test_household_passes_while_closed(idn):  # noqa: ANN001, F811
    from dana import history
    from dana.models import HouseholdAlias, TestHousehold

    gid = _groups()["patient"]
    p, me = _adult(idn, "a")

    def mark(s) -> None:  # noqa: ANN001
        h = HouseholdAlias(alias="H-001", person_id=history.anchor(s, me))
        s.add(h)
        s.flush()
        s.add(TestHousehold(label="T-01", household_id=h.id))

    _run(mark)
    # 모두의 방은 모두에게 켜기 전에 시험 가구에서 먼저 보인다
    kinds = [g["kind"] for g in call(p, "GET", f"{CM}/groups").json()["groups"]]
    assert kinds == ["all", "patient", "family"] or kinds == ["all", "family", "patient"]
    assert _profile(p, "하늘이").status_code == 200
    assert _enter(p, gid).status_code == 200
    said = call(p, "POST", f"{CM}/groups/{gid}/messages", {"id": str(uuid.uuid4()), "text": "안녕하세요"})
    assert said.status_code == 200
    other, _ = _adult(idn, "b")
    _code(call(other, "GET", f"{CM}/groups"), 404, "CMU0001")


@pytest.mark.scenario("UT-C7c-05")
def test_child_phone_never_sees_groups(family):  # noqa: ANN001, F811
    from tests.test_admin_a2 import _child_phone

    _groups()
    _put(family["mom"].c, "cm_open", "1")
    consent_all(family["mom"], family["kid"], child=True)
    _code(call(_child_phone(family), "GET", f"{CM}/groups"), 404, "CMU0001")


# ── 조건 · 역할 ─────────────────────────────────────────────────


@pytest.mark.scenario("IT-COM-04")
def test_guardian_is_kept_out_of_patient_group(idn):  # noqa: ANN001, F811
    gid = _groups()
    _put(idn, "cm_open", "1")
    pat, me = _patient(idn)
    mom = Phone(idn)
    join(mom, {"code": _invite(pat, me)["code"], "name": "엄마"})
    link(mom, "mom")
    got = call(mom, "GET", f"{CM}/groups").json()
    assert got["role"] == "family" and [g["kind"] for g in got["groups"]] == ["family"]
    for method, path in (("GET", "entry"), ("POST", "join")):
        r = call(mom, method, f"{CM}/groups/{gid['patient']}/{path}", {"consent_version": "cm-1.1"})
        _code(r, 403, "CMU0005")
    # 보호자로만 가입하면 태어난 해가 없다 → 그 자리에서 적게(CM2b)
    look = call(mom, "GET", f"{CM}/groups/{gid['family']}/entry").json()
    assert look["checks"] == [{"key": "account", "ok": True}, {"key": "adult", "ok": False, "need_birth_year": True}]
    assert look["ready"] is False
    _code(_enter(mom, gid["family"]), 403, "CMU0003")
    # 환자에게는 둘 다
    assert {g["kind"] for g in call(pat, "GET", f"{CM}/groups").json()["groups"]} == {"patient", "family"}


def _born(pid: str, year: int) -> None:
    from dana.schema import TABLES

    p = TABLES["person"]
    _run(lambda s: s.execute(p.update().where(p.c.id == pid).values(birth_year=year)))


@pytest.mark.scenario("UT-CM2x-02", "UT-CM2x-03")
def test_conditions_account_adult_and_days(idn):  # noqa: ANN001, F811
    gid = _groups()["patient"]
    _put(idn, "cm_open", "1")
    p, me = _patient(idn)
    _code(_enter(p, gid), 403, "CMU0002")
    link(p, "a")
    year = datetime.now(UTC).astimezone().year
    _born(me, year - 19)
    assert call(p, "GET", f"{CM}/groups").json()["groups"] == []  # 어른이 아니면 모임이 안 보임
    _code(_enter(p, gid), 404, "CMU0001")
    _born(me, year - 20)
    # 며칠 조건은 처음에 꺼져 있어 줄도 없다(희성님 12/27 14:26). 켜면 가입한 때부터 센다
    assert [c["key"] for c in call(p, "GET", f"{CM}/groups/{gid}/entry").json()["checks"]] == ["account", "adult"]
    _put(idn, "cm_join_days", "3")
    want = (date.today() + timedelta(days=3)).isoformat()
    assert call(p, "GET", f"{CM}/groups/{gid}/entry").json()["checks"][2] == {
        "key": "days",
        "ok": False,
        "days": 3,
        "date": want,
    }
    assert _code(_enter(p, gid), 403, "CMU0004")["date"] == want
    _put(idn, "cm_join_days", "0")
    assert _profile(p, "하늘이").status_code == 200
    assert _enter(p, gid).status_code == 200


def test_join_consent_twice_and_leave(idn):  # noqa: ANN001, F811
    from dana.models import CmConsent, CmMember

    gid = _groups()["patient"]
    _put(idn, "cm_open", "1")
    p, me = _adult(idn, "a")
    assert _enter(p, gid).status_code == 422  # 소개를 먼저
    _profile(p, "하늘이")
    old = call(p, "POST", f"{CM}/groups/{gid}/join", {"consent_version": "cm-0.9"})
    assert _code(old, 422, "CMU0021")["version"] == "cm-1.1"
    first = _enter(p, gid).json()
    assert first["status"] == "active" and first["room_id"] and not first["waiting"]
    assert _enter(p, gid).json() == first
    look = call(p, "GET", f"{CM}/groups/{gid}/entry").json()
    assert look["consent"] == {"version": "cm-1.0", "text": "cm-1.1", "agreed": True} and look["status"] == "active"
    assert call(p, "GET", f"{CM}/groups").json()["groups"][1]["mine"] == {
        "status": "active",
        "seated": True,
        "return_date": None,
        "unread": 0,
        "last_at": None,
        "read_only": False,
    }
    assert call(p, "POST", f"{CM}/groups/{gid}/leave").status_code == 204
    _code(call(p, "POST", f"{CM}/groups/{gid}/leave"), 403, "CMU0006")
    acts = _run(lambda s: list(s.scalars(sa.select(CmConsent.action).order_by(CmConsent.at))))
    assert acts == ["agree", "withdraw"]
    # 다시 들어오면 동의도 다시 한 줄, 회원 줄은 그대로 하나
    assert _enter(p, gid).status_code == 200
    assert _run(lambda s: s.scalar(sa.select(sa.func.count()).select_from(CmMember))) == 1
    assert _run(lambda s: s.scalar(sa.select(sa.func.count()).select_from(CmConsent))) == 3


def test_removed_and_banned(idn):  # noqa: ANN001, F811
    from dana.models import CmMember

    gid = _groups()["patient"]
    _put(idn, "cm_open", "1")
    p, me = _adult(idn, "a")
    _profile(p, "하늘이")
    _enter(p, gid)

    def put(**v) -> None:  # noqa: ANN003
        _run(lambda s: s.execute(sa.update(CmMember).values(**v)))

    day = date.today() + timedelta(days=30)
    put(status="removed", return_date=day, room_id=None)
    assert _code(_enter(p, gid), 403, "CMU0008")["date"] == day.isoformat()
    put(status="removed", return_date=date.today())
    assert _enter(p, gid).json()["status"] == "active"
    put(status="banned", return_date=None)
    assert _code(_enter(p, gid), 403, "CMU0008")["date"] is None


# ── 자리 ────────────────────────────────────────────────────────


def _crowd(gid: str, n: int, *, spoke_days: float = 1, joined_days: float = 40) -> None:
    """방에 이미 앉은 사람 n명"""
    from dana.models import CmMember, CmRoom
    from dana.schema import TABLES

    now = datetime.now(UTC)

    def make(s) -> None:  # noqa: ANN001
        room = s.scalar(sa.select(CmRoom.id).where(CmRoom.group_id == gid).order_by(CmRoom.ord))
        p = TABLES["person"]
        base = s.execute(sa.select(p).limit(1)).one()._mapping
        for i in range(n):
            import uuid

            pid = str(uuid.uuid4())
            seq = -(1000 + i + int(uuid.UUID(pid).int % 10**9))
            row = {**base, "id": pid, "seq": seq}
            if "person_id" in row:
                row["person_id"] = pid
            s.execute(p.insert().values(**row))
            s.add(
                CmMember(
                    group_id=gid,
                    person_id=pid,
                    role="patient",
                    room_id=room,
                    joined_at=now - timedelta(days=joined_days),
                    last_spoke_at=now - timedelta(days=spoke_days),
                )
            )

    _run(make)


@pytest.mark.scenario("IT-COM-05")
def test_last_seat_taken_by_two_at_once(idn):  # noqa: ANN001, F811
    gid = _groups()["patient"]
    _put(idn, "cm_open", "1")
    _put(idn, "cm_room_active_max", "30")
    two = [_adult(idn, s)[0] for s in ("a", "b")]
    for i, p in enumerate(two):
        assert _profile(p, f"하늘이{i}").status_code == 200
    _crowd(gid, 29)
    from dana.db import engine

    if engine().dialect.name == "postgresql":
        with ThreadPoolExecutor(2) as ex:
            got = [r.json() for r in ex.map(lambda p: _enter(p, gid), two)]
    else:  # SQLite는 한 번에 하나씩만 쓴다
        got = [_enter(p, gid).json() for p in two]
    assert sorted(g["waiting"] for g in got) == [False, True], got
    listed = call(two[0], "GET", f"{CM}/groups").json()["groups"]
    mine = next(g for g in listed if g["id"] == gid)
    assert (mine["members"], mine["full"], mine["waiting"]) == (31, True, 1)


def test_waiting_line_opens_a_room_and_keeps_order(idn):  # noqa: ANN001, F811
    from dana.models import CmMember, CmRoom

    gid = _groups(active_max=1)["patient"]
    _put(idn, "cm_open", "1")
    _put(idn, "cm_wait_open_max", "3")
    phones = [_adult(idn, f"s{i}") for i in range(4)]
    seats = []
    for i, (p, _) in enumerate(phones):
        _profile(p, f"하늘이{i}")
        seats.append(_enter(p, gid).json()["waiting"])
    assert seats[:3] == [False, True, True]
    # 세 번째로 기다린 사람이 오자 새 방이 열리고 줄 선 모두가 앉는다
    assert seats[3] is False
    assert _run(lambda s: s.scalar(sa.select(sa.func.count()).where(CmRoom.group_id == gid))) == 2
    assert _run(lambda s: s.scalar(sa.select(sa.func.count()).where(CmMember.room_id.is_(None)))) == 0


def test_leaving_gives_the_seat_to_the_first_in_line(idn):  # noqa: ANN001, F811
    gid = _groups(active_max=1)["patient"]
    _put(idn, "cm_open", "1")
    a, b, c = (_adult(idn, s)[0] for s in "abc")
    for p, name in ((a, "가나"), (b, "다라"), (c, "마바")):
        _profile(p, name)
        _enter(p, gid)
    call(a, "POST", f"{CM}/groups/{gid}/leave")
    assert _enter(b, gid).json()["waiting"] is False
    assert _enter(c, gid).json()["waiting"] is True


def test_quiet_people_do_not_fill_the_room(idn):  # noqa: ANN001, F811
    """요즘 말한 사람만 30명 한도에 들어간다. 모두 한도는 따로"""
    gid = _groups(total_max=32)["patient"]
    _put(idn, "cm_open", "1")
    (a, _), (b, _) = _adult(idn, "a"), _adult(idn, "b")
    _profile(a, "가나")
    _profile(b, "다라")
    _crowd(gid, 31, spoke_days=8)
    assert _enter(a, gid).json()["waiting"] is False
    assert _enter(b, gid).json()["waiting"] is True


# ── 소개 · 요청 ─────────────────────────────────────────────────


def test_profile_names_and_shown_cells(idn):  # noqa: ANN001, F811
    from dana.models import CmProfile

    _put(idn, "cm_open", "1")
    (a, _), (b, _) = _adult(idn, "a"), _adult(idn, "b")
    assert call(a, "GET", f"{CM}/profile").json()["profile"] is None
    got = _profile(a, " 하늘 이 ", stage="치료 중", age="").json()["profile"]
    assert got == {
        "nickname": "하늘 이",
        "avatar": BEAR,
        "intro": "반가워요",
        "shown": {"stage": "치료 중"},
        "lived": [],
    }
    _code(_profile(b, "하늘이"), 409, "CMU0009")  # 띄어쓰기만 다른 이름도 같은 이름
    for bad in ("하", "열한글자가넘는이름이에요", "다나 운영팀", "의사선생님", "!!"):
        _code(_profile(b, bad), 422, "CMU0010")
    assert _profile(b, "바다").status_code == 200
    # '안 보여요'로 끄면 서버 값도 비운다
    assert _profile(a, "하늘이").json()["profile"]["shown"] == {}
    row = _run(lambda s: s.scalar(sa.select(CmProfile).where(CmProfile.shown_stage.is_not(None))))
    assert row is None
    # 30일에 한 번
    assert _profile(a, "구름").status_code == 200
    assert "date" in _code(_profile(a, "노을"), 409, "CMU0011")
    assert _profile(a, "구름", since="작년부터").status_code == 200  # 이름을 안 바꾸면 고칠 수 있다


@pytest.mark.scenario("IT-COM-15")
def test_words_are_encrypted_and_blocked_text_leaves_no_trace(idn, caplog):  # noqa: ANN001, F811
    from dana.models import CmProfile, CmWord

    _put(idn, "cm_open", "1")
    p, _ = _adult(idn, "a")
    _run(lambda s: s.add(CmWord(kind="block", word="나쁜말", word_key="나쁜말")))
    caplog.set_level("DEBUG")
    for text in ("나쁜 말 해요", "010-1234-5678로 연락", "이건 나쁜말"):
        r = _profile(p, "하늘이", stage=text)
        if text == "나쁜 말 해요":  # 짧은 낱말은 띄어쓰기를 넘어 보지 않는다
            continue
        _code(r, 422, "CMU0012")
        assert text not in r.text
    assert "이건 나쁜말" not in caplog.text and "1234-5678" not in caplog.text
    _profile(p, "하늘이", stage="치료 중")
    row = _run(lambda s: s.scalar(sa.select(CmProfile)))
    raw = bytes(row.nickname) + bytes(row.intro) + bytes(row.shown_stage)
    assert "하늘이".encode() not in raw and "반가워요".encode() not in raw


def test_bad_avatar_is_refused(idn):  # noqa: ANN001, F811
    _put(idn, "cm_open", "1")
    p, _ = _adult(idn, "a")
    for bad in ({}, {**BEAR, "animal": "용"}, {**BEAR, "memo": "숨긴 글"}, {"kind": "person"}):
        assert _profile(p, "하늘이", avatar=bad).status_code == 422, bad


def test_avatar_codes_match_the_app():
    from dana.community.profile import AVATAR

    ts = (ROOT / "apps/mobile/web/src/ui/community/Avatar.tsx").read_text(encoding="utf-8")
    names = {"ANIMALS": "animal", "HAIRS": "hair", "SKINS": "skin", "MOODS": "mood", "CLOTHS": "cloth"}
    for const, key in (names | {"GROUNDS": "ground"}).items():
        m = re.search(rf"export const {const} = \[(.*?)\] as const", ts)
        assert m and tuple(re.findall(r"'(\w+)'", m[1])) == AVATAR[key], key


def test_request_count_and_withdraw(idn):  # noqa: ANN001, F811
    from dana.models import CmCondition, CmRequest

    _groups()
    _put(idn, "cm_open", "1")
    (a, _), (b, _) = _adult(idn, "a"), _adult(idn, "b")
    cid = _run(lambda s: s.scalar(sa.select(CmCondition.id)))
    assert call(a, "POST", f"{CM}/requests", {"condition_id": cid}).status_code == 422  # 모임에서 쓸 이름이 먼저
    assert call(a, "POST", f"{CM}/requests", {"condition_id": cid, "nickname": "하늘이"}).status_code == 201
    _code(call(a, "POST", f"{CM}/requests", {"condition_id": cid}), 409, "CMU0020")
    r = call(b, "POST", f"{CM}/requests", {"condition_id": cid, "nickname": "바다"}).json()["requests"]
    assert r[0]["waiting"] == 2 and r[0]["status"] == "waiting"
    # 직접 적은 이름은 암호로, 띄어쓰기만 다르면 같은 요청
    typed = call(a, "POST", f"{CM}/requests", {"typed_name": "[병 9]"}).json()["requests"][1]
    assert typed["typed_name"] == "[병 9]" and typed["waiting"] == 1
    _code(call(a, "POST", f"{CM}/requests", {"typed_name": "[병9]"}), 409, "CMU0020")
    blobs = _run(lambda s: [bytes(x) for x in s.scalars(sa.select(CmRequest.typed_name)) if x])
    assert blobs and "병".encode() not in blobs[0]
    # 남의 요청은 거둘 수 없다
    _code(call(b, "DELETE", f"{CM}/requests/{typed['id']}"), 404, "CMU0018")
    assert call(a, "DELETE", f"{CM}/requests/{typed['id']}").status_code == 204
    assert len(call(a, "GET", f"{CM}/requests").json()["requests"]) == 1
    # 이름만 적은 소개로는 들어갈 수 없다(캐릭터 · 소개가 남음)
    assert call(a, "GET", f"{CM}/groups").json()["profile"] is False


# ── 거르기 ──────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "text",
    [
        "010-1234-5678",
        "010 1234 5678 로 주세요",
        "０１０１２３４５６７８",
        "+82 10-1234-5678",
        "02-123-4567",
        "계좌 110-234-567890",
        "입금은 11023456789012",
        "me @ example.com",
        "open.kakao.com/o/abc",
        "https://example.net",
        "하늘로 12길 3, 101동 202호",
        "하늘동 123번지",
    ],
)
def test_shapes_are_caught(text):
    from dana.community.filter import shapes

    assert shapes(text), text


@pytest.mark.parametrize(
    "text",
    [
        "혈압이 120/80이었다가 140/95까지 올랐어요",
        "수치가 0.5, 1.2, 13500, 250000 이렇게 나왔어요",
        "아침 5mg 저녁 10mg씩 3주 먹었어요",
        "2026-12-27에 병원 다녀왔어요",
        "2026.12.27 1040명 중에",
        "10시 30분에 1234번 버스",
        "길 3개를 건너면 병원이에요",
        "3동에 입원했어요",
    ],
)
def test_numbers_of_illness_are_not_blocked(text):
    from dana.community.filter import shapes

    assert shapes(text) == [], text


def test_word_matching(client):  # noqa: ANN001
    from dana.community import filter as f
    from dana.models import CmWord

    def put(s) -> None:  # noqa: ANN001
        for kind, word in (("block", "바보"), ("block", "약 끊어"), ("urgent", "사라지고 싶")):
            s.add(CmWord(kind=kind, word=word, word_key=f.key(word)))

    _run(put)

    def hit(text: str) -> list[str]:
        return _run(lambda s: [h.kind for h in f.check(s, text)])

    assert hit("바보야") == hit("바.보") == hit("바 보 같다") == hit("그냥 약끊어 봐") == ["block"]
    assert hit("나만 봐 보세요") == hit("봄바 보고서") == []  # 낱말 사이를 넘어 걸리지 않는다
    assert hit("사라지고  싶어요") == ["urgent"]


# ── 병 목록 ─────────────────────────────────────────────────────

CSV = """나이대,구분,묶음,병 이름,함께 묻는 것,찾는 말
아이 · 청소년(19살 이하),치료 상황,[큰 묶음 1],[병 1],치료 중인지 · 마쳤는지,"[별명 1], 별명A"
어른(20~64살),치료 상황,[큰 묶음 1],[병 1],,
어르신(65살 이상),아픈 곳,[큰 묶음 2],[병 2],지금도 챙기는 것(후기 영향),
"""


def test_seed_twice_changes_nothing(client):  # noqa: ANN001
    from dana.community import conditions as cond

    rows = cond.read_csv("\ufeff" + CSV)
    assert [(r.band, r.section, r.ask) for r in rows] == [
        ("kid", "care", "care"),
        ("adult", "care", "none"),
        ("elder", "body", "late"),
    ]
    one = _run(lambda s: cond.load(s, rows))
    assert (one.groups, one.conditions, one.links, one.aliases) == (3, 2, 3, 2)
    two = _run(lambda s: cond.load(s, rows))
    assert (two.groups, two.conditions, two.links, two.aliases) == (0, 0, 0, 0)
    with pytest.raises(cond.BadCsvError, match="2번째"):
        cond.read_csv("나이대,구분,묶음,병 이름\n모름,치료 상황,가,나\n")
    p = Phone(client)
    got = call(p, "GET", f"{CM}/conditions").json()
    assert got["same"] is False and [c["name"] for c in got["conditions"]] == ["[병 1]", "[병 2]"]
    assert got["conditions"][0]["aliases"] == ["[별명 1]", "별명A"]
    again = call(p, "GET", f"{CM}/conditions?version={got['version']}").json()
    assert again == {"version": got["version"], "same": True}
    assert p.c.get(f"{CM}/conditions").status_code == 401


def test_csv_makes_boards_but_opens_nothing(client):  # noqa: ANN001
    """'모임' 칸: 범위와 준비 중인 모임 둘을 만들고, 다시 넣어도 그대로"""
    from dana.community import conditions as cond
    from dana.models import CmBoard, CmBoardCondition, CmGroup, CmRoom

    head, *lines = CSV.strip().splitlines()
    made = ["[모임 1]; [모임 2](마침)", "[모임 1]", ""]
    text = "\n".join([f"{head},모임", *(f"{x},{m}" for x, m in zip(lines, made, strict=True))])
    rows = cond.read_csv(text)
    assert [r.boards for r in rows] == [{"[모임 1]": "any", "[모임 2]": "after"}, {"[모임 1]": "any"}, {}]
    assert _run(lambda s: cond.load(s, rows)).boards == 2
    assert _run(lambda s: cond.load(s, rows)).boards == 0
    q = sa.select(CmBoard.name, CmBoardCondition.care).join(CmBoardCondition).order_by(CmBoard.ord)
    assert _run(lambda s: [tuple(r) for r in s.execute(q)]) == [("[모임 1]", "any"), ("[모임 2]", "after")]
    names = _run(lambda s: set(s.execute(sa.select(CmGroup.name, CmGroup.status)).tuples()))
    assert names >= {("[모임 1] 환우 모임", "ready"), ("[모임 2] 환우 가족 모임", "ready")}
    assert (
        _run(
            lambda s: s.scalar(
                sa.select(sa.func.count())
                .select_from(CmRoom)
                .join(CmGroup, CmGroup.id == CmRoom.group_id)
                .join(CmBoard, CmBoard.id == CmGroup.board_id)
                .where(CmBoard.name.like("[모임%"))
            )
        )
        == 0
    )
    with pytest.raises(cond.BadCsvError, match="2번째"):
        cond.read_csv(f"{head},모임\n{lines[2]},[모임 1](모름)\n")


# ── 지우기 · 옮기기 ─────────────────────────────────────────────


def test_erase_hides_at_once_and_purges_after_30_days(idn):  # noqa: ANN001, F811
    from dana import erase
    from dana.models import CmConsent, CmMember, CmProfile, CmRequest

    gid = _groups(active_max=1)["patient"]
    _put(idn, "cm_open", "1")
    (a, me), (b, _) = _adult(idn, "a"), _adult(idn, "b")
    _profile(a, "하늘이")
    _profile(b, "바다")
    call(a, "POST", f"{CM}/requests", {"typed_name": "[병 9]"})
    _enter(a, gid)
    assert _enter(b, gid).json()["waiting"] is True
    assert call(a, "POST", "/v1/me/reset", {"confirm": True, "together": []}).status_code == 200
    m = _run(lambda s: s.scalar(sa.select(CmMember).where(CmMember.person_id == me)))
    assert (m.status, m.room_id) == ("left", None)
    assert _run(lambda s: s.scalar(sa.select(CmRequest.status))) == "withdrawn"
    assert _enter(b, gid).json()["waiting"] is False  # 비운 자리에 기다리던 사람이 앉는다
    _run(lambda s: erase.purge(s, datetime.now(UTC) + timedelta(days=31)))
    for model in (CmMember, CmRequest, CmConsent, CmProfile):
        q = sa.select(sa.func.count()).select_from(model).where(model.person_id == me)
        assert _run(lambda s, q=q: s.scalar(q)) == 0, model


@pytest.mark.scenario("IT-COM-03")
def test_migration_adds_only(client):  # noqa: ANN001
    """0068 → 0069: 있던 표의 줄이 그대로. 비어 있을 때만 내릴 수 있다"""
    from alembic import command
    from alembic.config import Config

    from dana.db import engine
    from dana.models import CmBoard

    _patient(client)
    cfg = Config("alembic.ini")
    command.downgrade(cfg, "0068")

    def shot() -> dict[str, list]:
        with engine().connect() as x:
            if x.dialect.name == "postgresql":
                x.execute(sa.text("SELECT set_config('dana.bypass', 'on', false)"))
            names = [t for t in sa.inspect(x).get_table_names() if t != "alembic_version" and not t.startswith("cm_")]
            return {t: sorted(map(repr, x.execute(sa.text(f'SELECT * FROM "{t}"')).all())) for t in names}  # noqa: S608

    before = shot()
    assert before["person"]
    command.upgrade(cfg, "0069")
    assert shot() == before
    command.upgrade(cfg, "head")
    _run(lambda s: s.add(CmBoard(name="[큰 묶음 1]")))
    with pytest.raises(RuntimeError, match="cm_board"):
        command.downgrade(cfg, "0068")


# ── 관리자 웹 ───────────────────────────────────────────────────


def _adm(c, method: str, path: str, body: dict | None = None):  # noqa: ANN001, ANN202
    h = {"host": HOST, "Cf-Access-Jwt-Assertion": token()}
    return c.request(method, f"/admin/api/community{path}", json=body, headers=h)


def _ok(r) -> dict:  # noqa: ANN001
    assert r.status_code == 200, r.text
    return r.json()


@pytest.mark.scenario("UT-CMA3-01")
def test_admin_condition_list(admin):  # noqa: ANN001, F811
    c, _ = admin
    assert c.get("/admin/api/community/conditions", headers={"host": HOST}).status_code == 401
    body = {"band": "adult", "section": "care", "name": "[큰 묶음 1]"}
    gid = _ok(_adm(c, "POST", "/cond-groups", body))["groups"][0]["id"]
    _code(_adm(c, "POST", "/cond-groups", body), 409, "ADM0092")
    for n in "123":
        got = _ok(_adm(c, "POST", "/conditions", {"name": f"[병 {n}]", "group_ids": [gid], "aliases": [f"별명{n}"]}))
    one, two, _three = (x["id"] for x in got["conditions"])
    phone = Phone(c)

    def names() -> list[str]:
        return [x["name"] for x in call(phone, "GET", f"{CM}/conditions").json()["conditions"]]

    assert names() == ["[병 1]", "[병 2]", "[병 3]"]
    # 이름을 바꾸면 옛 이름이 찾는 말로 남는다
    got = _ok(_adm(c, "PUT", f"/conditions/{one}", {"name": "[새 병 1]", "group_ids": [gid], "aliases": ["별명1"]}))
    # 순서는 DB의 글자 정렬 설정마다 다르다
    assert set(next(x for x in got["conditions"] if x["id"] == one)["aliases"]) == {"[병 1]", "별명1"}
    # 합치기: 까닭이 있어야, 옛 번호는 새 번호로 이어진다
    assert _adm(c, "POST", f"/conditions/{two}/merge", {"into": one, "reason": " "}).status_code == 422
    _ok(_adm(c, "POST", f"/conditions/{two}/merge", {"into": one, "reason": "같은 병"}))
    got = call(phone, "GET", f"{CM}/conditions").json()
    assert got["merged"] == {two: one} and len(got["conditions"]) == 2
    kept = next(x for x in got["conditions"] if x["id"] == one)
    assert set(kept["aliases"]) == {"[병 1]", "[병 2]", "별명1", "별명2"}
    assert _adm(c, "POST", f"/conditions/{one}/merge", {"into": two, "reason": "거꾸로"}).status_code == 422
    # csv: 먼저 세어 보기만
    r = _ok(_adm(c, "POST", "/conditions/import", {"csv": CSV}))
    assert r["result"]["groups"] == 3 - 1 and len(names()) == 2
    _ok(_adm(c, "POST", "/conditions/import", {"csv": CSV, "dry_run": False}))
    assert "[병 1]" in names()


def test_admin_opens_two_groups(admin):  # noqa: ANN001, F811
    from dana.models import CmGroup, CmRoom

    c, _ = admin
    cid = _ok(_adm(c, "POST", "/conditions", {"name": "[병 1]"}))["conditions"][0]["id"]
    bid = _ok(_adm(c, "POST", "/boards", {"name": "[큰 묶음 1]"}))["boards"][0]["id"]
    assert _adm(c, "POST", f"/boards/{bid}/open", {"reason": "시험"}).status_code == 422  # 보일 병을 먼저
    _ok(_adm(c, "PUT", f"/boards/{bid}", {"name": "[큰 묶음 1]", "conditions": [{"condition_id": cid}]}))
    got = _ok(_adm(c, "POST", f"/boards/{bid}/open", {"reason": "시험 가구"}))["boards"][0]["groups"]
    assert [(g["name"], g["status"]) for g in got] == [
        ("[큰 묶음 1] 환우 모임", "open"),
        ("[큰 묶음 1] 환우 가족 모임", "open"),
    ]
    _ok(_adm(c, "POST", f"/boards/{bid}/open", {"reason": "다시 눌러도"}))
    n = sa.select(sa.func.count()).select_from(CmRoom).join(CmGroup).where(CmGroup.board_id == bid)
    assert _run(lambda s: s.scalar(n)) == 2


@pytest.mark.scenario("UT-CMA8-01")
def test_admin_switch_needs_legal_check(admin):  # noqa: ANN001, F811
    c, _ = admin
    on = {"value": 1, "reason": "시범", "confirm": True}
    _code(_adm(c, "PUT", "/settings/cm_open", on), 409, "ADM0091")
    assert _adm(c, "PUT", "/settings/cm_open", on | {"legal": True, "reason": ""}).status_code == 422
    from dana import knobs

    assert _run(lambda s: knobs.value(s, "cm_open")) == 0
    got = _ok(_adm(c, "PUT", "/settings/cm_open", on | {"legal": True}))
    assert next(x for x in got["settings"] if x["key"] == "cm_open")["value"] == 1
    assert _run(lambda s: s.execute(sa.text("SELECT action, target FROM admin_audit")).all()) == [
        ("cm_switch", "모임 열기 0→1 · 법률 검토 전일 수 있음 확인")
    ]
    _ok(_adm(c, "PUT", "/settings/cm_open", {"value": 0, "reason": "닫음", "confirm": True}))  # 끌 때는 확인만
    _ok(_adm(c, "PUT", "/settings/cm_peer", on | {"legal": True}))  # 또래 모임은 검토를 마친 뒤에만
    said = _run(lambda s: s.scalars(sa.text("SELECT target FROM admin_audit")).all())
    assert "또래 모임 열기 0→1 · 법률 검토 확인" in said
    r = _adm(c, "PUT", "/settings/cm_show_days", {"value": 14, "reason": "늘림"})
    assert _code(r, 409, "ADM0094")["before"] == 7
    assert _adm(c, "PUT", "/settings/cm_show_days", {"value": 99, "reason": "x", "confirm": True}).status_code == 422
    assert _adm(c, "PUT", "/settings/erase_days", {"value": 10, "reason": "x", "confirm": True}).status_code == 404


@pytest.mark.scenario("UT-CMA8-02")
def test_admin_words_and_try(admin):  # noqa: ANN001, F811
    c, _ = admin
    for kind, word in (("block", "나쁜말"), ("care", "잠이 안"), ("urgent", "사라지고 싶")):
        got = _ok(_adm(c, "POST", "/words", {"kind": kind, "word": word}))
    assert len(got["words"]) == 3
    _code(_adm(c, "POST", "/words", {"kind": "care", "word": "나쁜 말"}), 409, "ADM0092")
    assert _adm(c, "POST", "/words", {"kind": "block", "word": "아"}).status_code == 422
    audits = "SELECT count(*) FROM admin_audit"
    before = _run(lambda s: s.execute(sa.text(audits)).scalar())
    hits = _ok(_adm(c, "POST", "/words/try", {"text": "나쁜말 010-1234-5678"}))["hits"]
    assert [(h["kind"], h["by"]) for h in hits] == [("block", "word"), ("block", "phone")]
    assert _ok(_adm(c, "POST", "/words/try", {"text": "오늘 혈압 120/80"}))["hits"] == []
    assert _run(lambda s: s.execute(sa.text(audits)).scalar()) == before
    wid = next(w["id"] for w in got["words"] if w["word"] == "나쁜말")
    assert len(_ok(_adm(c, "DELETE", f"/words/{wid}"))["words"]) == 2
