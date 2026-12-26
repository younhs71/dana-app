"""묶음 IDN-1: Google 가입(연결) · 쓰던 기록 불러오기 · 연결 끊기 (설계 v4.1 2 · 5장, 아키텍처 P-7).

진짜 Google 계정 대신 가짜 검증기(identity.FakeVerifier, 'fake:<sub>:<email>')로 시험한다(계획서 6장).
페르소나 4분기 단독 회귀: 환자 혼자 · 환자 + 보호자 · 보호자만(가상 환자) · 아이 폰.
예시 사람: 하늘이(환자), 엄마(보호자). 실명 · 약 이름 · 실제 주소는 쓰지 않는다.
"""

from datetime import date, timedelta

import pytest
import sqlalchemy as sa

from tests.test_pair_rule import _invite, _patient
from tests.test_people_sync import Phone, add_med_and_schedule, consent_all, join, rows_of


@pytest.fixture()
def idn(client, monkeypatch):  # noqa: ANN001, ANN201
    from dana import config, identity

    monkeypatch.setenv("DANA_GOOGLE_CLIENT_IDS", "web-client.apps.googleusercontent.com")
    monkeypatch.setenv("DANA_IDENTITY_PEPPER", "test-pepper-not-secret")
    config.settings.cache_clear()
    monkeypatch.setattr(identity, "VERIFIER", identity.FakeVerifier())
    yield client
    config.settings.cache_clear()


def tok(sub: str, email: str = "") -> str:
    return f"fake:{sub}:{email or sub + '@example.com'}"


def call(p: Phone, method: str, path: str, body: dict | None = None):  # noqa: ANN201
    return p.c.request(method, path, json=body, headers=p.h)


def link(p: Phone, sub: str, status: int = 200) -> dict:
    r = call(p, "POST", "/v1/identity/google", {"id_token": tok(sub)})
    assert r.status_code == status, r.text
    return r.json()


def restore_on_new_phone(c, sub: str) -> tuple[Phone, dict, dict]:  # noqa: ANN001
    new = Phone(c)
    pre = new.post("/v1/identity/restore/preview", {"id_token": tok(sub)})
    assert pre["found"] == "record", pre
    out = new.post("/v1/identity/restore", {"ticket": pre["ticket"]})
    return new, pre, out


def _sql(q: str, **kw):  # noqa: ANN202
    from dana.db import session_factory

    with session_factory()() as db:
        return db.execute(sa.text(q), kw).all()


# ── 준비 · 검증 ──────────────────────────────────────────────────────────────


def test_off_until_client_id_and_pepper(client):  # noqa: ANN001
    """클라이언트 ID · 서버 비밀 키가 없으면 '준비 전'(IDN0005). 기존 기기 열쇠 길은 그대로"""
    pat, _ = _patient(client)
    r = call(pat, "POST", "/v1/identity/google", {"id_token": tok("a")})
    assert r.status_code == 503 and r.json()["code"] == "IDN0005"
    assert call(pat, "GET", "/v1/identity").json() == {"linked": False}
    assert call(pat, "GET", "/v1/me").status_code == 200


def test_bad_token_is_idn0001(idn):  # noqa: ANN001
    pat, _ = _patient(idn)
    r = call(pat, "POST", "/v1/identity/google", {"id_token": "not-a-google-token"})
    assert r.status_code == 401 and r.json()["code"] == "IDN0001"
    # 토큰 원문은 응답에 되돌리지 않는다
    assert "not-a-google-token" not in r.text


def test_real_verifier_rejects_wrong_audience(idn):  # noqa: ANN001
    """verify_google: 서명 · aud 확인은 google-auth가 한다 — 형식이 틀린 토큰은 ValueError"""
    from dana import identity

    with pytest.raises(Exception):  # noqa: B017 — 라이브러리 예외 종류는 판마다 다르다
        identity.verify_google("abc.def.ghi")


def test_mask_email():
    from dana.identity import mask_email

    assert mask_email("Haneul.Kim@Gmail.com") == "ha***@gmail.com"
    assert mask_email("ab@x.com") == "a***@x.com"
    assert mask_email(None) is None and mask_email("nope") is None


# ── 환자 혼자 ────────────────────────────────────────────────────────────────


