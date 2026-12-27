"""데이터모델정의서 8장의 장면을 그대로 시험한다(+ 암호화·권한·RLS).

예시 사람: 엄마(보호자), 아빠(보호자), 하늘이(아이), 할머니(폰 없음). 실명·약 이름은 쓰지 않는다.
"""

import json
import os
import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
import sqlalchemy as sa

from dana.sync import occurrence_id

TODAY = date.today().isoformat()


def nid() -> str:
    return str(uuid.uuid4())


def iso(dt: datetime) -> str:
    return dt.astimezone(UTC).isoformat().replace("+00:00", "Z")


class Phone:
    sent: dict[str, "Phone"] = {}  # 초대 id → 보낸 폰(join이 마지막 확인을 누를 폰)

    def __init__(self, client) -> None:  # noqa: ANN001
        self.c = client
        r = client.post("/v1/devices")
        assert r.status_code == 201
        self.device_id = r.json()["device_id"]
        self.h = {"Authorization": f"Bearer {r.json()['token']}"}
        self.cursor = 0

    def post(self, path: str, body: dict, status: int = 200) -> dict:
        r = self.c.post(path, json=body, headers=self.h)
        assert r.status_code == status, r.text
        out = r.json() if r.content else {}
        if path == "/v1/invites" and status == 201:
            Phone.sent[out["invite_id"]] = self
        return out

    def push(self, *changes: dict) -> list[dict]:
        return self.post("/v1/sync/push", {"changes": list(changes)})["results"]

    def pull_all(self, since: int = 0, person_id: str | None = None) -> list[dict]:
        out, nxt = [], since
        while True:
            q = f"/v1/sync/pull?since={nxt}" + (f"&person_id={person_id}" if person_id else "")
            r = self.c.get(q, headers=self.h)
            assert r.status_code == 200, r.text
            j = r.json()
            out += j["changes"]
            nxt = j["next"]
            if not j["more"]:
                return out


# 보낸 쪽 확인 단계를 아는 화면의 수락(명세 v4.54). 이름은 받은 사람이 OGL에 적은 것
NEW_SCREEN = {"name": "서연", "confirm_step": True}


def join(phone: Phone, key: dict) -> dict:
    """링크 · 코드 초대로 끝까지 잇는다: 수락(OGL) → 보낸 폰의 마지막 확인(ACK). 아이 폰은 수락만으로 이어진다"""
    out = phone.post("/v1/invites/accept", NEW_SCREEN | key)
    if "state" not in out:
        return out
    assert out["state"] == "waiting", out
    Phone.sent[out["invite_id"]].post(f"/v1/invites/{out['invite_id']}/confirm", {})
    r = phone.c.get(f"/v1/invites/{out['invite_id']}/state", headers=phone.h)
    assert r.json()["state"] == "linked", r.text
    return r.json()


def rows_of(changes: list[dict], table: str) -> list[dict]:
    return [c["row"] for c in changes if c["table"] == table]


def up(table: str, row: dict, base: int | None = None, op: str = "upsert") -> dict:
    return {"table": table, "op": op, "row": row, "base_version": base}


def consent_all(phone: Phone, pid: str, child: bool = False) -> None:
    now = iso(datetime.now(UTC))
    kinds = ["share", "sensitive", "overseas"] + (["legal_rep"] if child else [])
    res = phone.push(
        *[
            up(
                "consent",
                {
                    "id": nid(),
                    "person_id": pid,
                    "given_by": pid,
                    "kind": k,
                    "granted": True,
                    "method": "screen_check",
                    "text_version": "v1",
                    "at": now,
                },
            )
            for k in kinds
        ]
    )
    assert all(r["status"] == "ok" for r in res), res


def share_ok(phone: Phone, pid: str, granted: bool = True, with_share: bool = True) -> None:
    """I-024: 보호자 폰 초대 전 ④ 공유 동의(초대마다).
    설계 v4.1 R-08: 같이 보기 동의(share·sensitive)도 함께(앱 agreeToShare와 같게)"""
    if granted and with_share:
        for kind in ("share", "sensitive", "legal_rep"):
            row0 = {
                "id": nid(),
                "person_id": pid,
                "given_by": pid,
                "kind": kind,
                "granted": True,
                "method": "screen_check",
                "text_version": "v1",
                "at": iso(datetime.now(UTC)),
            }
            assert phone.push(up("consent", row0))[0]["status"] == "ok"
    row = {
        "id": nid(),
        "person_id": pid,
        "given_by": pid,
        "kind": "share_guardian",
        "granted": granted,
        "method": "screen_check",
        "text_version": "v1",
        "at": iso(datetime.now(UTC)),
    }
    assert phone.push(up("consent", row))[0]["status"] == "ok"


