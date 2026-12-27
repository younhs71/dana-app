"""관리자 웹 A0(계획서 v4.0): 인증(SRV-ADM-01) · 이름 나누기(SRV-ADM-20) · admin_user · admin_audit.

시험 ID: AT-ADM-CMN-01~08. Cloudflare 공개키는 시험용 RSA 키로 바꿔 끼운다(서명 검증 자체는 실제 코드 그대로).
"""

import base64
import json
import time

import pytest
import sqlalchemy as sa
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa

TEAM = "dana-test.cloudflareaccess.com"
AUD = "aud-test-0001"
HOST = "dana-admin.example.test"
OK_MAIL = "Op.One@example.test"
_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
_OTHER = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def token(email: str = OK_MAIL, *, key=_KEY, kid: str = "k1", aud: str = AUD, iss: str = f"https://{TEAM}", **over):
    header = {"alg": "RS256", "kid": kid, "typ": "JWT"}
    now = int(time.time())
    claims = {"aud": [aud], "iss": iss, "email": email, "iat": now, "nbf": now, "exp": now + 600, **over}
    h = _b64(json.dumps(header).encode())
    p = _b64(json.dumps(claims).encode())
    sig = key.sign(f"{h}.{p}".encode(), padding.PKCS1v15(), hashes.SHA256())
    return f"{h}.{p}.{_b64(sig)}"


@pytest.fixture()
def admin(client, monkeypatch, tmp_path):
    from dana import config
    from dana.routers.admin_api import cf_access

    static = tmp_path / "admin_static"
    (static / "assets").mkdir(parents=True)
    (static / "index.html").write_text("<!doctype html><title>다나 운영</title>")
    (static / "assets" / "app-1.js").write_text("console.log(1)")
    monkeypatch.setenv("DANA_ADMIN_HOST", HOST)
    monkeypatch.setenv("DANA_CF_ACCESS_TEAM", TEAM)
    monkeypatch.setenv("DANA_CF_ACCESS_AUD", AUD)
    monkeypatch.setenv("DANA_ADMIN_EMAILS", f" {OK_MAIL.lower()} , second@example.test")
    monkeypatch.setenv("DANA_ADMIN_STATIC_DIR", str(static))
    config.settings.cache_clear()
    calls = {"n": 0}

    def fake_keys(team):
        assert team == TEAM
        calls["n"] += 1
        return {"k1": _KEY.public_key()}

    monkeypatch.setattr(cf_access, "fetch_keys", fake_keys)
    cf_access.keys.clear()
    yield client, calls
    config.settings.cache_clear()
    cf_access.keys.clear()


def get(c, path, tok=None, host=HOST):
    h = {"host": host}
    if tok is not None:
        h["Cf-Access-Jwt-Assertion"] = tok
    return c.get(path, headers=h)


def test_me_ok_makes_admin_user_without_mail(admin):
    """AT-ADM-CMN-01: 명단 메일 → 200, 별명 · 역할만. DB에 메일 원문 없음, 들어옴 기록에 별명"""
    c, _ = admin
    r = get(c, "/admin/api/me", token())
    assert r.status_code == 200, r.text
    assert r.json() == {"alias": "운영자 A", "role": "ops", "role_word": "기술운영"}
    assert "example" not in r.text
    assert r.headers["cache-control"] == "no-store"
    assert r.headers["x-frame-options"] == "DENY"
    # 두 번째 사람은 운영자 B, 같은 사람은 그대로
    assert get(c, "/admin/api/me", token("second@example.test")).json()["alias"] == "운영자 B"
    assert get(c, "/admin/api/me", token()).json()["alias"] == "운영자 A"
    from dana.db import engine

    with engine().connect() as x:
        rows = x.execute(sa.text("SELECT email_hash, alias FROM admin_user ORDER BY alias")).all()
        assert [r[1] for r in rows] == ["운영자 A", "운영자 B"]
        assert all(len(r[0]) == 64 and "@" not in r[0] for r in rows)
        logs = x.execute(sa.text("SELECT target FROM admin_access_log WHERE action = 'admin_web_open'")).all()
        assert [r[0] for r in logs] == ["운영자 A", "운영자 B", "운영자 A"]


@pytest.mark.parametrize(
    ("tok", "status"),
    [
        (None, 401),  # 머리글 없음
        ("abc", 401),  # 형식
        (token(key=_OTHER), 401),  # 다른 키로 서명(지어낸 머리글)
        (token(kid="nope"), 401),  # 모르는 키
        (token(aud="other-app"), 401),  # 다른 Access 앱
        (token(iss="https://evil.cloudflareaccess.com"), 401),
        (token(exp=int(time.time()) - 3600), 401),  # 지남
        (token(nbf=int(time.time()) + 3600), 401),  # 아직
        (token(email=None), 401),  # 메일 없음(서비스 토큰)
        (token("stranger@example.test"), 403),  # 명단 밖
    ],
    # 토큰이 만들 때마다 달라 이름을 고정한다(나란히 돌 때 작업자끼리 시험 목록이 같아야 한다)
    ids=[
        *("none", "shape", "other-key", "unknown-kid", "other-app"),
        *("other-issuer", "expired", "not-yet", "no-email", "stranger"),
    ],
)
def test_me_rejects(admin, tok, status):
    """AT-ADM-CMN-02: JWT 없음 · 위조 · 다른 AUD · 지남 → 401, 명단 밖 → 403"""
    c, _ = admin
    r = get(c, "/admin/api/me", tok)
    assert r.status_code == status
    assert r.json()["code"] == ("ADM0001" if status == 401 else "ADM0002")


