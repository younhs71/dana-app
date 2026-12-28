"""앱/프로필 초기화 · 오래 안 쓴 기록 지우기 · 지우는 정보 관리(명세 v4.81 · v4.82, FR-PLT-021 · 022 · 023).

예시 사람: 하늘이(환자), 엄마 · 아빠(보호자), 할머니(폰 없음). 실명 · 약 이름은 쓰지 않는다.
시각은 purge · idle.tick에 넘겨 흘려보낸다. 폰이 마지막으로 연 때는 DB에서 옮긴다.
"""

import re
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
import sqlalchemy as sa

from tests.test_admin_a0 import admin  # noqa: F401 — 시험 준비(fixture)
from tests.test_family_erase import _call, _db
from tests.test_identity_idn1 import idn, tok  # noqa: F401 — 시험 준비(fixture)
from tests.test_pair_rule import _invite, _patient
from tests.test_people_sync import (
    Phone,
    _child_phone,
    add_med_and_schedule,
    consent_all,
    iso,
    join,
    nid,
    rows_of,
    share_ok,
    up,
)

ROOT = Path(__file__).resolve().parents[3]


@pytest.fixture()
def pushes(monkeypatch) -> list[str]:  # noqa: ANN001
    from dana import push

    out: list[str] = []
    monkeypatch.setattr(push, "sender", lambda: lambda t: out.append(t) or True)
    return out


def _token(phone: Phone, name: str) -> None:
    assert _call(phone, "POST", "/v1/devices/push", {"token": f"token-of-{name}"}).status_code == 204


def _dead(phone: Phone) -> bool:
    r = phone.c.get("/v1/me", headers=phone.h)
    return r.status_code == 401 and r.json()["code"] == "DEV0003"


def _guardian(client, kind: str = "none", name: str = "할머니") -> tuple[Phone, str, str]:  # noqa: ANN001
    """보호자만 가입: 엄마가 폰 없는 환자(또는 아이)를 등록"""
    mom = Phone(client)
    me = mom.post("/v1/me/person", {"display_name": "엄마", "birth_year": 1985}, 201)["person_id"]
    body = {"display_name": name, "relation": "parent", "phone_kind": kind, "guardian_name": "엄마"}
    if kind == "child":
        body |= {"relation": "child", "birth_year": date.today().year - 10}
    pid = mom.post("/v1/people", body, 201)["person_id"]
    consent_all(mom, pid, child=kind == "child")
    return mom, me, pid


def _second(mom: Phone, pid: str, client, permission: str = "view") -> tuple[Phone, str]:  # noqa: ANN001
    share_ok(mom, pid)
    inv = mom.post("/v1/invites", {"person_id": pid, "role": "guardian_phone", "permission": permission}, 201)
    dad = Phone(client)
    return dad, join(dad, {"code": inv["code"], "name": "아빠"})["me"]


def _lines(phone: Phone, pid: str) -> list[str]:
    got = rows_of(phone.pull_all(), "chat_message")
    return [r["body"] for r in got if r["person_id"] == pid and r["kind"] == "recorded_line" and not r["deleted_at"]]


def _reset(phone: Phone, *together: str) -> dict:
    r = _call(phone, "POST", "/v1/me/reset", {"confirm": True, "together": list(together)})
    assert r.status_code == 200, r.text
    return r.json()


def _erased(pid: str):  # noqa: ANN202
    from dana.models import PersonErase

    with _db() as s:
        return s.scalar(sa.select(PersonErase).where(PersonErase.person_id == pid))


# ── 페르소나마다 ─────────────────────────────────────────────────────────────────