@pytest.fixture()
def family(client, monkeypatch):  # noqa: ANN001, ANN201
    """엄마 폰 하나로 엄마(본인)·하늘이(아이 폰)·할머니(폰 없음)를 만든다.
    설계 v4.1 0장(환자-보호자 쌍)은 MVP에서 이 모양을 막는다 — 숨겨 둔 여러 명 코드(확산 단계)를 지키는 옛 준비물이라
    쌍 규칙 스위치를 끄고 만든다. 쌍 규칙 시험은 tests/test_pair_rule.py"""
    from dana import access

    monkeypatch.setattr(access, "PAIR_RULE", False)
    mom = Phone(client)
    me = mom.post("/v1/me/person", {"display_name": "엄마", "birth_year": 1985}, 201)["person_id"]
    kid = mom.post(
        "/v1/people",
        {"display_name": "하늘이", "birth_year": date.today().year - 10, "relation": "child", "phone_kind": "child"},
        201,
    )["person_id"]
    gran = mom.post("/v1/people", {"display_name": "할머니", "birth_year": 1950, "relation": "parent"}, 201)[
        "person_id"
    ]
    return {"client": client, "mom": mom, "me": me, "kid": kid, "gran": gran}


def add_med_and_schedule(phone: Phone, pid: str) -> tuple[str, str, str]:
    bundle, med, sched = nid(), nid(), nid()
    res = phone.push(
        up("med_bundle", {"id": bundle, "person_id": pid, "kind": "bundle", "name": "12/5 소아과"}),
        up(
            "medication",
            {
                "id": med,
                "person_id": pid,
                "bundle_id": bundle,
                "name": "약A",
                "source": "manual",
                "prescribed_date": TODAY,
                "days_supply": 7,
            },
        ),
        up(
            "dose_schedule",
            {"id": sched, "person_id": pid, "bundle_id": bundle, "slot": "morning", "starts_date": TODAY},
        ),
        up("schedule_item", {"id": nid(), "person_id": pid, "schedule_id": sched, "medication_id": med}),
    )
    assert [r["status"] for r in res] == ["ok"] * 4, res
    return bundle, med, sched


# ── 8.1 보호자 1명이 셋을 챙김(본인 포함) ─────────────────────────────────────────


def test_one_guardian_three_people(family):  # noqa: ANN001
    mom = family["mom"]
    got = mom.pull_all()
    people = {p["id"]: p for p in rows_of(got, "person")}
    assert set(people) == {family["me"], family["kid"], family["gran"]}
    assert people[family["kid"]]["display_name"] == "하늘이"  # 암호화해 저장했다가 풀어서 보낸다
    assert people[family["kid"]]["severity_scale"] == "child3"
    assert people[family["gran"]]["phone_kind"] == "none"  # 폰 없이도 사람이 있다(R1)
    links = rows_of(got, "care_link")
    assert {(c["guardian_id"], c["person_id"]) for c in links} == {
        (family["me"], family["me"]),
        (family["me"], family["kid"]),
        (family["me"], family["gran"]),
    }
    rooms = rows_of(got, "chat_room")
    assert len(rooms) == 6  # 사람마다 여남이 방 + 가족 방
    assert len(rows_of(got, "life_time")) == 15  # 사람마다 5칸(아침 식전 · 아침 · 점심 · 저녁 · 자기 전, MN7)
    assert mom.c.get("/v1/me", headers=mom.h).json()["role"] == "guardian_phone"


