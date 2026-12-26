"""카카오로 가입 · 쓰던 기록 불러오기(명세 v4.56 · FR-PLT-020 · 0060). 규칙은 Google과 같고 받는 것은 고유 번호뿐이다.

진짜 카카오 대신 가짜 검증기('fake-kakao:<sub>:')를 쓴다. 서명 확인은 여기서 만든 열쇠로 진짜 검증기를 돌린다.
페르소나 4분기: 환자 혼자 · 환자 + 보호자 · 보호자만(가상 환자) · 아이 폰. 예시 사람: 하늘이(환자), 엄마(서연).
"""

import time

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from tests.test_identity_idn1 import call, idn, link, tok  # noqa: F401
from tests.test_invite_account import _confirm, _guardian, _inbox, _invite, _live_people, _set_knob, _sql, _state
from tests.test_invite_link_ack import _accept, _patient_and_link
from tests.test_pair_rule import _patient
from tests.test_people_sync import Phone, add_med_and_schedule, join, rows_of


@pytest.fixture()
def kko(idn, monkeypatch):  # noqa: ANN001, ANN201, F811
    from dana import config

    monkeypatch.setenv("DANA_KAKAO_APP_KEYS", "test-native-key")
    config.settings.cache_clear()
    return idn


def ktok(sub: str) -> str:
    return f"fake-kakao:{sub}:"


def klink(p: Phone, sub: str, status: int = 200) -> dict:
    r = call(p, "POST", "/v1/identity/kakao", {"id_token": ktok(sub)})
    assert r.status_code == status, r.text
    return r.json()


def _restore(c, token: str) -> tuple[Phone, dict]:  # noqa: ANN001
    new = Phone(c)
    pre = new.post("/v1/identity/restore/preview", {"id_token": token})
    assert pre["found"] == "record", pre
    return new, new.post("/v1/identity/restore", {"ticket": pre["ticket"]})


# ── 준비 전 ──────────────────────────────────────────────────────────────────


def test_off_without_the_app_key_and_google_still_works(idn):  # noqa: ANN001, F811
    pat, _ = _patient(idn)
    assert klink(pat, "k1", 503)["code"] == "IDN0005"
    assert link(pat, "haneul")["provider"] == "google"


def test_kakao_alone_is_enough(client, monkeypatch):  # noqa: ANN001
    from dana import config, identity

    monkeypatch.setenv("DANA_KAKAO_APP_KEYS", "test-native-key")
    monkeypatch.setenv("DANA_IDENTITY_PEPPER", "test-pepper-not-secret")
    monkeypatch.delenv("DANA_GOOGLE_CLIENT_IDS", raising=False)
    config.settings.cache_clear()
    monkeypatch.setattr(identity, "VERIFIER", identity.FakeVerifier())
    try:
        pat, _ = _patient(client)
        assert klink(pat, "k1")["linked"]
    finally:
        config.settings.cache_clear()


# ── 환자 혼자 ────────────────────────────────────────────────────────────────


def test_patient_alone_joins_and_comes_back(kko):  # noqa: ANN001
    pat, me = _patient(kko)
    add_med_and_schedule(pat, me)
    out = klink(pat, "k-haneul")
    assert (out["provider"], out["email_hint"], out["created"]) == ("kakao", None, True)
    assert klink(pat, "k-haneul")["created"] is False
    provider, sub, hint, ehash = _sql("SELECT provider, subject_hash, email_hint, email_hash FROM account_identity")[0]
    assert provider == "kakao" and "k-haneul" not in sub and (hint, ehash) == (None, None)
    new, back = _restore(kko, ktok("k-haneul"))
    assert back["person_id"] == me and len(rows_of(new.pull_all(), "medication")) == 1
    assert call(pat, "GET", "/v1/me").status_code == 401


def test_same_number_from_the_other_side_is_another_person(kko):  # noqa: ANN001
    """카카오 번호와 Google 번호가 우연히 같아도 서로의 기록이 열리지 않는다"""
    pat, _ = _patient(kko)
    klink(pat, "12345")
    assert Phone(kko).post("/v1/identity/restore/preview", {"id_token": tok("12345")})["found"] == "none"


