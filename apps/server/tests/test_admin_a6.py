"""관리자 웹 A6 감사 · 공지 · 설정 · 배너(SRV-ADM-11~14, 관리자 와이어프레임 v4.2 ⑩~⑭ · A6 제안 6가지).

시험 ID: AT-ADM-N10-01~ · AT-ADM-AUDIT-01 · AT-ADM-N11-01~ · AT-ADM-N12-01~ · AT-ADM-N13-01~ · AT-ADM-N14-01~.
예시 글은 지어낸 것(실명 · 약 이름 없음).
"""

from datetime import UTC, datetime, timedelta

from tests.test_admin_a0 import HOST, get, token
from tests.test_admin_a1 import post
from tests.test_people_sync import iso, nid

NAMES = ("하늘이", "엄마", "할머니")


def patch(c, path, body):
    return c.patch(path, json=body, headers={"host": HOST, "Cf-Access-Jwt-Assertion": token()})


def _today() -> str:
    return (datetime.now(UTC) + timedelta(hours=9)).date().isoformat()


def _day(n: int) -> str:
    return (datetime.now(UTC) + timedelta(hours=9, days=n)).date().isoformat()


def test_a6_needs_admin(admin):
    """AT-ADM-N10-01: 관리자 이름 · JWT 없이는 열리지 않음"""
    c, _ = admin
    for path in ("/admin/api/audit", "/admin/api/policy-docs", "/admin/api/config", "/admin/api/messages"):
        assert get(c, path).status_code == 401, path
        assert get(c, path, token(), host="dana.example.test").status_code == 404, path
    for path in ("/admin/api/notices", "/admin/api/banners"):
        assert get(c, path).status_code == 401, path


def test_credit_input_goes_to_status_and_audit(admin, monkeypatch):
    """AT-ADM-N11-01~03 · 제안 2: 크레딧 잔액 입력 → 상태판 바로 · 감사 · 서버 설정값은 예비"""
    from dana import config

    c, _ = admin
    monkeypatch.setenv("DANA_COST_CREDIT", "87@2026-12-01")
    config.settings.cache_clear()
    r = get(c, "/admin/api/config", token())
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["credit"] == {"amount": 87.0, "on": "2026-12-01", "source": "env"}
    names = [s["name"] for s in j["settings"]]
    # S1·S2 3줄 + S3(12/20) 알림 시점 · 초대 안 열림 · 기록 시각 3줄 → 15줄 + IDN-1 Google 계정 연결 → 16줄
    # + S4(12/26) 폰 알람 · 저녁과 약 끝 알림 · 폰 기록 보관 3줄 + 어르신 화면(12/27) 1줄 + 폰 이어 쓰기(WDR-1) 1줄
    # + 새 폰 옮기기 두 단계(WDR-2) 1줄 + 오류 접수 방(0083) 1줄
    assert names[0] == "초대 링크 · 코드" and "tick 주기" in names and len(names) == 26
    assert "링크 7일" in j["settings"][0]["value"] and j["settings"][0]["grade_word"] == "보안"
    perm = next(g for g in j["codes"] if g["group"] == "care_link.permission")
    assert [v["code"] for v in perm["values"]] == ["manage", "view"] and perm["values"][0]["state"] == "system"
    # 미래 기준일 · 음수는 안 됨
    assert post(c, "/admin/api/config/credit", {"amount": 80, "on": _day(2)}).status_code == 422
    assert post(c, "/admin/api/config/credit", {"amount": -1, "on": _today()}).status_code == 422
    r = post(c, "/admin/api/config/credit", {"amount": 79.5, "on": "2026-12-10", "reason": "포털 12/10 값"})
    assert r.status_code == 200, r.text
    assert r.json()["credit"]["amount"] == 79.5 and r.json()["credit"]["source"] == "admin"
    assert r.json()["credit_by"] == "운영자 A"
    st = get(c, "/admin/api/status", token()).json()
    assert st["cost"]["credit"]["amount"] == 79.5 and st["cost"]["credit"]["on"] == "2026-12-10"
    a = get(c, "/admin/api/audit?action=credit_set", token()).json()
    assert a["items"][0]["action_word"] == "크레딧 잔액 입력(credit_set)" and a["items"][0]["reason"] == "포털 12/10 값"
    assert a["items"][0]["admin"] == "운영자 A" and a["items"][0]["target"] == "79.5@2026-12-10"
    config.settings.cache_clear()