@pytest.mark.scenario("IT-RST-01")
def test_patient_alone(client):  # noqa: ANN001
    """환자 혼자: 내 기록 · 폰이 바로 닫히고, 지운 사람 목록에 남고, 새로 가입하면 새 사람이다"""
    pat, me = _patient(client)
    add_med_and_schedule(pat, me)
    look = _call(pat, "GET", "/v1/me/reset").json()
    assert look["meds"] == 1 and look["family"] == [] and look["together"] == [] and look["other_phones"] == 0
    assert look["community"] is False
    out = _reset(pat)
    after = datetime.fromisoformat(out["erase_after"].replace("Z", "+00:00"))
    assert timedelta(days=29) < after - datetime.now(UTC) <= timedelta(days=30)
    assert _dead(pat)
    row = _erased(me)
    assert (row.method, str(row.device_id), row.purged_at) == ("self", pat.device_id, None)
    again = Phone(client)
    new = again.post("/v1/me/person", {"display_name": "하늘이"}, 201)["person_id"]
    assert new != me
    assert not rows_of(again.pull_all(), "medication")


@pytest.mark.scenario("IT-RST-07")
def test_confirm_flag_and_child_phone(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    child = _child_phone(family)
    assert _call(child, "GET", "/v1/me/reset").status_code == 403
    assert _call(child, "POST", "/v1/me/reset", {"confirm": True}).status_code == 403
    assert _call(mom, "POST", "/v1/me/reset", {"confirm": False}).status_code == 422
    assert not _dead(mom) and not _dead(child)


@pytest.mark.scenario("IT-RST-02")
def test_patient_with_family(client, pushes):  # noqa: ANN001
    """환자 + 가족: 가족 폰은 바로 신호를 받고, 연결이 끊기고, G5e에 보일 이름을 받는다. 가족의 가입은 그대로"""
    pat, me = _patient(client)
    add_med_and_schedule(pat, me)
    mom = Phone(client)
    gid = join(mom, {"link_token": _invite(pat, me)["link_token"]})["me"]
    _token(mom, "mom")
    _token(pat, "pat")
    assert _call(pat, "GET", "/v1/me/reset").json()["family"] == ["엄마"]
    assert _call(mom, "GET", "/v1/me/left").json() == {"guardian": False, "name": None}
    pushes.clear()
    _reset(pat)
    assert pushes == ["token-of-mom"]  # 지운 폰에는 보내지 않는다
    assert _dead(pat) and not _dead(mom)
    assert _call(mom, "GET", "/v1/me/left").json() == {"guardian": True, "name": "하늘이"}
    links = [r for r in rows_of(mom.pull_all(), "care_link") if r["person_id"] == me]
    assert links and all(r["deleted_at"] for r in links)
    # 30일이 지나 열쇠가 사라지면 이름도 없다
    from dana import erase
    from dana.access import bypass

    with _db() as s, bypass(s):
        assert erase.purge(s, datetime.now(UTC) + timedelta(days=31)) == 1
        s.commit()
    assert _call(mom, "GET", "/v1/me/left").json()["name"] is None
    # 가족을 새로 등록할 수 있다
    assert mom.post("/v1/people", {"display_name": "할머니", "relation": "parent", "guardian_name": "엄마"}, 201)
    assert gid


@pytest.mark.scenario("IT-RST-09")
def test_guardian_left_cannot_write_own_records(client):  # noqa: ANN001
    """FR-SHR-015: 환자가 없어져도 보호자 폰이다 — 본인 약을 받지 않는다. 환자는 자기 약을 그대로 쓴다"""
    pat, me = _patient(client)
    mom = Phone(client)
    gid = join(mom, {"link_token": _invite(pat, me)["link_token"]})["me"]
    ok = pat.push(up("med_bundle", {"id": nid(), "person_id": me, "kind": "single", "name": "x"}))
    assert ok[0]["status"] == "ok"
    _reset(pat)
    res = mom.push(up("med_bundle", {"id": nid(), "person_id": gid, "kind": "single", "name": "x"}))
    assert (res[0]["status"], res[0]["message"]) == ("forbidden", "guardian_self")


@pytest.mark.scenario("IT-RST-03")
def test_guardian_of_own_phone_patient(client, pushes):  # noqa: ANN001
    """보호자 + 자기 폰 쓰는 환자: 내 것만 지우고 환자 기록은 그대로. 환자 방에 '엄마 연결이 끊겼어요'"""
    pat, me = _patient(client)
    add_med_and_schedule(pat, me)
    mom = Phone(client)
    gid = join(mom, {"link_token": _invite(pat, me)["link_token"]})["me"]
    _token(pat, "pat")
    look = _call(mom, "GET", "/v1/me/reset").json()
    assert (look["together"], look["family"], look["meds"]) == ([], ["하늘이"], 0)
    pushes.clear()
    _reset(mom)
    assert _dead(mom) and not _dead(pat)
    assert pushes == ["token-of-pat"]
    assert "엄마 연결이 끊겼어요" in _lines(pat, me)
    assert len([m for m in rows_of(pat.pull_all(), "medication") if not m["deleted_at"]]) == 1
    assert _erased(gid).method == "self" and _erased(me) is None


@pytest.mark.scenario("IT-RST-04")
def test_sole_guardian_takes_phoneless_patient_along(client):  # noqa: ANN001
    """보호자 + 폰 없는 환자, 나 혼자: 화면에서 본 사람과 같을 때만 함께 지운다"""
    mom, me, gran = _guardian(client)
    add_med_and_schedule(mom, gran)
    look = _call(mom, "GET", "/v1/me/reset").json()
    assert look["together"] == [{"person_id": gran, "name": "할머니", "phone": False}] and look["meds"] == 1
    r = _call(mom, "POST", "/v1/me/reset", {"confirm": True, "together": []})
    assert r.status_code == 409 and r.json()["code"] == "FAM0017"
    assert not _dead(mom) and _erased(me) is None and _erased(gran) is None  # 아무것도 바뀌지 않음
    _reset(mom, gran)
    assert _dead(mom)
    assert (_erased(me).method, _erased(gran).method) == ("self", "guardian")


@pytest.mark.scenario("IT-RST-05")
def test_sole_guardian_takes_child_phone_along(client, pushes):  # noqa: ANN001
    """보호자 + 아이 폰, 나 혼자: 아이 폰도 첫 화면으로(신호를 받고 401)"""
    mom, _, kid = _guardian(client, "child", "하늘이")
    child = _child_phone({"mom": mom, "kid": kid, "client": client})
    _token(child, "child")
    assert _call(mom, "GET", "/v1/me/reset").json()["together"][0]["phone"] is True
    pushes.clear()
    _reset(mom, kid)
    assert _dead(mom) and _dead(child) and pushes == ["token-of-child"]


def test_registered_as_own_phone_but_never_joined(client):  # noqa: ANN001
    """'자기 폰 씀'으로 등록만 한 환자: 남기면 볼 사람이 없으니 같이 지운다"""
    mom, _, pid = _guardian(client, "own", "하늘이")
    assert [x["person_id"] for x in _call(mom, "GET", "/v1/me/reset").json()["together"]] == [pid]


@pytest.mark.scenario("IT-RST-06")
def test_hand_over_to_first_family(client):  # noqa: ANN001
    """보호자 + 폰 없는 환자, 다른 보호자 있음: 기록은 남고 '대신 적기'가 가장 먼저 이어진 가족에게 넘어간다"""
    mom, me, gran = _guardian(client)
    add_med_and_schedule(mom, gran)
    dad, dad_id = _second(mom, gran, client)
    aunt, aunt_id = _second(mom, gran, client)
    assert _call(mom, "GET", "/v1/me/reset").json()["together"] == []
    _reset(mom)
    links = {r["guardian_id"]: r for r in rows_of(dad.pull_all(), "care_link") if r["person_id"] == gran}
    assert links[dad_id]["permission"] == "manage" and links[me]["deleted_at"]
    if aunt_id in links:
        assert links[aunt_id]["permission"] == "view"
    lines = _lines(dad, gran)
    assert "엄마 연결이 끊겼어요" in lines and "아빠 대신 적기: 끔 → 켬" in lines
    assert dad.push(up("med_bundle", {"id": nid(), "person_id": gran, "kind": "single", "name": "y"}))[0]["status"] == (
        "ok"
    )
    assert not _dead(aunt)


@pytest.mark.scenario("IT-RST-08")
def test_reset_is_all_or_nothing(client, monkeypatch):  # noqa: ANN001
    """가운데서 실패하면 아무것도 바뀌지 않는다"""
    from dana import identity

    mom, me, gran = _guardian(client)

    def boom(db, pid, **kw):  # noqa: ANN001, ANN003, ANN202
        if pid == me:
            raise RuntimeError("시험")

    monkeypatch.setattr(identity, "close", boom)
    assert _call(mom, "POST", "/v1/me/reset", {"confirm": True, "together": [gran]}).status_code == 500
    monkeypatch.undo()
    assert not _dead(mom) and _erased(gran) is None
    assert gran in {p["id"] for p in rows_of(mom.pull_all(), "person") if not p["deleted_at"]}


def test_child_only_erase_still_works_and_signals(client, pushes):  # noqa: ANN001
    """지금 있는 길(X7 '하늘이 기록 모두 지우기'): 아이 것만 지우고 보호자는 그대로 · 목록에 '가족이'"""
    mom, _, kid = _guardian(client, "child", "하늘이")
    child = _child_phone({"mom": mom, "kid": kid, "client": client})
    _token(child, "child")
    pushes.clear()
    assert _call(mom, "POST", f"/v1/people/{kid}/erase", {"confirm": True}).status_code == 200
    assert _dead(child) and not _dead(mom) and pushes == ["token-of-child"]
    assert _erased(kid).method == "guardian"
    assert _call(mom, "GET", "/v1/me/left").json() == {"guardian": True, "name": "하늘이"}


# ── 지우는 정보 관리(FR-PLT-023) ───────────────────────────────────────────────────


def _dict_rules() -> dict[str, str]:
    """데이터 사전 최신판 '테이블' 표의 '지울 때 처리' 칸"""
    files = sorted(
        (ROOT / "docs" / "model").glob("다나_데이터사전_v4.*.md"),
        key=lambda p: int(re.search(r"v4\.(\d+)\.md$", p.name).group(1)),  # type: ignore[union-attr]
    )
    sec = files[-1].read_text(encoding="utf-8").split("\n## 테이블", 1)[1].split("\n## ", 1)[0]
    out = {}
    for line in sec.splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) == 10 and re.fullmatch(r"[a-z_]+", cells[0]):
            out[cells[0]] = cells[9]
    return out