def test_token_must_match_the_chosen_button(kko):  # noqa: ANN001
    pat, _ = _patient(kko)
    r = call(pat, "POST", "/v1/identity/google", {"id_token": ktok("k1")})
    assert r.status_code == 401 and r.json()["code"] == "IDN0001"


def test_one_person_one_account(kko):  # noqa: ANN001
    pat, _ = _patient(kko)
    link(pat, "haneul")
    assert klink(pat, "k1", 409)["code"] == "IDN0003"
    call(pat, "DELETE", "/v1/identity/google")
    assert klink(pat, "k1")["linked"]
    assert call(pat, "DELETE", "/v1/identity/kakao").json() == {"linked": False}


# ── 환자 + 보호자 ────────────────────────────────────────────────────────────


def test_family_joins_with_kakao_through_the_link(kko):  # noqa: ANN001
    """카톡 링크 → 카카오로 가입하며 수락 → 보낸 쪽 확인 → 보호자 계정은 카카오. 새 폰에서도 카카오로 돌아온다"""
    pat, me, inv = _patient_and_link(kko)
    _set_knob("family_requires_account", 1)
    mom = Phone(kko)
    _accept(mom, inv, id_token=ktok("k-mom"))
    sent = _inbox(pat)["sent"][0]
    assert (sent["provider"], sent["hint"], sent["accepted_name"]) == ("kakao", None, "서연")
    _confirm(pat, inv["invite_id"])
    assert _state(mom, inv["invite_id"])["state"] == "linked"
    st = call(mom, "GET", "/v1/identity").json()
    assert (st["linked"], st["provider"]) == (True, "kakao")
    new, _ = _restore(kko, ktok("k-mom"))
    assert me in _live_people(new)
    # 가족과 이어진 동안에는 끊지 못한다(Google과 같음)
    r = call(new, "DELETE", "/v1/identity/kakao")
    assert r.json()["code"] == "IDN0006"


def test_google_family_is_unchanged(kko):  # noqa: ANN001
    pat, _, inv = _patient_and_link(kko)
    mom = Phone(kko)
    _accept(mom, inv, id_token=tok("mom", "seoyeon@example.com"))
    sent = _inbox(pat)["sent"][0]
    assert (sent["provider"], sent["hint"]) == ("google", "se***@example.com")
    _confirm(pat, inv["invite_id"])
    assert call(mom, "GET", "/v1/identity").json()["provider"] == "google"


def test_accepted_before_the_update_stays_google(kko):  # noqa: ANN001
    """0060 전에 수락해 둔 초대(제공자 칸이 빔)를 배포 뒤에 확인해도 Google 계정으로 이어진다"""
    from dana.db import session_factory
    from dana.schema import TABLES

    pat, _, inv = _patient_and_link(kko)
    mom = Phone(kko)
    _accept(mom, inv, id_token=tok("mom", "seoyeon@example.com"))
    with session_factory()() as db:
        db.execute(TABLES["invite"].update().values(accepted_provider=None))
        db.commit()
    _confirm(pat, inv["invite_id"])
    assert call(mom, "GET", "/v1/identity").json()["provider"] == "google"


# ── 보호자만 ─────────────────────────────────────────────────────────────────


def test_guardian_only_with_kakao(kko):  # noqa: ANN001
    """가상 환자를 챙기는 보호자. 카카오는 주소가 없으니 '한 번 더 확인'을 되풀이해 묻지 않는다"""
    mom = Phone(kko)
    mom.post("/v1/me/person", {"display_name": "서연"}, 201)
    kid = mom.post("/v1/people", {"display_name": "하늘이", "birth_year": 1990, "phone_kind": "none"}, 201)["person_id"]
    klink(mom, "k-mom")
    assert _inbox(mom)["need_token"] is False
    # Google 주소로 부르면 카카오로 가입한 사람은 찾지 않는다(보낸 쪽 답은 같다)
    pat, me = _patient(kko)
    _invite(pat, me, email="seoyeon@example.com")
    assert _inbox(mom)["incoming"] == []
    _, back = _restore(kko, ktok("k-mom"))
    assert back["role"] == "guardian_phone" and kid != back["person_id"]


