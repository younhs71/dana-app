"""오류 신고 자동 처리(설계안 v4.0, 희성님 12/20 09:48 '메일 + 관리자 웹 앱').

시험 ID: AT-AUTO-01~06. 예시 글은 지어낸 것(실명 · 약 이름 없음).
"""

import json

from tests.conftest import SECRET
from tests.test_admin_a0 import HOST, admin, token  # noqa: F401
from tests.test_support import _ask, _bug, _session

H = {"host": HOST}
I = {"X-Dana-Internal": SECRET}  # noqa: E741


def _h() -> dict:
    return H | {"Cf-Access-Jwt-Assertion": token()}


def _mails(monkeypatch) -> list:  # noqa: ANN001
    from dana import mailer

    sent: list = []
    monkeypatch.setattr(mailer, "send", lambda s, b, files=None: sent.append((s, b, files or [])) or True)
    return sent


def test_auto_mail_bug_only_once_with_photo(family, monkeypatch):  # noqa: ANN001
    """AT-AUTO-01: 오류 신고마다 자동 처리용 메일 한 통(글 · 판 · 기종 · 사진), 문의는 안 보냄, 두 번 안 보냄"""
    mom, client = family["mom"], family["client"]
    sent = _mails(monkeypatch)
    b = _bug(mom, category="screen")
    _ask(mom)
    assert sent == []  # 화면 분류는 바로 메일 대상이 아님
    r = client.post("/internal/jobs/tick", headers=I)
    assert r.status_code == 200 and r.json()["auto_mailed"] == 1
    subj, body, files = sent[-1]
    assert subj.startswith("[다나-자동] 오류 신고 " + b["ref_no"])
    assert "아침 8:00 알림이 안 울렸어요" in body and "Pixel 7" in body and "0.1.348" in body
    assert len(files) == 1 and files[0][0] == "image/png" and files[0][1].startswith(b"\x89PNG")
    assert client.post("/internal/jobs/tick", headers=I).json()["auto_mailed"] == 0


def test_auto_mail_waits_when_mail_fails(family, monkeypatch):  # noqa: ANN001
    """AT-AUTO-02: 메일이 안 나가면 표시하지 않고 다음 주기에 다시"""
    from dana import mailer

    mom, client = family["mom"], family["client"]
    monkeypatch.setattr(mailer, "send", lambda *a, **k: False)
    _bug(mom, category="screen")
    assert client.post("/internal/jobs/tick", headers=I).json()["auto_mailed"] == 0
    sent = _mails(monkeypatch)
    assert client.post("/internal/jobs/tick", headers=I).json()["auto_mailed"] == 1 and len(sent) == 1


def test_auto_mail_again_for_added_message(family, monkeypatch):  # noqa: ANN001
    """AT-AUTO-07(명세 v4.122): 보낸 뒤 이어 적은 글 · '아직 이상해요'도 다시 한 통, 새로 붙인 것만 첨부"""
    from tests.test_support import PDF, PHONE, _doc

    mom, client = family["mom"], family["client"]
    sent = _mails(monkeypatch)
    b = _bug(mom, category="screen")
    client.post("/internal/jobs/tick", headers=I)
    more = {"body": "저녁에도 그래요", "attachments": [_doc("a.pdf", PDF)], "device_info": PHONE}
    mom.post(f"/v1/support/tickets/{b['id']}/messages", more, 201)
    assert client.post("/internal/jobs/tick", headers=I).json()["auto_mailed"] == 1
    subj, body, files = sent[-1]
    assert b["ref_no"] in subj and "이어 적은 글" in subj
    assert body.count("새 글") == 1 and "Android 16" in body
    assert [(m, n.rsplit(".")[-1]) for m, _, n in files] == [("application/pdf", "pdf")]
    assert client.post("/internal/jobs/tick", headers=I).json()["auto_mailed"] == 0
    # 고쳤다고 닫힌 뒤 '아직 이상해요'면 다시 접수됨이 되고 메일도 간다
    fixed = {"refs": [b["ref_no"]], "summary": "고침", "pr_no": 1, "deploy_ver": "1"}
    client.post("/internal/auto/fixed", json=fixed, headers=I)
    assert client.post("/internal/jobs/tick", headers=I).json()["auto_mailed"] == 0
    d = mom.post(f"/v1/support/tickets/{b['id']}/messages", {"body": "아직 이상해요"}, 201)
    assert d["status"] == "received"
    assert client.post("/internal/jobs/tick", headers=I).json()["auto_mailed"] == 1