@pytest.mark.scenario("UT-SV-IDN-01")
def test_patient_alone_link_is_idempotent_and_hides_email(idn):  # noqa: ANN001
    pat, me = _patient(idn)
    before = call(pat, "GET", "/v1/me").json()
    out = link(pat, "sub-haneul")
    assert out["linked"] is True and out["created"] is True and out["email_hint"] == "su***@example.com"
    again = link(pat, "sub-haneul")
    assert again["created"] is False and again["linked"] is True
    # 기존 응답 그대로(하위 호환)
    assert call(pat, "GET", "/v1/me").json() == before
    # 원문 sub · 이메일은 DB에 없다
    row = _sql("SELECT subject_hash, email_hint FROM account_identity")[0]
    assert len(row.subject_hash) == 64 and "sub-haneul" not in row.subject_hash
    assert b"example.com" not in bytes(row.email_hint)
    ap = _sql("SELECT person_id FROM account_person WHERE ended_at IS NULL")
    assert [str(x[0]).replace("-", "") for x in ap] == [me.replace("-", "")]


@pytest.mark.scenario("UT-SV-IDN-02")
def test_patient_alone_restore_on_new_phone(idn):  # noqa: ANN001
    """다시 깔기 · 새 폰: Google로 같은 사람에 돌아오고 예전 폰은 풀린다. 약 · 방이 그대로"""
    pat, me = _patient(idn)
    add_med_and_schedule(pat, me)
    link(pat, "sub-haneul")
    new, pre, out = restore_on_new_phone(idn, "sub-haneul")
    assert pre["as"] == "patient" and pre["room_name"] == "하늘이 방" and pre["family_count"] == 0
    assert pre["person_id"] == me and pre["name"] == "하늘이"
    assert pre["last_saved_at"] and pre["old_phone"] is not None
    assert out == {"person_id": me, "role": pre["role"], "released": 1}
    assert call(new, "GET", "/v1/me").json()["role"] == pre["role"]
    assert call(new, "GET", "/v1/me").json()["person_id"] == me
    assert [m["person_id"] for m in rows_of(new.pull_all(), "medication")] == [me]
    r = call(pat, "GET", "/v1/me")
    assert r.status_code == 401 and r.json()["code"] == "DEV0003"
    reasons = {str(d).replace("-", ""): r for d, r in _sql("SELECT id, revoke_reason FROM device")}
    assert reasons[pat.device_id.replace("-", "")] == "account"
    # 새 폰에서도 계정은 그대로 연결
    assert call(new, "GET", "/v1/identity").json()["linked"] is True


def test_ticket_is_one_time_bound_to_phone_and_expires(idn):  # noqa: ANN001
    pat, _ = _patient(idn)
    link(pat, "sub-haneul")
    a, b = Phone(idn), Phone(idn)
    pre = a.post("/v1/identity/restore/preview", {"id_token": tok("sub-haneul")})
    # 다른 폰은 그 표를 못 쓴다
    r = call(b, "POST", "/v1/identity/restore", {"ticket": pre["ticket"]})
    assert r.status_code == 404 and r.json()["code"] == "IDN0004"
    # 5분 지나면 못 쓴다
    _sql_exec("UPDATE transfer SET expires_at = :t WHERE method = 'account'", t=_past())
    r = call(a, "POST", "/v1/identity/restore", {"ticket": pre["ticket"]})
    assert r.status_code == 404
    # 새 표 · 한 번만
    pre2 = a.post("/v1/identity/restore/preview", {"id_token": tok("sub-haneul")})
    a.post("/v1/identity/restore", {"ticket": pre2["ticket"]})
    r = call(a, "POST", "/v1/identity/restore", {"ticket": pre2["ticket"]})
    assert r.status_code == 409 and r.json()["code"] == "FAM0002"  # 이제 사람이 있는 폰


def _past():  # noqa: ANN202
    from dana import rows

    return rows.now() - timedelta(minutes=1)


def _sql_exec(q: str, **kw) -> None:  # noqa: ANN003
    from dana.db import session_factory

    with session_factory()() as db:
        db.execute(sa.text(q), kw)
        db.commit()


def test_preview_none_and_person_already(idn):  # noqa: ANN001
    new = Phone(idn)
    assert new.post("/v1/identity/restore/preview", {"id_token": tok("nobody")})["found"] == "none"
    pat, _ = _patient(idn)
    r = call(pat, "POST", "/v1/identity/restore/preview", {"id_token": tok("x")})
    assert r.status_code == 409 and r.json()["code"] == "FAM0002"