def _kind(text: str) -> str:
    if text.startswith("해당 없음"):
        return "none"
    if re.search(r"30일 뒤 (줄 )?지움", text):
        return "delete"
    return "blank" if "30일 뒤" in text else "keep"


@pytest.mark.scenario("IT-RST-10")
def test_every_table_has_an_erase_rule(client):  # noqa: ANN001
    """새 표를 만들고 '지울 때 처리'를 안 적으면 여기서 실패한다(코드 · 데이터 사전 둘 다)"""
    from dana.db import engine
    from dana.erase_rules import RULES

    real = set(sa.inspect(engine()).get_table_names()) - {"alembic_version"}
    assert real - set(RULES) == set(), "dana/erase_rules.py에 없는 표"
    assert set(RULES) - real == set(), "이제 없는 표"
    words = _dict_rules()
    assert real - set(words) == set(), "데이터 사전 '테이블' 표에 없는 표"
    assert {t for t in real if not words[t]} == set(), "'지울 때 처리' 칸이 빈 표"
    assert {t: _kind(words[t]) for t in sorted(real)} == {t: RULES[t] for t in sorted(real)}


@pytest.mark.scenario("IT-RST-11")
def test_purge_leaves_only_what_the_rules_keep(client):  # noqa: ANN001
    """30일 뒤: '지움' 표에는 그 사람 줄이 하나도 없고, 남는 줄에는 사람을 알 수 있는 값이 없다"""
    from dana import erase
    from dana.access import bypass
    from dana.db import engine
    from dana.erase_rules import DELETE, RULES
    from dana.models import Account, AccountIdentity, AccountPerson, Device
    from dana.schema import TABLES

    pat, me = _patient(client)
    add_med_and_schedule(pat, me)
    p, ds = TABLES["person"], TABLES["device_setting"]
    with _db() as s, bypass(s):
        s.execute(p.update().where(p.c.id == me).values(sex="female"))
        s.get(Device, pat.device_id).phone_model = "SM-S901N"
        acc = Account(status="active")
        s.add(acc)
        s.flush()
        ident = AccountIdentity(account_id=acc.id, provider="google", subject_hash="h" * 64, email_hint=b"x")
        s.add_all([ident, AccountPerson(account_id=acc.id, person_id=me)])
        s.commit()
        iid = ident.id
    _reset(pat)
    with _db() as s, bypass(s):
        assert erase.purge(s, datetime.now(UTC) + timedelta(days=29)) == 0
        assert erase.purge(s, datetime.now(UTC) + timedelta(days=31)) == 1
        s.commit()
    insp = sa.inspect(engine())
    with _db() as s, bypass(s):
        for name, rule in RULES.items():
            cols = {c["name"] for c in insp.get_columns(name)}
            for col in ("person_id", "guardian_id", "receiver_id"):
                if rule == DELETE and col in cols:
                    t = sa.table(name, sa.column(col, sa.Uuid(as_uuid=False)))
                    n = s.execute(sa.select(sa.func.count()).select_from(t).where(t.c[col] == me)).scalar()
                    assert n == 0, (name, col)
        tomb = s.execute(sa.select(p).where(p.c.id == me)).one()
        assert (tomb.birth_year, tomb.sex, tomb.relation) == (None, None, "other")
        left = s.get(AccountIdentity, iid)
        assert left.subject_hash == f"erased:{iid}" and left.email_hint is None and left.revoked_at is not None
        dev = s.get(Device, pat.device_id)
        assert dev.push_token is None and dev.phone_model is None and dev.revoke_reason == "erase"
        assert s.execute(sa.select(ds.c.id).where(ds.c.device_id == pat.device_id)).first() is None
    assert _erased(me).purged_at is not None