def test_fixed_closes_ticket_and_shows_in_admin(family, admin, monkeypatch):  # noqa: ANN001, F811
    """AT-AUTO-03: CI가 배포 뒤 처리 완료 → 단계 종료 · 결함 · 앱 '고침' · 처리 기록 · 감사, 같은 PR은 한 번만"""
    mom = family["mom"]
    c, _ = admin
    _mails(monkeypatch)
    b = _bug(mom)
    assert c.post("/internal/auto/fixed", json={"refs": [b["ref_no"]], "summary": "x"}).status_code == 403
    body = {"refs": [b["ref_no"], "R-0101-99", "bad"], "summary": "며칠분 칸 숫자만", "pr_no": 281, "deploy_ver": "712"}
    r = c.post("/internal/auto/fixed", json=body, headers=I)
    assert r.status_code == 200, r.text
    assert r.json() == {"done": [b["ref_no"]], "skipped": [], "missing": ["R-0101-99", "BAD"]}
    assert c.post("/internal/auto/fixed", json=body, headers=I).json()["skipped"] == [b["ref_no"]]
    own = mom.c.get(f"/v1/support/tickets/{b['id']}", headers=mom.h).json()
    assert own["status"] == "fixed"
    # 신고한 사람 앱에 처리 내용 · 일시 · 판(PR 번호는 안 줌)
    assert [(f["summary"], f["deploy_ver"]) for f in own["fixes"]] == [("며칠분 칸 숫자만", "712")]
    assert own["fixes"][0]["fixed_at"] and "pr_no" not in own["fixes"][0]
    d = c.get(f"/admin/api/support/tickets/{b['id']}", headers=_h()).json()
    assert d["stage"] == "closed" and d["triage"] == "defect"
    assert len(d["fixes"]) == 1 and d["fixes"][0]["pr_no"] == 281 and d["fixes"][0]["deploy_ver"] == "712"
    import sqlalchemy as sa

    with _session() as s:
        reason = s.execute(sa.text("SELECT reason FROM admin_audit WHERE action = 'ticket_auto_fixed'")).scalar()
    assert "PR #281" in reason and "판 712" in reason and "KST" in reason