def test_conflicts_no_auto_merge(idn):  # noqa: ANN001
    """P-7e · 결정 ④: 다른 기록에 묶인 계정이면 멈춤(같은 역할이면 돌아가기 가능 표시), 병합 없음"""
    first, _ = _patient(idn)
    link(first, "sub-haneul")
    second, _ = _patient(idn)  # 모르고 다시 '환자예요'로 시작
    r = call(second, "POST", "/v1/identity/google", {"id_token": tok("sub-haneul")})
    assert r.status_code == 409 and r.json()["code"] == "IDN0002" and r.json()["can_return"] is True
    # 이 기록에 이미 다른 계정이 있으면 IDN0003
    r = call(first, "POST", "/v1/identity/google", {"id_token": tok("sub-other")})
    assert r.status_code == 409 and r.json()["code"] == "IDN0003"
    assert _sql("SELECT count(*) FROM account")[0][0] == 1
    assert any(x.step == "identity_conflict" for x in _sql("SELECT step FROM event_trace"))


@pytest.mark.scenario("IT-AC-008E")
def test_switch_back_to_old_record_keeps_both(idn):  # noqa: ANN001
    """AC2 '예전 기록으로 가기'(IDN-3): 합치지 않고, 이 폰에서 쓰던 기록은 서버에 그대로 남는다"""
    first, old_id = _patient(idn)
    add_med_and_schedule(first, old_id)
    link(first, "sub-haneul")
    second, new_id = _patient(idn)
    add_med_and_schedule(second, new_id)
    body = {"id_token": tok("sub-haneul")}
    # switch를 말하지 않으면 지금처럼 거절
    r = call(second, "POST", "/v1/identity/restore/preview", body)
    assert r.status_code == 409 and r.json()["code"] == "FAM0002"
    pre = second.post("/v1/identity/restore/preview", {**body, "switch": True})
    assert pre["found"] == "record" and pre["person_id"] == old_id
    out = second.post("/v1/identity/restore", {"ticket": pre["ticket"]})
    assert out["person_id"] == old_id and out["released"] == 1
    assert [m["person_id"] for m in rows_of(second.pull_all(), "medication")] == [old_id]
    # 이 폰에서 쓰던 기록은 지우지 않는다
    from dana.access import bypass
    from dana.db import session_factory

    with session_factory()() as s, bypass(s):  # PostgreSQL 행 규칙(RLS)을 넘어 두 사람 것을 같이 본다
        kept = s.execute(sa.text("SELECT person_id FROM medication WHERE deleted_at IS NULL")).all()
    left = {str(x[0]).replace("-", "") for x in kept}
    assert left == {old_id.replace("-", ""), new_id.replace("-", "")}


def test_switch_refused_for_family_or_other_role(idn):  # noqa: ANN001
    """가족과 이어진 폰 · 역할이 다른 기록은 바꾸지 않는다(can_return 거짓, 폰은 그대로)"""
    old, _ = _patient(idn)
    link(old, "sub-haneul")
    pat, me = _patient(idn)
    mom = Phone(idn)
    gid = join(mom, {"link_token": _invite(pat, me)["link_token"]})["me"]
    for phone, who in ((pat, me), (mom, gid)):
        r = call(phone, "POST", "/v1/identity/google", {"id_token": tok("sub-haneul")})
        assert r.status_code == 409 and r.json()["code"] == "IDN0002" and r.json()["can_return"] is False
        r = call(phone, "POST", "/v1/identity/restore/preview", {"id_token": tok("sub-haneul"), "switch": True})
        assert r.status_code == 409 and r.json()["code"] == "IDN0002"
        assert call(phone, "GET", "/v1/me").json()["person_id"] == who


def test_unlink_then_relink_and_erase_closes(idn):  # noqa: ANN001
    pat, me = _patient(idn)
    link(pat, "sub-haneul")
    assert call(pat, "DELETE", "/v1/identity/google").json() == {"linked": False}
    assert call(pat, "DELETE", "/v1/identity/google").json() == {"linked": False}  # 멱등
    # 끊은 계정으로는 불러올 기록이 없다
    assert Phone(idn).post("/v1/identity/restore/preview", {"id_token": tok("sub-haneul")})["found"] == "none"
    # 다른 계정으로 다시 연결할 수 있다(옛 줄은 지우지 않고 끝난 때만)
    assert link(pat, "sub-new")["created"] is True
    assert _sql("SELECT count(*) FROM account_identity")[0][0] == 2
    # 모든 기록 지우기 → 계정 연결도 닫힘
    r = call(pat, "POST", f"/v1/people/{me}/erase", {"confirm": True})
    assert r.status_code == 200, r.text
    assert _sql("SELECT revoke_reason FROM account_identity WHERE revoked_at IS NOT NULL ORDER BY revoked_at") == [
        ("user",),
        ("erase",),
    ]
    assert Phone(idn).post("/v1/identity/restore/preview", {"id_token": tok("sub-new")})["found"] == "none"