# ── 오래 안 쓴 기록(FR-PLT-022 · N4i) ─────────────────────────────────────────────────


def _sleep(days: float, *phones: Phone) -> None:
    """이 폰들이 마지막으로 연 때를 days일 전으로"""
    from dana.models import Device

    at = datetime.now(UTC) - timedelta(days=days)
    with _db() as s:
        for ph in phones:
            d = s.get(Device, ph.device_id)
            d.last_open_at = d.last_seen_at = d.created_at = at
        s.commit()


def _tick(day: float) -> tuple[dict, list]:
    """지금부터 day일 뒤의 주기 작업"""
    from dana import idle
    from dana.access import bypass

    with _db() as s, bypass(s):
        out = idle.tick(s, datetime.now(UTC) + timedelta(days=day))
        s.commit()
    return out


def _news(phone: Phone, pid: str) -> list[str]:
    got = [r for r in rows_of(phone.pull_all(), "chat_message") if r["person_id"] == pid]
    return [r["body"] for r in got if str(r["subject_key"]).startswith("invite:idle:") and not r["deleted_at"]]


def _got(*phones: Phone) -> None:
    """폰이 신호를 받고 깨어나 끝까지 받아 갔다(앱을 연 것은 아님)"""
    for ph in phones:
        since, more = 0, True
        while more:
            r = ph.c.get(f"/v1/sync/pull?since={since}", headers=ph.h).json()
            since, more = r["next"], r["more"]