def test_alg_none_rejected(admin):
    c, _ = admin
    h = _b64(json.dumps({"alg": "none", "kid": "k1"}).encode())
    p = _b64(json.dumps({"aud": [AUD], "iss": f"https://{TEAM}", "email": OK_MAIL, "exp": 9999999999}).encode())
    assert get(c, "/admin/api/me", f"{h}.{p}.").status_code == 401


def test_default_host_has_no_admin_api(admin):
    """AT-ADM-CMN-03: 기본 주소 · 다른 이름으로 직행하면 맞는 JWT가 있어도 404(관리자 API가 없음)"""
    c, _ = admin
    for host in ("dana.example.azurecontainerapps.io", "dana-api.yoonmaru.com", "testserver"):
        r = get(c, "/admin/api/me", token(), host=host)
        assert r.status_code == 404, host
    # 앱 업무 주소는 관리자 이름에서도 그대로(건강 확인)
    assert get(c, "/healthz").json() == {"ok": True}


def test_disabled_admin_is_403(admin):
    """AT-ADM-CMN-04: admin_user.enabled=false면 명단에 있어도 403"""
    c, _ = admin
    assert get(c, "/admin/api/me", token()).status_code == 200
    from dana.db import engine

    with engine().begin() as x:
        x.execute(sa.text("UPDATE admin_user SET enabled = false"))
    assert get(c, "/admin/api/me", token()).status_code == 403


def test_admin_off_without_settings(client):
    """AT-ADM-CMN-05: 외부 설정(이름 · 팀 · AUD · 명단) 중 하나라도 없으면 관리자 웹 자체가 꺼짐"""
    assert client.get("/admin/api/me", headers={"host": HOST}).status_code == 404
    assert "다나 운영" not in client.get("/", headers={"host": HOST}).text


def test_static_spa_on_admin_host(admin):
    """AT-ADM-CMN-06: 관리자 이름에서는 화면(SPA) · 깊은 경로도 index, 없는 파일은 404, 경로 넘기 막힘"""
    c, _ = admin
    r = get(c, "/")
    assert r.status_code == 200 and "다나 운영" in r.text
    assert r.headers["cache-control"] == "no-cache"
    assert "다나 운영" in get(c, "/history/sync").text
    a = get(c, "/assets/app-1.js")
    assert a.status_code == 200 and "immutable" in a.headers["cache-control"]
    assert get(c, "/assets/missing.js").status_code == 404
    assert get(c, "/%2e%2e/%2e%2e/dana/config.py").status_code == 404
    assert c.post("/", headers={"host": HOST}).status_code == 404
    # 기본 주소에서는 화면을 내려주지 않는다
    assert "다나 운영" not in c.get("/").text


def test_jwks_fetched_once_and_cached(admin):
    """AT-ADM-CMN-07: 공개키는 한 번 받고 캐시(요청마다 Cloudflare를 부르지 않음)"""
    c, calls = admin
    for _ in range(3):
        assert get(c, "/admin/api/me", token()).status_code == 200
    assert calls["n"] == 1


def test_audit_needs_reason_and_is_append_only(admin):
    """AT-ADM-CMN-08: 감사는 이유가 있어야 남고(422), PostgreSQL에서는 고치기 · 지우기가 0줄"""
    c, _ = admin
    assert get(c, "/admin/api/me", token()).status_code == 200
    from dana import errors
    from dana.db import session_factory
    from dana.models import AdminAudit, AdminUser
    from dana.routers.admin_api.auth import Admin, record

    db = session_factory()()
    try:
        u = db.scalar(sa.select(AdminUser))
        who = Admin(id=u.id, alias=u.alias, role=u.role)
        with pytest.raises(errors.DanaError) as e:
            record(db, who, action="device_revoke", target="D-9F", reason="  ", ok=True)
        assert e.value.code == "ADM0003"
        record(db, who, action="device_revoke", target="D-9F", reason="분실 신고", ok=True)
        db.commit()
        row = db.scalar(sa.select(AdminAudit))
        assert (row.action, row.target, row.reason, row.result) == ("device_revoke", "D-9F", "분실 신고", "ok")
        if db.get_bind().dialect.name == "postgresql":
            n = db.execute(sa.text("UPDATE admin_audit SET reason = 'x'")).rowcount
            m = db.execute(sa.text("DELETE FROM admin_audit")).rowcount
            db.commit()
            assert (n, m) == (0, 0)
            assert db.scalar(sa.select(sa.func.count()).select_from(AdminAudit)) == 1
    finally:
        db.close()