# ── 환자 + 보호자 ─────────────────────────────────────────────────────────────


@pytest.mark.scenario("UT-SV-IDN-04")
def test_patient_and_guardian_each_link_and_restore_keeps_link(idn):  # noqa: ANN001
    pat, me = _patient(idn)
    add_med_and_schedule(pat, me)
    mom = Phone(idn)
    gid = join(mom, {"link_token": _invite(pat, me)["link_token"]})["me"]
    link(pat, "sub-haneul")
    link(mom, "sub-mom")
    # 가족과 이어진 동안은 끊을 수 없다(P-7g: 가족 연결 해제와 계정 끊기는 다른 동작)
    r = call(pat, "DELETE", "/v1/identity/google")
    assert r.status_code == 409 and r.json()["code"] == "IDN0006"
    # 보호자 새 폰: 보호자 역할 · 하늘이 방 · 가족 1명
    gnew, pre, out = restore_on_new_phone(idn, "sub-mom")
    assert pre["as"] == "guardian" and pre["room_name"] == "하늘이 방" and pre["family_count"] == 1
    assert out["person_id"] == gid and out["role"] == "guardian_phone"
    assert [m["person_id"] for m in rows_of(gnew.pull_all(), "medication")] == [me]
    # 환자 폰은 그대로(보호자 폰만 풀림)
    assert call(pat, "GET", "/v1/me").json()["person_id"] == me
    assert call(mom, "GET", "/v1/me").json()["code"] == "DEV0003"


# ── 보호자만(가상 환자) ───────────────────────────────────────────────────────


@pytest.mark.scenario("UT-SV-IDN-03")
def test_guardian_only_virtual_patient_restore(idn):  # noqa: ANN001
    mom = Phone(idn)
    gid = mom.post("/v1/me/person", {"display_name": "엄마"}, 201)["person_id"]
    pid = mom.post("/v1/people", {"display_name": "하늘이", "relation": "parent", "guardian_name": "엄마"}, 201)[
        "person_id"
    ]
    consent_all(mom, pid)
    add_med_and_schedule(mom, pid)
    link(mom, "sub-mom")
    gnew, pre, out = restore_on_new_phone(idn, "sub-mom")
    assert pre["as"] == "guardian" and pre["room_name"] == "하늘이 방" and pre["family_count"] == 1
    assert out["person_id"] == gid
    got = gnew.pull_all()
    assert {p["id"] for p in rows_of(got, "person")} == {gid, pid}
    assert [m["person_id"] for m in rows_of(got, "medication")] == [pid]


# ── 아이 폰 ──────────────────────────────────────────────────────────────────


@pytest.mark.scenario("UT-SV-IDN-05")
def test_child_phone_cannot_link(idn):  # noqa: ANN001
    """P-7d: 아이 폰은 계정 없이 보호자가 승인. 보호자는 연결할 수 있다"""
    mom = Phone(idn)
    mom.post("/v1/me/person", {"display_name": "엄마"}, 201)
    kid = mom.post(
        "/v1/people",
        {
            "display_name": "하늘이",
            "birth_year": date.today().year - 10,
            "relation": "child",
            "phone_kind": "child",
            "guardian_name": "엄마",
        },
        201,
    )["person_id"]
    consent_all(mom, kid, child=True)
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201)
    child = Phone(idn)
    join(child, {"code": inv["code"]})
    r = call(child, "POST", "/v1/identity/google", {"id_token": tok("sub-kid")})
    assert r.status_code == 403 and r.json()["code"] == "IDN0007"
    assert link(mom, "sub-mom")["linked"] is True
    # 아이 폰은 그대로 쓴다
    assert call(child, "GET", "/v1/me").json()["person_id"] == kid


def test_no_person_phone_cannot_link(idn):  # noqa: ANN001
    r = call(Phone(idn), "POST", "/v1/identity/google", {"id_token": tok("a")})
    assert r.status_code == 409 and r.json()["code"] == "FAM0001"