def test_audit_list_and_access_log(admin):
    """AT-ADM-AUDIT-01 · 제안 1: 감사 이력 + 들어옴 기록, 조치 · 관리자 거르기"""
    c, _ = admin
    assert get(c, "/admin/api/me", token()).status_code == 200
    post(c, "/admin/api/config/credit", {"amount": 50, "on": _today(), "reason": "시험"})
    j = get(c, "/admin/api/audit", token()).json()
    assert j["days"] == 7 and j["items"] and j["access"][0]["action_word"] == "관리자 웹 들어옴(admin_web_open)"
    assert "운영자 A" in j["filters"]["admins"] and "device_revoke" in j["filters"]["actions"]
    assert get(c, "/admin/api/audit?action=device_revoke", token()).json()["items"] == []
    assert get(c, "/admin/api/audit?admin=운영자 Z", token()).json()["items"] == []
    assert get(c, "/admin/api/audit?days=0", token()).status_code == 422


def test_policy_docs_and_consent_versions(admin, family):
    """AT-ADM-N10-02 · 제안 6: 문서 판(표 없으면 파일 첫 판) · 동의 문구 판별 사람 수(실제값)"""
    c, _ = admin
    mom = family["mom"]
    j = get(c, "/admin/api/policy-docs", token()).json()
    kinds = {(d["kind"], d["state"]) for d in j["docs"]}
    assert kinds == {("privacy", "file"), ("terms", "file")}
    from tests.test_people_sync import up

    row = {
        "id": nid(),
        "person_id": family["me"],
        "given_by": family["me"],
        "kind": "sensitive",
        "granted": True,
        "method": "screen_check",
        "text_version": "dana-1.0-2026-12-06",
        "at": iso(datetime.now(UTC)),
    }
    assert mom.push(up("consent", row))[0]["status"] in ("ok", "conflict")
    j = get(c, "/admin/api/policy-docs", token()).json()
    assert {"version": "dana-1.0-2026-12-06", "people": 1} in j["consent"]
    assert not any(n in str(j) for n in NAMES)


def test_messages_count_business_codes(admin, family):
    """AT-ADM-N12-01~02 · 제안 3: 코드 목록은 errors.py에서 자동, 4xx 코드도 7일 건수(5xx 숫자는 그대로)"""
    c, _ = admin
    mom = family["mom"]
    # 없는 공지 읽음 → COM0003(4xx 업무 오류) 두 번
    for _ in range(2):
        r = mom.c.post("/v1/notices/00000000-0000-0000-0000-000000000000/read", headers=mom.h)
        assert r.status_code == 404 and r.json()["code"] == "COM0003"
    j = get(c, "/admin/api/messages", token()).json()
    rows = {x["code"]: x for x in j["items"]}
    assert "DEV0003" in rows and rows["DEV0003"]["new"] == "F-03" and "O00r" in rows["DEV0003"]["app_text"]
    assert rows["FAM0004"]["area_word"] == "가족" and rows["ADM0061"]["count_7d"] is None
    assert rows["COM0003"]["count_7d"] == 2 and rows["FAM0004"]["count_7d"] == 0
    # 상태판 서버 오류(5xx) 숫자에는 업무 코드가 들어가지 않음
    assert j["server_5xx_7d"] == 0
    assert get(c, "/admin/api/status", token()).json()["server"]["errors_24h"] == 0


