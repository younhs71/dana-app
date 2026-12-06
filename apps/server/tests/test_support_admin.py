"""도움·문의 운영자 웹(FR-COM-008): 비밀 없으면 없음 · 들어오기 · 목록 · 답(주인 폰에 답 온 표시) · 상태 ·
자주 묻는 질문 · 접속 기록 · 메일."""

import json

import sqlalchemy as sa

from tests.conftest import SECRET
from tests.test_support import _ask, _bug, _session

ADMIN = "admin-test-secret"


def _admin(client, monkeypatch) -> dict:  # noqa: ANN001
    monkeypatch.setenv("DANA_ADMIN_SECRET", ADMIN)
    from dana import config

    config.settings.cache_clear()
    r = client.post("/admin/login", data={"secret": ADMIN}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/admin/support"
    cookie = r.headers["set-cookie"].split(";")[0]
    assert "HttpOnly" in r.headers["set-cookie"] and "SameSite=strict" in r.headers["set-cookie"]
    return {"Cookie": cookie}


def test_admin_off_without_secret(client):  # noqa: ANN001
    assert client.get("/admin/login").status_code == 404
    assert client.get("/admin/support").status_code == 404


def test_admin_flow(family, monkeypatch):  # noqa: ANN001
    mom, client = family["mom"], family["client"]
    q = _ask(mom)
    b = _bug(mom)
    # 잘못된 비밀 · 쿠키 없음
    monkeypatch.setenv("DANA_ADMIN_SECRET", ADMIN)
    from dana import config

    config.settings.cache_clear()
    assert (
        client.post("/admin/login", data={"secret": "x"}, follow_redirects=False).headers["location"] == "/admin/login"
    )
    assert client.get("/admin/support", follow_redirects=False).status_code == 303
    h = _admin(client, monkeypatch)

    page = client.get("/admin/support", headers=h).text
    assert q["ref_no"] in page and b["ref_no"] in page and "urgent" in page
    one = client.get(f"/admin/support/{b['id']}", headers=h).text
    assert "아침 8:00 알림이 안 울렸어요" in one and "Pixel 7" in one and "사진 1" in one
    pid = one.split("/photo/")[1].split("'")[0]
    pic = client.get(f"/admin/support/{b['id']}/photo/{pid}", headers=h)
    assert pic.status_code == 200 and pic.headers["content-type"] == "image/png" and pic.content.startswith(b"\x89PNG")

    r = client.post(
        f"/admin/support/{q['id']}/reply", data={"body": "더보기 › 알림에서 바꿔요"}, headers=h, follow_redirects=False
    )
    assert r.status_code == 303
    mine = mom.c.get("/v1/support/tickets", headers=mom.h).json()
    assert mine["new_answers"] == 1
    d = mom.c.get(f"/v1/support/tickets/{q['id']}", headers=mom.h).json()
    assert d["status"] == "answered" and d["messages"][-1] == d["messages"][-1] | {"author": "operator"}
    r = client.post(f"/admin/support/{b['id']}/status", data={"status": "fixed"}, headers=h, follow_redirects=False)
    assert r.status_code == 303, r.text
    assert mom.c.get(f"/v1/support/tickets/{b['id']}", headers=mom.h).json()["status"] == "fixed"

    # 자주 묻는 질문: 더하기 · 가져오기 · 내보내기 → 앱이 받음
    client.post(
        "/admin/faq",
        data={
            "id": "alarm-silent",
            "category": "alarm",
            "question": "약 알림이 안 울려요",
            "answer": "배터리",
            "order": 1,
            "published": "1",
        },
        headers=h,
    )
    items = [{"id": "new-phone", "category": "start", "question": "폰을 바꾸면?", "answer": "옮기기", "order": 1}]
    client.post("/admin/faq/import", data={"data": json.dumps(items)}, headers=h)
    out = client.get("/admin/faq/export", headers=h).json()
    assert {x["id"] for x in out} == {"alarm-silent", "new-phone"}
    assert {x["id"] for x in mom.c.get("/v1/faq", headers=mom.h).json()["items"]} == {"alarm-silent", "new-phone"}
    assert "도움 됨 0" in client.get("/admin/faq", headers=h).text

    log = client.get("/admin/log", headers=h).text
    actions = ("denied", "login_fail", "login", "list", "view", "photo", "reply", "status:fixed", "faq_save")
    for action in (*actions, "faq_import"):
        assert f"<td>{action}</td>" in log, action
    assert q["ref_no"] in log


def test_mail_urgent_now_and_daily_digest(family, monkeypatch):  # noqa: ANN001
    mom, client = family["mom"], family["client"]
    sent: list[tuple[str, str]] = []
    from dana import mailer

    monkeypatch.setattr(mailer, "send", lambda s, b: sent.append((s, b)) or True)
    b = _bug(mom)  # 약 알림 → 바로
    assert len(sent) == 1 and b["ref_no"] in sent[0][0]
    assert "알림이 안 울렸어요" not in sent[0][1]  # 내용은 메일에 없음
    _bug(mom, category="screen")  # 화면 → 묶음
    q = _ask(mom)
    assert len(sent) == 1

    from datetime import UTC, datetime

    from dana import support
    from dana.access import bypass

    nine = datetime(2030, 1, 2, 1, 0, tzinfo=UTC)  # 서울 10:00
    with _session() as s, bypass(s):
        assert support.digest(s, nine) == 2
        assert support.digest(s, nine) == 0  # 같은 날 두 번 안 보냄
        s.commit()
    assert len(sent) == 2 and q["ref_no"] in sent[1][1] and b["ref_no"] not in sent[1][1]
    assert "알림 소리" not in sent[1][1]
    # tick도 부름(이미 오늘 보냄 → 0)
    r = client.post("/internal/jobs/tick", headers={"X-Dana-Internal": SECRET})
    assert "support_digest" in r.json()
    with _session() as s:
        assert s.execute(sa.text("SELECT count(*) FROM admin_access_log")).scalar() == 0