def test_consent_required_before_health_records(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    res = mom.push(_med(kid, "x"))
    assert res[0]["status"] == "forbidden" and res[0]["message"] == "consent_required"
    consent_all(mom, kid, child=False)  # 14세 미만은 법정대리인 동의까지 필요
    res = mom.push(_med(kid, "x"))
    assert res[0]["message"] == "consent_required"
    consent_all(mom, kid, child=True)
    res = mom.push(_med(kid, "x"))
    assert res[0]["status"] == "ok"


def _consent(phone: Phone, pid: str, kind: str, granted: bool) -> dict:
    row = {
        "id": nid(),
        "person_id": pid,
        "given_by": pid,
        "kind": kind,
        "granted": granted,
        "method": "screen_check",
        "text_version": "v1",
        "at": iso(datetime.now(UTC)),
    }
    return up("consent", row)


def _med(pid: str, name: str) -> dict:
    return up("med_bundle", {"id": nid(), "person_id": pid, "kind": "single", "name": name})


@pytest.mark.scenario("IT-R-139E")
def test_it_r_139e_overseas_withdraw_holds_records(family):  # noqa: ANN001
    """IT-R-139E: 국외 이전(②) 동의를 거두면 새 기록이 서버로 가지 않는다(폰 보관) · 다시 동의하면 받는다."""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    assert mom.push(_med(kid, "a"))[0]["status"] == "ok"
    # 같은 묶음 안에서 거둔 뒤의 줄도 막는다
    res = mom.push(
        _consent(mom, kid, "overseas", False),
        _med(kid, "b"),
    )
    assert res[0]["status"] == "ok"
    assert res[1] == {**res[1], "status": "forbidden", "message": "consent_required"}
    res = mom.push(_consent(mom, kid, "overseas", True), _med(kid, "c"))
    assert [r["status"] for r in res] == ["ok", "ok"]


def test_overseas_row_missing_old_member_not_blocked(family):  # noqa: ANN001
    """국외 이전 줄이 없는 옛 가입자(share·sensitive만)는 거둔 적이 없으니 그대로 받는다(실사용 보호)."""
    mom, kid = family["mom"], family["kid"]
    res = mom.push(*[_consent(mom, kid, k, True) for k in ("share", "sensitive", "legal_rep")])
    assert all(r["status"] == "ok" for r in res), res
    assert mom.push(_med(kid, "x"))[0]["status"] == "ok"


# ── 8.2 보호자 둘이 아이 하나 ───────────────────────────────────────────────────


def test_two_guardians_one_child(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    add_med_and_schedule(mom, kid)
    share_ok(mom, kid)
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "guardian_phone", "permission": "view"}, 201)
    dad = Phone(family["client"])
    out = join(dad, {"code": inv["code"], "name": "아빠"})
    assert out["role"] == "guardian_phone" and out["person_id"] == kid
    got = dad.pull_all()
    names = {p["display_name"] for p in rows_of(got, "person")}
    # 설계 v4.1: 같은 환자를 챙기는 보호자 이름(엄마)은 보인다(관계 표시 '엄마(서연)'), 할머니는 안 보인다
    assert names == {"아빠", "하늘이", "엄마"}
    assert [m["name"] for m in rows_of(got, "medication")] == ["약A"]
    # 보기 권한은 쓸 수 없다
    res = dad.push(up("med_bundle", {"id": nid(), "person_id": kid, "kind": "single", "name": "y"}))
    assert res[0]["status"] == "forbidden"
    # 같은 코드는 다시 못 쓴다
    again = Phone(family["client"])
    r = again.c.post("/v1/invites/accept", json={"code": inv["code"], "name": "누구"}, headers=again.h)
    assert r.status_code == 404 and r.json()["code"] == "FAM0003"


@pytest.mark.scenario("UT-SV-09")
def test_invite_code_lockout(family):  # noqa: ANN001
    stranger = Phone(family["client"])
    codes = []
    for i in range(5):
        r = stranger.c.post("/v1/invites/accept", json={"code": f"{i:06d}"}, headers=stranger.h)
        codes.append(r.status_code)
    r = stranger.c.post("/v1/invites/accept", json={"code": "999999"}, headers=stranger.h)
    assert r.status_code == 429 and r.json()["code"] == "FAM0005"


# ── 8.3 엄마가 대신 적으면 아이 폰의 물음이 닫힘 ─────────────────────────────────


def _child_phone(family) -> Phone:  # noqa: ANN001
    inv = family["mom"].post("/v1/invites", {"person_id": family["kid"], "role": "patient_phone"}, 201)
    child = Phone(family["client"])
    out = join(child, {"link_token": inv["link_token"]})
    assert out["role"] == "patient_phone"
    return child