# ── 아이 폰 ──────────────────────────────────────────────────────────────────


def test_child_phone_does_not_join(kko):  # noqa: ANN001
    mom, _, child = _guardian(kko, "mom", kind="child")
    kid = Phone(kko)
    join(kid, mom.post("/v1/invites", {"person_id": child, "role": "patient_phone"}, 201))
    assert klink(kid, "k-kid", 403)["code"] == "IDN0007"


# ── 관리자 화면 ──────────────────────────────────────────────────────────────


def test_admin_shows_the_provider_only(kko):  # noqa: ANN001
    from dana import identity
    from dana.db import session_factory

    pat, me = _patient(kko)
    klink(pat, "k1")
    with session_factory()() as db:
        assert identity.hint_of(db, me) == "카카오"


# ── 진짜 검증기 ──────────────────────────────────────────────────────────────


@pytest.fixture()
def signer(kko, monkeypatch):  # noqa: ANN001, ANN201
    from google.auth import crypt, jwt

    from dana import identity, kakao_oidc

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    pub = key.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
    calls: list[int] = []
    monkeypatch.setattr(kakao_oidc, "fetch_keys", lambda: calls.append(1) or {"kid1": pub})
    monkeypatch.setattr(identity, "VERIFIER", identity.IssuerVerifier())
    kakao_oidc.keys.clear()
    now = int(time.time())
    good = {"iss": kakao_oidc.ISSUER, "aud": "test-native-key", "sub": "777", "iat": now, "exp": now + 600}

    def make(kid: str = "kid1", **over) -> str:  # noqa: ANN003
        return jwt.encode(crypt.RSASigner.from_string(pem, key_id=kid), good | over).decode()

    yield make, calls
    kakao_oidc.keys.clear()


def test_real_signature_is_accepted_and_keys_are_reused(signer):  # noqa: ANN001
    from dana import identity

    make, calls = signer
    for _ in range(3):
        assert identity.check(make()) == identity.Claims("777", None, False, "kakao")
    assert len(calls) == 1


@pytest.mark.parametrize(
    "over",
    [
        {"aud": "other-app"},
        {"iss": "https://example.com"},
        {"exp": 1_700_000_600, "iat": 1_700_000_000},
        {"sub": ""},
        {"kid": "unknown"},
    ],
)
def test_wrong_token_is_refused(signer, over):  # noqa: ANN001
    from dana import errors, identity

    with pytest.raises(errors.DanaError) as e:
        identity.check(signer[0](**over))
    assert e.value.code == "IDN0001"


def test_unknown_key_number_does_not_hammer_kakao(signer):  # noqa: ANN001
    from dana import errors, identity

    make, calls = signer
    identity.check(make())
    for _ in range(5):
        with pytest.raises(errors.DanaError):
            identity.check(make(kid="unknown"))
    assert len(calls) == 1


def test_key_list_outage_keeps_the_old_keys(signer, monkeypatch):  # noqa: ANN001
    from dana import identity, kakao_oidc

    make, _ = signer
    identity.check(make())

    def down() -> dict:
        raise OSError("연결 안 됨")

    monkeypatch.setattr(kakao_oidc, "fetch_keys", down)
    monkeypatch.setattr(kakao_oidc, "_KEYS_TTL", -1.0)
    monkeypatch.setattr(kakao_oidc, "_REFETCH_GAP", -1.0)
    assert identity.check(make()).sub == "777"


def test_forged_signature_is_refused(signer):  # noqa: ANN001
    from dana import errors, identity

    head, body, _ = signer[0]().split(".")
    with pytest.raises(errors.DanaError):
        identity.check(f"{head}.{body}.{'A' * 342}")