@pytest.mark.scenario("IT-IDLE-01")
def test_idle_two_notices_then_erased(client):  # noqa: ANN001
    """1년: 30일 전 · 7일 전 두 번 알리고 지운다. 문구에 병 · 약 이름 없음"""
    pat, me = _patient(client)
    _token(pat, "pat")
    _sleep(334, pat)
    assert _tick(0)[0] == {"idle_noticed": 0, "idle_waiting": 0, "idle_erased": 0}
    _sleep(335.5, pat)
    out, phones = _tick(0)
    assert out["idle_noticed"] == 1 and [t for _, t in phones] == ["token-of-pat"]
    first = "오랫동안 다나를 쓰지 않으셨어요\n30일 뒤 기록이 지워져요. 계속 쓰려면 다나를 한 번 열어 주세요."
    assert _news(pat, me) == [first]
    _got(pat)
    assert _tick(0.1)[0]["idle_waiting"] == 0  # 닿음
    assert _tick(22)[0]["idle_noticed"] == 0
    assert _tick(23.2)[0]["idle_noticed"] == 1
    assert "7일 뒤 기록이 지워져요\n계속 쓰려면 다나를 한 번 열어 주세요." in _news(pat, me)
    _got(pat)
    assert _tick(23.3)[0]["idle_erased"] == 0
    assert _tick(30)[0]["idle_erased"] == 0
    assert not _dead(pat)
    assert _tick(30.4)[0]["idle_erased"] == 1
    assert _dead(pat)
    row = _erased(me)
    assert (row.method, row.device_id) == ("idle", None)


