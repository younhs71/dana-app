"""안드로이드 자체 배포(자체배포 설계서 v4.1 · 화면명세 v4.9 W-DL1~3 · 데이터 사전 v4.13 app_release).

시험 ID: UT-DL-01~. APK는 가짜 바이트, 지문은 가짜 값만.
"""

import hashlib
from pathlib import Path

from tests.conftest import SECRET
from tests.test_admin_a0 import HOST, get, token
from tests.test_admin_a1 import post

UA_S26 = "Mozilla/5.0 (Linux; Android 15; SM-S938N) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36"
UA_OLD = "Mozilla/5.0 (Linux; Android 12; SM-G991N) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36"
UA_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148"
UA_KAKAO = UA_S26 + " KAKAOTALK 10.8.0"
CERT = "AB:CD:" + ":".join(["01"] * 30)


def upload(
    client, code=101, data=b"APK-" * 1000, *, sha=None, cert=CERT, notes="약 화면 고침\n알림 고침", secret=SECRET
):
    return client.post(
        "/internal/app/releases",
        headers={"X-Dana-Internal": secret} if secret else {},
        data={
            "version_code": str(code),
            "version_name": f"0.1.{code}",
            "sha256": sha or hashlib.sha256(data).hexdigest(),
            "cert_sha256": cert,
            "git_sha": "abcdef1234",
            "notes": notes,
        },
        files={"file": ("app-release.apk", data, "application/octet-stream")},
    )


def test_new_app_notice_in_version(client):
    """UT-H1u-01: 공개된 더 높은 APK가 있을 때만 new_native.

    앱을 막는 update_native는 켜지 않는다. 공개를 멈추면 사라짐"""
    c = client
    from dana.db import session_factory
    from dana.models import AppRelease

    def ver(native: int) -> dict:
        return c.get("/v1/app/version", headers={"X-Dana-App": f"n{native}.w1.b5"}).json()

    assert upload(c).status_code == 201
    assert ver(100)["new_native"] is None  # 대기 판은 알리지 않음
    with session_factory()() as db:
        db.get(AppRelease, 101).status = "live"
        db.commit()
    v = ver(100)
    assert v["new_native"] == {"version": 101, "name": "0.1.101"}
    assert v["update_native"] is False
    assert ver(101)["new_native"] is None and ver(102)["new_native"] is None
    assert c.get("/v1/app/version").json()["new_native"] is None  # 판을 모르면 알리지 않음
    with session_factory()() as db:
        db.get(AppRelease, 101).status = "withdrawn"
        db.commit()
    assert ver(100)["new_native"] is None


def test_root_redirects_and_preparing_page(client):
    """UT-DL-01: / → /download. 공개 판이 없으면 W-DL3 준비 중(버튼 없음)"""
    r = client.get("/", follow_redirects=False)
    assert r.status_code == 302 and r.headers["location"] == "/download"
    p = client.get("/download", headers={"user-agent": UA_S26})
    assert p.status_code == 200
    assert "지금 새 판을 준비하고 있어요" in p.text
    assert '/download/apk"' not in p.text
    assert p.headers["x-robots-tag"].startswith("noindex")
    assert p.headers["referrer-policy"] == "no-referrer"
    assert 'property="og:title"' in p.text and 'property="og:image"' in p.text
    # 공개 판이 없으면 /download/apk는 페이지로 돌려보낸다
    assert client.get("/download/apk", follow_redirects=False).headers["location"] == "/download"


def test_internal_upload_checks(client):
    """UT-DL-02: 내부 비밀 · 해시 · 같은 판 거절. 대기 판은 페이지에 안 나옴"""
    assert upload(client, secret=None).status_code == 403
    assert upload(client, sha="0" * 64).json()["code"] == "APP0004"
    r = upload(client)
    assert r.status_code == 201, r.text
    assert r.json() == {"version_code": 101, "status": "pending"}
    assert upload(client).json()["code"] == "APP0010"
    assert "지금 새 판을 준비하고 있어요" in client.get("/download").text
    assert client.get("/download/apk/101").json()["code"] == "APP0008"


def test_cert_must_match_server_setting(client, monkeypatch):
    """UT-DL-03: 서버에 다나 키 지문(assetlinks와 같은 값)이 있으면 다른 지문 APK는 거절(S-03)"""
    from dana import config

    monkeypatch.setenv("DANA_ANDROID_CERT_SHA256", CERT.replace(":", "").lower())
    config.settings.cache_clear()
    try:
        assert upload(client, cert="FF:" * 31 + "FF").json()["code"] == "APP0011"
        assert upload(client).status_code == 201
    finally:
        config.settings.cache_clear()