def test_notice_write_important_confirm_signal_and_reads(admin, family, monkeypatch):
    """AT-ADM-N13-01~05 · 제안 4: 쓰기 → 앱 X17, 중요는 확인 뒤 신호(아이 폰 빼고), 읽음 수, 고치기 · 내리기, 감사"""
    from dana import push

    sent: list[tuple[str, str]] = []

    class Fake:
        def try_send(self, token, kind="sync"):
            sent.append((token, kind))
            return True, "ok"

    monkeypatch.setattr(push, "tester", lambda: Fake())
    c, _ = admin
    mom = family["mom"]
    mom.post("/v1/devices/push", {"token": "fcm-token-for-mom-phone"}, 204)
    base = {"title": "12월 20일 새벽 2시~4시 점검이 있어요", "body": "점검 중에도 약 알람은 폰에서 울려요"}
    plain = post(c, "/admin/api/notices", base | {"starts": _today(), "ends": _day(3), "pinned": True})
    assert plain.status_code == 200, plain.text
    assert plain.json()["state"] == "live" and plain.json()["signal"] is None
    # 앱 X17에 보임
    items = mom.c.get("/v1/notices", headers=mom.h).json()["items"]
    assert items[0]["title"].startswith("12월 20일") and items[0]["pinned"] is True
    # 링크는 정해진 곳만 · 기간 거꾸로는 안 됨
    assert post(c, "/admin/api/notices", base | {"starts": _today(), "link": "https://x"}).status_code == 422
    assert post(c, "/admin/api/notices", base | {"starts": _day(2), "ends": _today()}).status_code == 422
    # 중요: 확인 없이 → 409(알림 받을 사람 수), 확인 → 신호
    imp = base | {"title": "개인정보 처리방침이 바뀌어요", "starts": _today(), "important": True, "link": "X14c"}
    r = post(c, "/admin/api/notices", imp)
    assert r.status_code == 409 and r.json()["code"] == "ADM0062" and r.json()["audience"] >= 1
    r = post(c, "/admin/api/notices", imp | {"confirm": True})
    assert r.status_code == 200, r.text
    assert r.json()["signal"] == {"sent": 1, "failed": 0} and sent == [("fcm-token-for-mom-phone", "notice")]
    assert r.json()["week_warn"] is False
    nid_imp = r.json()["id"]
    # 이미 중요 · 게시인 공지를 고치면 다시 알리지 않음
    r = patch(c, f"/admin/api/notices/{nid_imp}", imp | {"body": "3. 보관 기간이 바뀌어요"})
    assert r.status_code == 200 and r.json()["signal"] is None and len(sent) == 1
    # 이번 주 두 번째 중요 공지 → 경고만(막지 않음)
    r = post(c, "/admin/api/notices", imp | {"title": "다나 새 판이 나왔어요", "confirm": True})
    assert r.status_code == 200 and r.json()["week_warn"] is True
    # 읽음 수 · 받는 사람 수
    mom.c.post(f"/v1/notices/{nid_imp}/read", headers=mom.h)
    j = get(c, "/admin/api/notices", token()).json()
    row = next(x for x in j["items"] if x["id"] == nid_imp)
    assert row["reads"] == 1 and j["audience"] >= 1 and j["week_news"] == 2
    # 내리기 → 앱에서 숨김
    r = patch(c, f"/admin/api/notices/{nid_imp}", imp | {"published": False})
    assert r.json()["state"] == "hidden"
    assert nid_imp not in [x["id"] for x in mom.c.get("/v1/notices", headers=mom.h).json()["items"]]
    acts = [x["action"] for x in get(c, "/admin/api/audit", token()).json()["items"]]
    assert acts.count("notice_create") == 3 and acts.count("notice_update") == 2
    assert patch(c, "/admin/api/notices/00000000-0000-0000-0000-000000000000", imp).status_code == 404


def test_banner_write_links_version_and_over3(admin, family):
    """AT-ADM-N14-01~04 · 제안 5: 배너 → 앱 H1, 누르면은 정해진 곳만, 판 +1, 켜진 배너 3장 넘으면 경고"""
    c, _ = admin
    mom = family["mom"]
    b = {"title": "약봉투 사진으로 약 적기", "sub": "찍으면 이름 · 시간을 읽어 드려요", "alt_text": "카메라 그림"}
    r = post(c, "/admin/api/banners", b | {"link": "MN1", "starts": _today(), "ends": _day(30), "order": 1})
    assert r.status_code == 200, r.text
    first = r.json()["saved"]
    assert r.json()["over"] is False and r.json()["items"][0]["version"] == 1 and r.json()["items"][0]["shown"]
    app = mom.c.get("/v1/home/banners", headers=mom.h).json()["items"]
    assert [x["title"] for x in app] == ["약봉투 사진으로 약 적기"] and app[0]["link"] == "MN1"
    assert post(c, "/admin/api/banners", b | {"link": "X9", "starts": _today()}).status_code == 422
    assert post(c, "/admin/api/banners", b | {"link": "notice:nope", "starts": _today()}).status_code == 422
    for i, link in enumerate(("X3", "X14c", "MN1"), start=2):
        r = post(c, "/admin/api/banners", b | {"title": f"견본 {i}", "link": link, "starts": _today(), "order": i})
    assert r.json()["live"] == 4 and r.json()["over"] is True
    assert [x["shown"] for x in r.json()["items"]] == [True, True, True, False]
    assert len(mom.c.get("/v1/home/banners", headers=mom.h).json()["items"]) == 3
    # 끄기 → 판 +1 · 앱에서 빠짐
    r = patch(c, f"/admin/api/banners/{first}", b | {"link": "MN1", "starts": _today(), "order": 1, "on": False})
    one = next(x for x in r.json()["items"] if x["id"] == first)
    assert one["version"] == 2 and one["on"] is False and r.json()["over"] is False
    assert "약봉투 사진으로 약 적기" not in [
        x["title"] for x in mom.c.get("/v1/home/banners", headers=mom.h).json()["items"]
    ]
    # 공지로 이어지는 배너
    n = post(c, "/admin/api/notices", {"title": "점검 안내", "body": "본문", "starts": _today()}).json()
    r = post(c, "/admin/api/banners", b | {"title": "점검", "link": f"notice:{n['id']}", "starts": _today()})
    assert r.status_code == 200 and any(x["kind"] == "notice" for x in r.json()["items"])
    assert any(x["link"] == f"notice:{n['id']}" for x in r.json()["notices"])