@pytest.mark.scenario("IT-IDLE-02")
def test_idle_not_erased_until_notice_arrives(client):  # noqa: ANN001
    """폰이 앱을 재워 알림을 못 받으면 지우지 않는다. 하루 한 번 다시 보내고, 닿은 날부터 30일을 센다"""
    pat, me = _patient(client)
    _token(pat, "pat")
    _sleep(335.5, pat)
    _tick(0)
    assert _tick(0.5) == ({"idle_noticed": 0, "idle_waiting": 1, "idle_erased": 0}, [])
    out, phones = _tick(1)
    assert out["idle_waiting"] == 1 and len(phones) == 1
    for day in (30, 31, 200, 700):
        assert _tick(day)[0]["idle_erased"] == 0
    assert not _dead(pat) and _erased(me) is None
    _got(pat)  # 700일째에 폰을 켬(알림만 받고 열지는 않음)
    assert _tick(700)[0]["idle_waiting"] == 0
    assert _tick(722)[0]["idle_noticed"] == 0
    assert _tick(723.5)[0]["idle_noticed"] == 1
    assert _tick(740)[0]["idle_erased"] == 0  # 두 번째 알림도 닿아야 한다
    _got(pat)
    assert _tick(740)[0]["idle_erased"] == 0
    assert _tick(747.1)[0]["idle_erased"] == 1


@pytest.mark.scenario("IT-IDLE-03")
def test_idle_open_on_any_family_phone_starts_over(client):  # noqa: ANN001
    """가족 폰 하나라도 열면 처음부터. 남긴 알림 글도 거둔다. 푸시로 깨어난 것은 연 것이 아니다"""
    pat, me = _patient(client)
    mom = Phone(client)
    join(mom, {"link_token": _invite(pat, me)["link_token"]})
    _token(mom, "mom")
    _sleep(400, pat)
    assert _tick(0)[0]["idle_noticed"] == 0  # 엄마 폰은 오늘 썼다
    _sleep(400, pat, mom)
    assert _tick(0)[0]["idle_noticed"] == 1
    assert len(_news(mom, me)) == 1  # 가족 폰도 같은 방의 글을 받는다
    _got(pat, mom)
    assert _tick(1)[0]["idle_waiting"] == 0
    assert _call(mom, "POST", "/v1/me/opened").status_code == 204
    _tick(1)
    assert _news(mom, me) == []
    assert _tick(200)[0] == {"idle_noticed": 0, "idle_waiting": 0, "idle_erased": 0}
    assert _erased(me) is None


def test_idle_answer_on_notification_counts_as_use(client):  # noqa: ANN001
    """앱을 열지 않고 알림의 '먹었어요'만 누르는 사람도 쓰는 사람이다"""
    from dana.models import Device

    pat, me = _patient(client)
    _, sched, _ = add_med_and_schedule(pat, me)
    _sleep(400, pat)
    from dana.sync import occurrence_id

    day = date.today().isoformat()
    pat.push(
        up(
            "dose_occurrence",
            {
                "id": occurrence_id(sched, day),
                "person_id": me,
                "schedule_id": sched,
                "local_date": day,
                "status": "taken",
                "taken_at": iso(datetime.now(UTC)),
            },
        )
    )
    with _db() as s:
        at = s.get(Device, pat.device_id).last_open_at
        assert at is not None and datetime.now(UTC) - (at if at.tzinfo else at.replace(tzinfo=UTC)) < timedelta(hours=1)
    assert _tick(0)[0]["idle_noticed"] == 0