def test_publish_download_withdraw_flow(admin):
    """UT-DL-04: 관리자 공개 → W-DL1 · 파일 내려받기(형식 · 이름 · 받은 수) → 새 판 공개 → 중지하면 앞 판"""
    c, _ = admin
    data = b"PK\x03\x04" + b"x" * 5000
    assert upload(c, 101, data).status_code == 201
    assert upload(c, 102, data + b"y").status_code == 201

    lst = get(c, "/admin/api/deploy/releases", token()).json()
    assert [i["version_code"] for i in lst["items"]] == [102, 101]
    assert all(i["status"] == "pending" for i in lst["items"])
    assert lst["serving"] is None

    # 이유 없으면 422, 공개는 감사에 남는다
    assert post(c, "/admin/api/deploy/releases/101/publish", {"reason": ""}).status_code == 422
    r = post(c, "/admin/api/deploy/releases/101/publish", {"reason": "첫 판 가족 공개"})
    assert r.status_code == 200, r.text
    assert r.json()["serving"] == 101 and r.json()["suggest_min_native"] == 101
    assert post(c, "/admin/api/deploy/releases/101/publish", {"reason": "x"}).json()["code"] == "ADM0071"

    p = c.get("/download", headers={"user-agent": UA_S26})
    assert "다나 앱 받기" in p.text and "판 0.1.101" in p.text and "Android 14 이상" in p.text
    assert "약 화면 고침" in p.text and hashlib.sha256(data).hexdigest() in p.text
    assert "카카오톡 안에서는" not in p.text

    assert c.get("/download/apk", follow_redirects=False).headers["location"] == "/download/apk/101"
    f = c.get("/download/apk/101")
    assert f.status_code == 200 and f.content == data
    assert f.headers["content-type"] == "application/vnd.android.package-archive"
    assert 'filename="DANA_0.1.101.apk"' in f.headers["content-disposition"]
    assert f.headers["content-length"] == str(len(data))
    assert "private" in f.headers["cache-control"]
    h = c.head("/download/apk/101")
    assert h.status_code == 200 and h.headers["content-length"] == str(len(data))
    assert get(c, "/admin/api/deploy/releases", token()).json()["items"][1]["download_count"] == 1
    # 대기 판은 판 주소로도 못 받는다
    assert c.get("/download/apk/102").status_code == 404

    # 새 판 공개(바뀐 것 고쳐 쓰기) → 페이지는 높은 판
    r = post(c, "/admin/api/deploy/releases/102/publish", {"reason": "2판", "notes": "한 줄\n둘\n셋\n넷"})
    assert r.json()["serving"] == 102
    assert r.json()["items"][0]["notes"] == "한 줄\n둘\n셋"
    assert "판 0.1.102" in c.get("/download").text
    # 중지 → 앞 공개 판, 중지한 판은 못 받음
    assert post(c, "/admin/api/deploy/releases/102/withdraw", {"reason": "설치 오류"}).json()["serving"] == 101
    assert c.get("/download/apk/102").json()["code"] == "APP0008"
    assert post(c, "/admin/api/deploy/releases/102/withdraw", {"reason": "x"}).json()["code"] == "ADM0071"
    acts = get(c, "/admin/api/audit", token()).text
    assert "apk_publish" in acts and "apk_withdraw" in acts


def test_auto_publish_from_ci_leaves_audit(admin):
    """CI 자동 공개: auto_publish=1이면 올리자마자 공개, 감사에는 'CI 자동'으로 남는다(admin_id 없음)"""
    c, _ = admin
    data = b"PK\x03\x04" + b"z" * 3000
    r = c.post(
        "/internal/app/releases",
        headers={"X-Dana-Internal": SECRET},
        data={
            "version_code": "201",
            "version_name": "0.1.201",
            "sha256": hashlib.sha256(data).hexdigest(),
            "cert_sha256": CERT,
            "git_sha": "abcdef1234",
            "notes": "",
            "auto_publish": "1",
        },
        files={"file": ("app-release.apk", data, "application/octet-stream")},
    )
    assert r.status_code == 201 and r.json()["status"] == "live"
    assert get(c, "/admin/api/deploy/releases", token()).json()["serving"] == 201
    assert c.get("/download/apk/201").status_code == 200
    a = get(c, "/admin/api/audit", token()).json()["items"]
    row = next(i for i in a if i["target"] == "apk201")
    assert row["action"] == "apk_publish" and row["admin"] == "CI 자동"