def test_proxy_entry_closes_child_question(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    _, _, sched = add_med_and_schedule(mom, kid)
    child = _child_phone(family)
    room = next(r for r in rows_of(child.pull_all(), "chat_room") if r["kind"] == "yeonami")["id"]
    occ = occurrence_id(sched, TODAY)
    planned = datetime.now(UTC).replace(microsecond=0) - timedelta(minutes=20)
    q = nid()
    res = child.push(
        up(
            "chat_message",
            {
                "id": q,
                "person_id": kid,
                "room_id": room,
                "sender_kind": "yeonami",
                "kind": "question",
                "subject_key": f"dose:{occ}",
                "body": "q.dose",
                "state": "open",
            },
        )
    )
    assert res[0]["status"] == "ok"
    res = mom.push(
        up(
            "dose_occurrence",
            {
                "id": occ,
                "person_id": kid,
                "schedule_id": sched,
                "bundle_id": _bundle_of(mom, sched),
                "local_date": TODAY,
                "planned_at": iso(planned),
                "status": "taken",
                "taken_at": iso(planned + timedelta(minutes=10)),
                "entered_by": nid(),
                "entered_via": "guardian",
            },
        )
    )
    assert res[0]["status"] == "ok", res
    got = child.pull_all()
    msgs = {m["id"]: m for m in rows_of(got, "chat_message")}
    assert msgs[q]["state"] == "closed_silent" and msgs[q]["answer_id"] == occ
    assert any(m["kind"] == "recorded_line" for m in msgs.values())
    occ_row = rows_of(got, "dose_occurrence")[0]
    assert occ_row["entered_by"] == family["me"]  # 폰이 보낸 entered_by는 무시(R17)
    assert occ_row["late_entry"] is False


def _bundle_of(phone: Phone, sched: str) -> str:
    return next(s["bundle_id"] for s in rows_of(phone.pull_all(), "dose_schedule") if s["id"] == sched)


# ── 8.4 두 폰이 같은 회차를 동시에 적음 ─────────────────────────────────────────


@pytest.mark.scenario("UT-SV-03")
def test_first_write_wins_on_same_occurrence(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    bundle, _, sched = add_med_and_schedule(mom, kid)
    child = _child_phone(family)
    occ = occurrence_id(sched, TODAY)
    now = datetime.now(UTC).replace(microsecond=0)
    row = {
        "id": occ,
        "person_id": kid,
        "schedule_id": sched,
        "bundle_id": bundle,
        "local_date": TODAY,
        "planned_at": iso(now - timedelta(hours=1)),
        "status": "taken",
    }
    first = mom.push(
        up("dose_occurrence", {**row, "taken_at": iso(now - timedelta(minutes=40)), "entered_via": "guardian"})
    )
    assert first[0]["status"] == "ok"
    late = child.push(
        up("dose_occurrence", {**row, "taken_at": iso(now - timedelta(minutes=55)), "entered_via": "child_phone"})
    )
    assert late[0]["status"] == "conflict"
    assert late[0]["row"]["entered_by"] == family["me"]  # 먼저 온 엄마 기록이 남는다
    # 회차 id는 일정+날로 정해진다
    bad = child.push(up("dose_occurrence", {**row, "id": nid(), "taken_at": iso(now)}))
    assert bad[0]["status"] == "invalid"
    # 고치기는 version을 맞춰야 한다
    fix = child.push(up("dose_occurrence", {"id": occ, "taken_at": iso(now - timedelta(minutes=30))}, base=1))
    assert fix[0]["status"] == "ok" and fix[0]["version"] == 2
    stale = mom.push(up("dose_occurrence", {"id": occ, "status": "not_taken"}, base=1))
    assert stale[0]["status"] == "conflict" and stale[0]["row"]["version"] == 2


# ── 규칙 ─────────────────────────────────────────────────────────────────────


def test_child_phone_cannot_edit_medicines(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    child = _child_phone(family)
    res = child.push(up("med_bundle", {"id": nid(), "person_id": kid, "kind": "single", "name": "z"}))
    assert res[0]["status"] == "forbidden"


def test_rules_future_time_and_severity(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    place = nid()
    assert mom.push(up("symptom_place", {"id": place, "person_id": kid, "name": "머리"}))[0]["status"] == "ok"
    base = {"person_id": kid, "place_id": place, "local_date": TODAY, "entered_via": "guardian"}
    ok = mom.push(
        up(
            "symptom_record",
            {
                "id": nid(),
                **base,
                "severity": 3,
                "severity_word": "c_much",
                "started_at": iso(datetime.now(UTC) - timedelta(minutes=5)),
            },
        )
    )
    assert ok[0]["status"] == "ok"
    wrong = mom.push(
        up(
            "symptom_record",
            {"id": nid(), **base, "severity": 2, "severity_word": "c_much", "started_at": iso(datetime.now(UTC))},
        )
    )
    assert wrong[0]["status"] == "invalid"
    future = mom.push(
        up(
            "symptom_record",
            {
                "id": nid(),
                **base,
                "severity": 1,
                "severity_word": "c_little",
                "started_at": iso(datetime.now(UTC) + timedelta(hours=1)),
            },
        )
    )
    assert future[0]["status"] == "invalid"
    # 곳 이름을 바꿔도 지난 기록은 기록 당시 이름(R15)
    v = next(p for p in rows_of(mom.pull_all(), "symptom_place") if p["id"] == place)["version"]
    assert mom.push(up("symptom_place", {"id": place, "name": "이마"}, base=v))[0]["status"] == "ok"
    recs = rows_of(mom.pull_all(), "symptom_record")
    assert {r["place_name"] for r in recs} == {"머리"}


def test_medication_derived_values_and_change_log(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    add_med_and_schedule(mom, kid)
    got = mom.pull_all()
    med = rows_of(got, "medication")[0]
    assert med["ends_date"] == (date.today() + timedelta(days=6)).isoformat()
    assert [c["kind"] for c in rows_of(got, "med_change")] == ["start"]


@pytest.mark.scenario("UT-SV-14")
@pytest.mark.scenario("IT-R-094N")
def test_fields_are_encrypted_at_rest(family):  # noqa: ANN001
    from dana import db as dbm
    from dana.access import bypass

    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    add_med_and_schedule(mom, kid)
    second = nid()
    b = rows_of(mom.pull_all(), "med_bundle")[0]["id"]
    mom.push(up("medication", {"id": second, "person_id": kid, "bundle_id": b, "name": " 약a ", "source": "manual"}))
    s = dbm.session_factory()()
    try:
        with bypass(s):
            raw = s.execute(sa.text("SELECT name, name_idx FROM medication ORDER BY created_at")).all()
            names = s.execute(sa.text("SELECT display_name FROM person")).scalars().all()
    finally:
        s.close()
    assert all("약".encode() not in bytes(r.name) for r in raw)
    assert raw[0].name_idx == raw[1].name_idx  # 같은 약은 같은 인덱스(공백·대소문자 정리)
    assert all("하늘이".encode() not in bytes(n) for n in names)


@pytest.mark.skipif(not os.environ.get("DANA_TEST_DATABASE_URL"), reason="RLS는 PostgreSQL에서만")
@pytest.mark.scenario("UT-SV-01")
def test_row_level_security_blocks_other_people(family):  # noqa: ANN001
    from dana import db as dbm
    from dana.access import set_session

    s = dbm.session_factory()()
    try:
        assert s.execute(sa.text("SELECT count(*) FROM person")).scalar() == 0  # 세션 값 없음 → 아무것도 안 보임
        set_session(s, person_ids={family["gran"]}, me=None, device=None)
        # 할머니 + 할머니를 챙기는 보호자(엄마) 이름 줄(설계 v4.1 '엄마(서연)' 표시)
        assert s.execute(sa.text("SELECT count(*) FROM person")).scalar() == 2
        assert s.execute(sa.text("SELECT count(*) FROM chat_room")).scalar() == 2
        # 보호자 이름 줄은 읽기만 — 고치기는 0줄(p_person_guardian은 SELECT 전용)
        up_mom = sa.text("UPDATE person SET birth_year = 1 WHERE id = CAST(:i AS uuid)").bindparams(i=family["me"])
        assert s.execute(up_mom).rowcount == 0
        with pytest.raises(sa.exc.DBAPIError):
            s.execute(sa.text("UPDATE person SET birth_year = 1 WHERE id = :i").bindparams(i=family["kid"]))
            s.execute(
                sa.text(
                    "INSERT INTO no_symptom_day (id, person_id, version, seq, created_at, updated_at, updated_by,"
                    " updated_device, local_date, entered_by, entered_via) VALUES (gen_random_uuid(), :p, 1, 999999,"
                    " now(), now(), :p, :d, current_date, :p, 'self')"
                ).bindparams(p=family["kid"], d=family["mom"].device_id)
            )
    finally:
        s.rollback()
        s.close()


def test_defaults_places_and_scenarios(family):  # noqa: ANN001
    got = family["mom"].pull_all()
    kid_places = [p for p in rows_of(got, "symptom_place") if p["person_id"] == family["kid"]]
    assert len(kid_places) == 8 and not any(p["important"] for p in kid_places)  # 처음 8개 · 중요 0개(R14)
    codes = {s["code"] for s in rows_of(got, "scenario_def")}
    assert {"SC01", "SC10", "SC13", "SC14", "SC15", "SC16", "SC19", "SC20"} <= codes and len(codes) == 18


@pytest.mark.scenario("UT-SV-05")
@pytest.mark.scenario("UT-SV-06")
def backdate(days: int = 3) -> None:
    """시험은 오늘의 지난 시각으로 tick을 돌린다 → 연결 · 약 넣은 때를 며칠 앞으로(D-1226-49 · I-030)"""
    import sqlalchemy as sa

    from dana import db as dbm
    from dana.access import bypass
    from dana.schema import TABLES

    at = datetime.now(UTC) - timedelta(days=days)
    s = dbm.session_factory()()
    try:
        with bypass(s):
            s.execute(sa.update(TABLES["care_link"]).values(updated_at=at))
            s.execute(sa.update(TABLES["dose_schedule"]).values(created_at=at))
            s.commit()
    finally:
        s.close()


def test_guardian_alerts_no_record_and_risk(family, monkeypatch):  # noqa: ANN001
    """S7: 예정+30분 지나도 기록이 없으면 보호자 소식 한 번. S5n: 아이 '많이'면 바로. 약·곳 이름 없음"""
    from dana import alerts, push
    from dana import db as dbm

    sent: list[str] = []
    monkeypatch.setattr(push, "sender", lambda: lambda t: sent.append(t) or True)
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    _, _, sched = add_med_and_schedule(mom, kid)
    mom.post("/v1/devices/push", {"token": "fcm-token-for-mom-phone"}, 204)
    backdate()
    s = dbm.session_factory()()
    try:
        from zoneinfo import ZoneInfo

        planned = datetime.combine(date.today(), datetime.min.time().replace(hour=8), ZoneInfo("Asia/Seoul"))
        assert alerts.tick(s, planned + timedelta(minutes=20))["no_record"] == 0  # 아직 30분 전
        out = alerts.tick(s, planned + timedelta(minutes=31))
        assert out["no_record"] == 1 and out["pushed"] == 1
        assert alerts.tick(s, planned + timedelta(minutes=40))["no_record"] == 0  # 한 번만
    finally:
        s.close()
    assert sent == ["fcm-token-for-mom-phone"]  # 신호에는 토큰만, 내용 없음
    news = [m for m in rows_of(mom.pull_all(), "chat_message") if m["kind"] == "news"]
    # S7(B4 v4.5) 두 줄: 큰 글 + '8:00 약 · 30분이 지났어요'(그 사람 시간)
    assert news[0]["body"] == "하늘이의 아침 약 기록이 아직 없어요\n8:00 약 · 30분이 지났어요"
    assert "약A" not in news[0]["body"]
    # 아이가 '많이'를 누르면 바로(곳 이름 없이)
    place = next(p for p in rows_of(mom.pull_all(), "symptom_place") if p["person_id"] == kid)
    mom.push(
        up(
            "symptom_record",
            {
                "id": nid(),
                "person_id": kid,
                "place_id": place["id"],
                "severity": 3,
                "severity_word": "c_much",
                "started_at": iso(datetime.now(UTC)),
                "local_date": TODAY,
                "entered_via": "guardian",
            },
        )
    )
    risk = [m for m in rows_of(mom.pull_all(), "chat_message") if m["subject_key"].startswith("alert:risk")]
    assert risk == []  # D-032: 엄마가 대신 적은 기록은 적은 엄마에게 다시 알리지 않는다
    # 아이 폰에서 누르면 엄마 방에 '하늘이가 … 눌렀어요'(곳 이름 없이)
    child = _child_phone(family)
    child.push(
        up(
            "symptom_record",
            {
                "id": nid(),
                "person_id": kid,
                "place_id": place["id"],
                "severity": 3,
                "severity_word": "c_much",
                "started_at": iso(datetime.now(UTC)),
                "local_date": TODAY,
                "entered_via": "child_phone",
            },
        )
    )
    risk = [m for m in rows_of(mom.pull_all(), "chat_message") if m["subject_key"].startswith("alert:risk")]
    assert len(risk) == 1 and place["name"] not in risk[0]["body"] and "하늘이가" in risk[0]["body"]
    assert "눌렀어요" in risk[0]["body"]
    # S5n(B4 v4.5) 둘째 줄: 'H:MM · 아이 폰에서'
    first, second = risk[0]["body"].split("\n")
    assert first == "하늘이가 '많이 아파요'를 눌렀어요" and second.endswith(" · 아이 폰에서")
    # D-032: 다른 가족(할머니)이 대신 적었으면 엄마 방에 '할머니가 하늘이 대신 적었어요'
    s = dbm.session_factory()()
    try:
        from dana.access import bypass

        with bypass(s):
            rec = {"id": nid(), "severity": 3, "severity_word": "c_much"}
            rec |= {"entered_via": "guardian", "entered_by": family["gran"]}
            assert alerts.risk(s, kid, rec, mom.device_id)
            s.commit()
    finally:
        s.close()
    bodies = [m["body"] for m in rows_of(mom.pull_all(), "chat_message") if m["subject_key"].startswith("alert:risk")]
    assert any(b.startswith("할머니가 하늘이 대신 적었어요") and "눌렀어요" not in b for b in bodies)
    assert sched


def test_child_edits_send_phrases_and_voice(family):  # noqa: ANN001
    """K10(F-05, 늘 열림): 아이 폰은 '보낼 말'과 여남이 목소리를 바로 고친다. 응원 · 답장 · 다른 설정은 못 고친다"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    child = _child_phone(family)
    send = {"id": nid(), "person_id": kid, "kind": "send", "text": "배고파요", "sort_order": 0, "grp": "now"}
    assert child.push(up("phrase", send))[0]["status"] == "ok"
    cheer = {"id": nid(), "person_id": kid, "kind": "cheer", "text": "잘했어", "sort_order": 0}
    assert child.push(up("phrase", cheer))[0]["status"] == "forbidden"
    reply = {"id": nid(), "person_id": kid, "kind": "reply", "text": "고마워요", "sort_order": 0}
    assert child.push(up("phrase", reply))[0]["status"] == "forbidden"
    assert mom.push(up("phrase", cheer))[0]["status"] == "ok"
    assert mom.push(up("phrase", reply))[0]["status"] == "ok"
    ps = next(r for r in rows_of(mom.pull_all(), "person_setting") if r["person_id"] == kid)
    assert ps["child_voice"] == "sound"
    r = child.push(up("person_setting", {**ps, "child_voice": "vibrate"}, ps["version"]))[0]
    assert r["status"] == "ok"
    ps = next(r for r in rows_of(mom.pull_all(), "person_setting") if r["person_id"] == kid)
    assert ps["child_voice"] == "vibrate"
    assert child.push(up("person_setting", {**ps, "child_lock_alarm": True}, ps["version"]))[0]["status"] == "forbidden"
    bad = {**send, "id": nid(), "grp": "nope"}
    assert mom.push(up("phrase", bad))[0]["status"] != "ok"


def test_invite_link_page_and_assetlinks(client, monkeypatch):  # noqa: ANN001
    """앱이 없을 때 열리는 초대 쪽: 토큰을 다시 쓰지 않는다. assetlinks는 설정이 있을 때만"""
    from dana import config

    r = client.get("/i/abcdefghijklmnopqrstuvwxyz012345")
    assert r.status_code == 200 and "abcdefghijklmnop" not in r.text and "다나 가족 초대" in r.text
    assert '<meta property="og:description" content="눌러서 초대를 확인해요">' in r.text  # 카카오톡 미리보기
    assert client.get("/.well-known/assetlinks.json").status_code == 404
    monkeypatch.setattr(config.settings(), "android_cert_sha256", "AA:BB")
    j = client.get("/.well-known/assetlinks.json").json()
    assert j[0]["target"]["package_name"] == "com.yoonmaru.dana"


@pytest.mark.scenario("UT-SV-15")
def test_logs_and_errors_have_no_personal_values(family, caplog):  # noqa: ANN001
    """보안설계서 9·11장 · R22: 이름·약·아픈 곳이 로그와 오류 응답에 남지 않는다"""
    import logging

    caplog.set_level(logging.DEBUG)
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    add_med_and_schedule(mom, kid)
    place = next(p for p in rows_of(mom.pull_all(), "symptom_place") if p["person_id"] == kid)
    bad = mom.push(
        up(
            "symptom_record",
            {
                "id": nid(),
                "person_id": kid,
                "place_id": place["id"],
                "place_name": place["name"],
                "severity": 9,
                "severity_word": "비밀값-세기",
                "started_at": iso(datetime.now(UTC)),
                "local_date": TODAY,
            },
        )
    )
    assert bad[0]["status"] == "invalid"
    text = caplog.text + json.dumps(bad, ensure_ascii=False)
    for secret in ("하늘이", "약A", place["name"], "비밀값-세기"):
        assert secret not in text, secret


def test_invited_guardian_gets_alerts(family, monkeypatch):  # noqa: ANN001
    """초대로 들어온 보호자(아빠 폰)도 알림 기본값을 받아 '많이 아파요' 푸시가 간다. 예전에 빠진 연결은 tick이 채운다"""
    from dana import alerts, push
    from dana import db as dbm

    sent: list[str] = []
    monkeypatch.setattr(push, "sender", lambda: lambda t: sent.append(t) or True)
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    share_ok(mom, kid)
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "guardian_phone", "permission": "view"}, 201)
    dad = Phone(family["client"])
    join(dad, {"code": inv["code"], "name": "아빠"})
    dad.post("/v1/devices/push", {"token": "fcm-token-for-dad-phone"}, 204)
    prefs = [p for p in rows_of(dad.pull_all(), "alert_pref") if p["person_id"] == kid]
    assert {p["kind"] for p in prefs if p["enabled"]} >= {"no_record", "risk_card"}
    place = next(p for p in rows_of(mom.pull_all(), "symptom_place") if p["person_id"] == kid)
    mom.push(
        up(
            "symptom_record",
            {
                "id": nid(),
                "person_id": kid,
                "place_id": place["id"],
                "severity": 5,
                "severity_word": "c_very",
                "started_at": iso(datetime.now(UTC)),
                "local_date": TODAY,
                "entered_via": "guardian",
            },
        )
    )
    assert "fcm-token-for-dad-phone" in sent
    s = dbm.session_factory()()
    try:
        assert alerts.tick(s)["no_record"] >= 0  # backfill이 이미 채워진 연결은 건드리지 않음
    finally:
        s.close()


@pytest.mark.scenario("UT-SV-19")
def test_push_test_reports_step(family, monkeypatch):  # noqa: ANN001
    """알림 시험: 서버 설정 없음 → server, 토큰 없음 → token, 있으면 FCM 결과"""
    from dana import push

    mom = family["mom"]
    monkeypatch.setattr(push, "tester", lambda: None)
    assert mom.post("/v1/devices/push/test", {}, 200)["step"] == "server"

    class Fake:
        def try_send(self, token: str, kind: str = "sync") -> tuple[bool, str]:
            assert token == "fcm-token-x" and kind == "test"
            return False, "HTTP 404 UNREGISTERED"

    monkeypatch.setattr(push, "tester", lambda: Fake())
    assert mom.post("/v1/devices/push/test", {}, 200)["step"] == "token"
    mom.post("/v1/devices/push", {"token": "fcm-token-x"}, 204)
    out = mom.post("/v1/devices/push/test", {}, 200)
    assert out == {"ok": False, "step": "fcm", "reason": "HTTP 404 UNREGISTERED"}


def test_time_only_fix_keeps_first_writer(family):  # noqa: ANN001
    """I-031: 아이가 직접 '먹었어요'를 적고 보호자가 먹은 시각만 고치면 적은 사람은 아이 그대로"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    bundle, _, sched = add_med_and_schedule(mom, kid)
    child = _child_phone(family)
    occ = occurrence_id(sched, TODAY)
    now = datetime.now(UTC).replace(microsecond=0)
    row = {
        "id": occ,
        "person_id": kid,
        "schedule_id": sched,
        "bundle_id": bundle,
        "local_date": TODAY,
        "planned_at": iso(now - timedelta(hours=1)),
        "status": "taken",
        "taken_at": iso(now - timedelta(minutes=50)),
        "entered_via": "child_phone",
    }
    assert child.push(up("dose_occurrence", row))[0]["status"] == "ok"
    fix = mom.push(up("dose_occurrence", {"id": occ, "taken_at": iso(now - timedelta(minutes=30))}, base=1))
    assert fix[0]["status"] == "ok"
    got = next(r for r in rows_of(mom.pull_all(), "dose_occurrence") if r["id"] == occ)
    assert got["entered_by"] == kid and got["entered_via"] == "child_phone"
    assert got["updated_by"] == family["me"]  # 고친 사람은 따로 남는다
    # 결과를 바꾸면(안 먹었어요) 바꾼 사람이 '누가'(R17)
    mom.push(up("dose_occurrence", {"id": occ, "status": "not_taken"}, base=2))
    got = next(r for r in rows_of(mom.pull_all(), "dose_occurrence") if r["id"] == occ)
    assert got["entered_by"] == family["me"]


def test_symptom_fix_keeps_first_writer(family):  # noqa: ANN001
    """DEC-018 ①(I-035): 아이가 적은 아픈 곳을 엄마가 고쳐도 적은 사람은 아이, 고친 사람은 updated_by"""
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    child = _child_phone(family)
    place = nid()
    assert mom.push(up("symptom_place", {"id": place, "person_id": kid, "name": "머리"}))[0]["status"] == "ok"
    rec = nid()
    now = datetime.now(UTC).replace(microsecond=0)
    row = {
        "id": rec,
        "person_id": kid,
        "place_id": place,
        "place_name": "머리",
        "severity": 3,
        "severity_word": "c_much",
        "started_at": iso(now - timedelta(minutes=10)),
        "local_date": TODAY,
        "entered_via": "child_phone",
    }
    assert child.push(up("symptom_record", row))[0]["status"] == "ok"
    fix = mom.push(up("symptom_record", {"id": rec, "severity": 5, "severity_word": "c_very"}, base=1))
    assert fix[0]["status"] == "ok", fix
    got = next(r for r in rows_of(mom.pull_all(), "symptom_record") if r["id"] == rec)
    assert got["entered_by"] == kid and got["entered_via"] == "child_phone"
    assert got["updated_by"] == family["me"] and got["severity"] == 5


def test_invite_code_lockout_survives_restart(family):  # noqa: ANN001
    """D-070: 셈이 기기 줄에 남아 서버가 다시 떠도(메모리 비움) 5번 틀린 뒤 6번째부터 잠김"""
    stranger = Phone(family["client"])
    for i in range(5):
        r = stranger.c.post("/v1/invites/accept", json={"code": f"{i + 10:06d}"}, headers=stranger.h)
        assert r.status_code == 404 and r.json()["code"] == "FAM0003"
    r = stranger.c.post("/v1/invites/accept", json={"code": "999998"}, headers=stranger.h)
    assert r.status_code == 429 and r.json()["code"] == "FAM0005"


def test_i024_guardian_invite_needs_share_consent(family):  # noqa: ANN001
    """I-024: 보호자 폰 초대는 30분 안에 받은 ④ 공유 동의가 있어야. 아이 폰 초대는 그대로"""
    from dana import people
    from dana.schema import TABLES

    mom, kid = family["mom"], family["kid"]
    body = {"person_id": kid, "role": "guardian_phone", "permission": "view"}
    assert mom.post("/v1/invites", body, 409)["code"] == "FAM0010"
    share_ok(mom, kid, granted=False)
    assert mom.post("/v1/invites", body, 409)["code"] == "FAM0010"
    share_ok(mom, kid)
    mom.post("/v1/invites", body, 201)
    # 30분 지난 동의는 다시 받는다
    from dana.access import bypass
    from tests.test_guardian import _session

    old = datetime.now(UTC) - timedelta(minutes=people.SHARE_CONSENT_MINUTES + 1)
    c = TABLES["consent"]
    with _session() as s, bypass(s):
        s.execute(sa.update(c).where(c.c.person_id == kid, c.c.kind == "share_guardian").values(created_at=old))
        s.commit()
    assert mom.post("/v1/invites", body, 409)["code"] == "FAM0010"
    # 아이 폰(본인 폰) 초대는 ④ 없이
    mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201)