@pytest.mark.scenario("IT-IDLE-04")
def test_idle_family_goes_together(client):  # noqa: ANN001
    """보호자 + 폰 없는 환자: 보호자 폰으로 알리고 둘 다 지운다. 환자 없이 남은 보호자도 같은 규칙(Q-52)"""
    mom, me, gran = _guardian(client)
    _token(mom, "mom")
    _sleep(400, mom)
    _tick(0)
    assert len(_news(mom, gran)) == 1
    _got(mom)
    _tick(0.1)
    _tick(23.2)
    _got(mom)
    _tick(23.3)
    assert _tick(31)[0]["idle_erased"] == 2
    assert {_erased(me).method, _erased(gran).method} == {"idle"} and _dead(mom)

    alone, aid, kid = _guardian(client)
    assert _call(alone, "POST", f"/v1/people/{kid}/erase", {"confirm": True}).status_code == 200
    _sleep(400, alone)
    _tick(0)  # 같은 날 다른 가족에게 이미 알렸어도 이 사람에게도 간다
    assert len(_news(alone, aid)) == 1


@pytest.mark.scenario("IT-IDLE-05")
def test_idle_days_follow_settings(client):  # noqa: ANN001
    from tests.test_settings_s0 import _put

    pat, me = _patient(client)
    _sleep(170, pat)
    _put(client, "idle_days", "180")
    _put(client, "idle_notice_days", "14")
    assert _tick(0)[0]["idle_noticed"] == 1
    assert "14일 뒤 기록이 지워져요" in _news(pat, me)[0]


def test_tick_job_reports_idle_numbers(client):  # noqa: ANN001
    from tests.conftest import SECRET

    _patient(client)
    r = client.post("/internal/jobs/tick", headers={"X-Dana-Internal": SECRET})
    assert r.status_code == 200
    assert {k: r.json()[k] for k in ("idle_noticed", "idle_waiting", "idle_erased")} == {
        "idle_noticed": 0,
        "idle_waiting": 0,
        "idle_erased": 0,
    }


@pytest.mark.scenario("IT-RST-13")
def test_admin_sees_only_when_phone_and_method(admin):  # noqa: ANN001, F811
    """운영 화면 '지운 사람': 지운 때 · 폰 · 방법 · 완전히 지울 때만. 이름 · 기록 · 되살리기 없음"""
    from tests.test_admin_a0 import get, token

    c, _ = admin
    assert get(c, "/admin/api/erased").status_code == 401
    mom, me, gran = _guardian(c)
    _reset(mom, gran)
    r = get(c, "/admin/api/erased", token())
    assert r.status_code == 200
    items = r.json()["items"]
    assert sorted(x["method_word"].split("(")[0] for x in items) == sorted(["스스로", "챙기던 가족이"])
    for x in items:
        assert set(x) == {"person", "device", "method", "method_word", "erased_at", "purge_after", "purged_at"}
        assert x["device"].startswith("D-") and x["person"].startswith("P-") and x["purged_at"] is None
    assert "엄마" not in r.text and "할머니" not in r.text and me not in r.text
    assert get(c, "/admin/api/erased?method=idle", token()).json()["items"] == []


@pytest.mark.scenario("IT-RST-12")
def test_unlinked_account_value_goes_after_30_days(idn):  # noqa: ANN001, F811
    """가입 연결만 끊은 사람(X7g): 기록은 그대로, 30일 뒤 가입 수단 값만 비운다(동의 문구 v4.8 ⓪)"""
    from dana.erase import purge
    from dana.models import AccountIdentity

    phone, _me = _patient(idn)
    linked = _call(phone, "POST", "/v1/identity/google", {"id_token": tok("sub-1")})
    assert linked.status_code == 200, linked.text
    assert _call(phone, "DELETE", "/v1/identity/google").status_code == 200
    now = datetime.now(UTC)
    for days, gone in ((29, False), (31, True)):
        with _db() as s:
            assert purge(s, now + timedelta(days=days)) == 0
            s.commit()
            row = s.scalars(sa.select(AccountIdentity)).one()
            assert row.subject_hash.startswith("erased:") is gone and (row.email_hint is None) is gone
    assert phone.c.get("/v1/me", headers=phone.h).status_code == 200