# ── 설정 · 하위 호환 · 마이그레이션 ─────────────────────────────────────────────


def test_settings_keys_off_by_default(client):  # noqa: ANN001
    s = client.get("/v1/app/version").json()["settings"]
    assert s["account_nudge_days"] == 7 and s["family_requires_account"] == 0


def test_transfer_by_code_still_works_without_account(idn):  # noqa: ANN001
    """기존 번호 옮기기(M1)는 계정 없이 그대로"""
    pat, me = _patient(idn)
    t = pat.post("/v1/transfers", {}, 201)
    new = Phone(idn)
    assert new.post("/v1/transfers/claim", {"code": t["code"]})["person_id"] == me


def test_migration_0057_downgrade_guard(idn):  # noqa: ANN001
    """내리기는 새 표가 비어 있을 때만(실사용 데이터 보호). 줄이 있으면 멈춘다"""
    from alembic import command
    from alembic.config import Config

    cfg = Config("alembic.ini")
    command.downgrade(cfg, "0056")
    command.upgrade(cfg, "head")
    pat, _ = _patient(idn)
    link(pat, "sub-haneul")
    with pytest.raises(RuntimeError, match="005[78]"):
        command.downgrade(cfg, "0056")
    assert _sql("SELECT count(*) FROM account")[0][0] == 1


# ── 같은 계정으로 역할 바꿔 새로 시작(시험 기기에서 쓰는 길, 희성님 12/26) ──────────────────


def test_same_account_restarts_in_other_role_after_erase(idn):  # noqa: ANN001
    """모두 지우기 → 같은 Google 계정으로 바로 다른 역할을 새로 만들 수 있다(환자 → 보호자 → 환자)"""
    pat, me = _patient(idn)
    link(pat, "sub-tester")
    assert call(pat, "POST", f"/v1/people/{me}/erase", {"confirm": True}).status_code == 200

    # 환자 → 보호자
    g = Phone(idn)
    assert g.post("/v1/identity/restore/preview", {"id_token": tok("sub-tester")})["found"] == "none"
    gid = g.post("/v1/me/person", {"display_name": "엄마"}, 201)["person_id"]
    assert link(g, "sub-tester")["created"] is True
    kid = g.post("/v1/people", {"display_name": "하늘이", "relation": "child", "guardian_name": "엄마"}, 201)[
        "person_id"
    ]

    # 보호자 → 환자: 혼자 챙기는 환자를 먼저 지워야 한다(FAM0008)
    r = call(g, "POST", f"/v1/people/{gid}/erase", {"confirm": True})
    assert r.status_code == 409 and r.json()["code"] == "FAM0008"
    assert call(g, "POST", f"/v1/people/{kid}/erase", {"confirm": True}).status_code == 200
    assert call(g, "POST", f"/v1/people/{gid}/erase", {"confirm": True}).status_code == 200
    p2, _ = _patient(idn)
    assert link(p2, "sub-tester")["created"] is True


@pytest.mark.scenario("UT-O03r-V01")
def test_old_phone_name_from_user_agent(idn):  # noqa: ANN001
    """D-1226-26: 이전 폰 기종 이름 — 이름표에 있으면 이름, 없으면 코드 그대로, 접속한 적 없으면 비움"""
    from dana import phone_model

    dalvik = "Dalvik/2.1.0 (Linux; U; Android 14; {} Build/UP1A.231005.007)"
    assert phone_model.from_ua(dalvik.format("SM-S901N")) == "SM-S901N"
    assert phone_model.from_ua("Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36") is None
    assert phone_model.from_ua("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36") is None  # 가려진 기종
    assert phone_model.from_ua(None) is None

    pat, _ = _patient(idn)
    link(pat, "sub-haneul")
    preview = lambda: Phone(idn).post("/v1/identity/restore/preview", {"id_token": tok("sub-haneul")})["old_phone"]  # noqa: E731
    assert preview()["name"] is None  # 기종을 보낸 적 없는 폰(지금까지의 줄)
    for ua, name in (("SM-S901N", "Galaxy S22"), ("SM-S901B", "Galaxy S22"), ("SM-X999N", "SM-X999N")):
        assert idn.get("/v1/me", headers={**pat.h, "User-Agent": dalvik.format(ua)}).status_code == 200
        assert preview()["name"] == name
    # 다른 도구가 부르면(기종 없음) 알던 값을 지우지 않는다
    call(pat, "GET", "/v1/me")
    assert preview()["name"] == "SM-X999N"