def test_unsupported_phone_and_kakao_notice(admin):
    """UT-DL-05: Android 14 미만 · 아이폰 → W-DL2(그래도 받기는 안드로이드에만), 카톡 인앱 → 노랑 띠(버튼 그대로)"""
    c, _ = admin
    assert upload(c, 101).status_code == 201
    post(c, "/admin/api/deploy/releases/101/publish", {"reason": "공개"})
    for ua in (UA_OLD, UA_IPHONE):
        t = c.get("/download", headers={"user-agent": ua}).text
        assert "이 폰에서는 아직 다나를 쓸 수 없어요" in t
        assert ("그래도 받기" in t) is (ua == UA_OLD)  # 아이폰에는 APK를 깔 수 없다(APP-IOS-06)
        assert 'class="btn l primary"' not in t
    k = c.get("/download", headers={"user-agent": UA_KAKAO}).text
    assert "카카오톡 안에서는 설치가 막힐 수 있어요" in k and "다나 앱 받기" in k
    # 갤럭시 자동 차단은 잠깐 끄고 다시 켜기, Play 프로텍트는 끄라고 하지 않음(R-0101-02)
    assert "‘보안 위험 자동 차단’을 <b>다시 켜요</b>" in k and "설정을 끄지 말고" in k
    # 카톡 ⋮ 메뉴는 오른쪽 아래. 자동 열기 + 크롬 버튼
    assert "오른쪽 아래" in k and "오른쪽 위" not in k
    assert "kakaotalk://web/openExternal?url=https%3A%2F%2Fdana.yoonmaru.com%2Fdownload" in k
    assert "intent://dana.yoonmaru.com/download#Intent;scheme=https;package=com.android.chrome;end" in k


def test_page_static_docs_and_no_admin_leak(admin):
    """UT-DL-06: CSS · 그림 · 처방방침 페이지. 관리자 이름으로는 다운로드 대신 관리자 화면"""
    c, _ = admin
    css = c.get("/download/static/download.css")
    assert css.status_code == 200 and "text/css" in css.headers["content-type"]
    assert c.get("/download/static/og.png").headers["content-type"] == "image/png"
    assert c.get("/download/static/../config.py").status_code == 404
    d = c.get("/download/docs/privacy")
    assert d.status_code == 200 and "개인정보" in d.text
    assert c.get("/download/docs/nope").status_code == 404
    assert "다나 운영" in c.get("/download", headers={"host": HOST}).text


def test_download_css_tokens_only_and_b4_copy_in_sync():
    """UT-DL-07: 페이지 CSS는 토큰만(색 숫자 직접 값 없음), 서버의 dana-b4.css 사본은 앱 원본과 같아야 한다"""
    import re

    here = Path(__file__).resolve().parents[1] / "dana" / "download_static"
    css = (here / "download.css").read_text(encoding="utf-8")
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(", css)
    app = Path(__file__).resolve().parents[2] / "mobile" / "web" / "src" / "ui" / "dana-b4.css"
    if app.is_file():  # 저장소 전체를 받은 곳(CI · 개발 PC)에서만
        assert (here / "dana-b4.css").read_bytes() == app.read_bytes(), (
            "apps/server/dana/download_static/dana-b4.css를 앱 원본으로 다시 복사"
        )


def test_reduced_chrome_ua_is_not_an_old_phone(admin):
    """UT-DL-32(D-1226-32): Chrome이 UA를 'Android 10; K'로 줄여 보내도 받기 버튼. 진짜 판은 머리글로만 가린다"""
    c, _ = admin
    assert upload(c, 101).status_code == 201
    post(c, "/admin/api/deploy/releases/101/publish", {"reason": "공개"})
    chrome = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36"
    real_10 = "Mozilla/5.0 (Linux; Android 10; SM-G970N) AppleWebKit/537.36 Chrome/100.0 Mobile Safari/537.36"
    hint = "Sec-CH-UA-Platform-Version"

    def blocked(ua: str, **more: str) -> bool:
        return "이 폰에서는 아직" in c.get("/download", headers={"user-agent": ua, **more}).text

    r = c.get("/download", headers={"user-agent": chrome})
    assert "이 폰에서는 아직" not in r.text and "다나 앱 받기" in r.text
    assert r.headers["accept-ch"] == r.headers["critical-ch"] == hint
    assert not blocked(chrome, **{hint: '"14.0.0"'}) and not blocked(chrome, **{hint: '"16"'})
    assert blocked(chrome, **{hint: '"13.0.0"'})
    assert not blocked(chrome, **{hint: '""'})  # 판을 알려 주지 않으면 막지 않음
    assert blocked(real_10)
    assert blocked(UA_IPHONE, **{hint: '"18.0"'})