def test_question_push_answer_mail(family, admin, monkeypatch):  # noqa: ANN001, F811
    """AT-AUTO-04: 질문 올리기 → 구독한 관리자 웹 앱에 푸시 → 고르기 → 답 메일 · 감사, 같은 키는 한 번만"""
    from dana import webpush

    c, _ = admin
    sent = _mails(monkeypatch)
    pushed: list[str] = []
    monkeypatch.setattr(webpush, "send", lambda ep: pushed.append(ep) or "ok")

    key = c.get("/admin/api/auto/push-key", headers=_h()).json()["public_key"]
    assert key and len(key) == 87  # P-256 압축 안 한 점 65바이트 base64url
    ep = "https://fcm.googleapis.com/fcm/send/abc"
    assert (
        c.post("/admin/api/auto/push-subscribe", json={"endpoint": "https://evil.example/x"}, headers=_h()).status_code
        == 422
    )
    assert c.post("/admin/api/auto/push-subscribe", json={"endpoint": ep}, headers=_h()).status_code == 200

    q = {
        "qkey": "R-1220-04#1",
        "ref_no": "R-1220-04",
        "title": "새벽 0:00 두 장 수정 방법",
        "options": ["가", "나"],
        "recommended": 1,
    }
    r = c.post("/internal/auto/questions", json=q, headers=I)
    assert r.status_code == 200 and r.json()["pushed"] == 1 and pushed == [ep]
    assert c.post("/internal/auto/questions", json=q, headers=I).json()["pushed"] == 0  # 같은 키
    bad = q | {"qkey": "x", "options": ["하나"]}
    assert c.post("/internal/auto/questions", json=bad, headers=I).status_code == 422

    lst = c.get("/admin/api/auto/questions", headers=_h()).json()
    assert lst["open"] == 1 and lst["items"][0]["options"] == ["가", "나"]
    qid = lst["items"][0]["id"]
    a = c.post(f"/admin/api/auto/questions/{qid}/answer", json={"choice": 1}, headers=_h())
    assert a.status_code == 200 and a.json()["status"] == "answered" and a.json()["answer"] == 1
    subj, body, _ = sent[-1]
    assert subj == "[다나-자동] 답 R-1220-04 · 2번" and "R-1220-04#1" in body and "(추천안)" in body
    assert c.get("/admin/api/auto/questions", headers=_h()).json()["open"] == 0
    assert c.post(f"/admin/api/auto/questions/{qid}/answer", json={"choice": 9}, headers=_h()).status_code == 422


def test_gone_subscription_removed(family, admin, monkeypatch):  # noqa: ANN001, F811
    """AT-AUTO-05: 푸시 서비스가 410(구독 끝남)이면 구독을 지운다"""
    from dana import webpush

    c, _ = admin
    monkeypatch.setattr(webpush, "send", lambda ep: "gone")
    c.post("/admin/api/auto/push-subscribe", json={"endpoint": "https://fcm.googleapis.com/x"}, headers=_h())
    assert c.post("/admin/api/auto/push-test", headers=_h()).json()["sent"] == 0
    monkeypatch.setattr(webpush, "send", lambda ep: "ok")
    assert c.post("/admin/api/auto/push-test", headers=_h()).json()["sent"] == 0


def test_vapid_jwt_signs(client):  # noqa: ANN001
    """AT-AUTO-06: 내부 비밀에서 같은 VAPID 키가 나오고 ES256 서명이 공개키로 확인된다 · 허용 주소만"""
    import base64

    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

    from dana import webpush

    def d(x: str) -> bytes:
        return base64.urlsafe_b64decode(x + "=" * (-len(x) % 4))

    assert webpush.public_key() == webpush.public_key()
    jwt = webpush._jwt(webpush._key(), "https://fcm.googleapis.com")
    head, body, sig = jwt.split(".")
    assert json.loads(d(body))["aud"] == "https://fcm.googleapis.com"
    raw = d(sig)
    pub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), d(webpush.public_key()))
    pub.verify(
        encode_dss_signature(int.from_bytes(raw[:32]), int.from_bytes(raw[32:])),
        f"{head}.{body}".encode(),
        ec.ECDSA(hashes.SHA256()),
    )
    assert webpush.allowed("https://fcm.googleapis.com/fcm/send/1")
    assert not webpush.allowed("http://fcm.googleapis.com/x") and not webpush.allowed("https://localhost/x")
    assert webpush.send("https://localhost/x") == "fail"


def test_admin_web_app_files_served(admin, tmp_path):  # noqa: ANN001, F811
    """AT-AUTO-08: 관리자 이름으로 웹 앱 정보 · 서비스 워커를 내려준다(홈 화면 설치)"""
    c, _ = admin
    static = tmp_path / "admin_static"
    (static / "manifest.webmanifest").write_text("{}")
    (static / "sw.js").write_text("//")
    m = c.get("/manifest.webmanifest", headers=H)
    assert m.status_code == 200 and m.headers["content-type"].startswith("application/manifest+json")
    assert c.get("/sw.js", headers=H).headers["cache-control"] == "no-cache"
