"""관리자 웹 A4 문의 · FAQ(SRV-ADM-07 · 08 · 18 · 19, 관리자 와이어프레임 v4.2 N7-1 · N7-2 · F2-1).

시험 ID: AT-ADM-N7-1-01~ · AT-ADM-N7-2-01~ · AT-ADM-F2-1-01~. 옛 /admin(공용 비밀)은 지웠고, 메일 알림은 그대로.
"""

import base64

import sqlalchemy as sa

from tests.conftest import SECRET
from tests.test_admin_a0 import HOST, admin, token  # noqa: F401
from tests.test_support import _ask, _bug, _session

H = {"host": HOST}


def _h() -> dict:
    return H | {"Cf-Access-Jwt-Assertion": token()}


def _audit() -> list[tuple[str, str]]:
    with _session() as s:
        return [(a, r) for a, r in s.execute(sa.text("SELECT action, reason FROM admin_audit ORDER BY at"))]


def test_old_admin_gone(client):  # noqa: ANN001
    """AT-ADM-N7-1-01 · D-A5: 옛 /admin 페이지와 비밀 들어오기는 없다"""
    for path in ("/admin/login", "/admin/support", "/admin/faq", "/admin/log"):
        assert client.get(path).status_code == 404, path
    assert client.post("/admin/login", data={"secret": "x"}).status_code in (404, 405)


def test_inbox_reply_stage_meta(family, admin):  # noqa: ANN001, F811
    """AT-ADM-N7-1-02~06: 목록(안 끝난 것 먼저 · 내용 없음) · 상세 · 답 → 앱 X12b · 단계 → 앱 상태 · 감사"""
    mom = family["mom"]
    c, _ = admin
    q = _ask(mom)
    b = _bug(mom)
    # 다른 이름으로는 없음
    assert c.get("/admin/api/support/tickets", headers={"Cf-Access-Jwt-Assertion": token()}).status_code == 404
    assert c.get("/admin/api/support/tickets", headers=H).status_code == 401

    r = c.get("/admin/api/support/tickets", headers=_h())
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["waiting"] == 2 and {x["ref_no"] for x in body["items"]} == {q["ref_no"], b["ref_no"]}
    assert "알림" not in r.text.replace("alarm", "")  # 목록에 내용 없음
    bug = next(x for x in body["items"] if x["kind"] == "bug")
    assert bug["urgent"] and bug["stage"] == "received"
    assert c.get("/admin/api/support/tickets?kind=question", headers=_h()).json()["items"][0]["ref_no"] == q["ref_no"]
    assert [
        x["ref_no"] for x in c.get(f"/admin/api/support/tickets?q={b['ref_no'][:6]}", headers=_h()).json()["items"]
    ] == [b["ref_no"]]

    d = c.get(f"/admin/api/support/tickets/{b['id']}", headers=_h()).json()
    assert d["messages"][0]["body"] == "아침 8:00 알림이 안 울렸어요" and d["device_info"]["model"] == "Pixel 7"
    assert len(d["photos"]) == 1
    pic = c.get(f"/admin/api/support/tickets/{b['id']}/photos/{d['photos'][0]}", headers=_h())
    assert pic.status_code == 200 and pic.content.startswith(b"\x89PNG")
    assert c.get(f"/admin/api/support/tickets/{q['id']}/photos/{d['photos'][0]}", headers=_h()).status_code == 404

    # 문서(C13a): 화면 안에서 열지 않고 내려받는다. 이어 적은 글에는 그때의 폰이 붙는다
    doc = {"mime": "text/plain", "name": "알림 기록.txt", "data": base64.b64encode("적은 글".encode()).decode()}
    info = {"app_ver": "앱 1500 · 화면 1500", "model": "Pixel 8"}
    more = {"body": "저녁에도요", "attachments": [doc], "device_info": info}
    mom.post(f"/v1/support/tickets/{b['id']}/messages", more, 201)
    d = c.get(f"/admin/api/support/tickets/{b['id']}", headers=_h()).json()
    f = next(x for x in d["files"] if x["name"])
    assert f["name"] == "알림 기록.txt" and f["id"] not in d["photos"]
    assert d["messages"][1]["phone"]["model"] == "Pixel 8"
    got = c.get(f"/admin/api/support/tickets/{b['id']}/photos/{f['id']}", headers=_h())
    assert got.content.decode() == "적은 글" and got.headers["x-content-type-options"] == "nosniff"
    assert got.headers["content-disposition"].startswith("attachment;")

    # 답 → 앱: 답함 · 새 답 1
    r = c.post(f"/admin/api/support/tickets/{q['id']}/reply", json={"body": "더보기 › 알림에서 바꿔요"}, headers=_h())
    assert r.status_code == 200 and r.json()["stage"] == "answered" and r.json()["status"] == "answered"
    assert mom.c.get("/v1/support/tickets", headers=mom.h).json()["new_answers"] == 1
    # 더 묻기 → 다시 받음(단계도)
    mom.post(f"/v1/support/tickets/{q['id']}/messages", {"body": "고맙습니다 하나 더요"}, 201)
    assert c.get(f"/admin/api/support/tickets/{q['id']}", headers=_h()).json()["stage"] == "received"
    # 사용자가 해결됐어요 → 종료
    mom.post(f"/v1/support/tickets/{q['id']}/resolve", {}, 200)
    one = c.get(f"/admin/api/support/tickets/{q['id']}", headers=_h()).json()
    assert one["stage"] == "closed" and one["resolved_by"] == "user"

    # 오류 신고: 분류 · 담당 → 단계 조치(확인 중) → 종료(결함이면 고침)
    r = c.post(
        f"/admin/api/support/tickets/{b['id']}/meta", json={"assignee": "OCR 세션", "triage": "defect"}, headers=_h()
    )
    assert r.json()["assignee"] == "OCR 세션" and r.json()["triage"] == "defect"
    assert c.post(f"/admin/api/support/tickets/{b['id']}/meta", json={"triage": "bad"}, headers=_h()).status_code == 422
    r = c.post(f"/admin/api/support/tickets/{b['id']}/stage", json={"stage": "action"}, headers=_h())
    assert r.json()["status"] == "checking"
    assert mom.c.get(f"/v1/support/tickets/{b['id']}", headers=mom.h).json()["status"] == "checking"
    r = c.post(f"/admin/api/support/tickets/{b['id']}/stage", json={"stage": "closed"}, headers=_h())
    assert r.json()["status"] == "fixed" and r.json()["resolved_by"] is None
    # 분류를 개선으로 바꾸면 종료 상태가 해결됨(운영자)으로
    r = c.post(f"/admin/api/support/tickets/{b['id']}/meta", json={"triage": "improve"}, headers=_h())
    assert r.json()["status"] == "resolved" and r.json()["resolved_by"] == "operator"
    assert c.post(f"/admin/api/support/tickets/{b['id']}/stage", json={"stage": "x"}, headers=_h()).status_code == 422

    acts = [a for a, _ in _audit()]
    for a in ("ticket_photo_view", "ticket_reply", "ticket_meta", "ticket_stage"):
        assert a in acts, a
    assert all(r.strip() for _, r in _audit())  # 이유 자동 채움
    with _session() as s:
        seen = [x for (x,) in s.execute(sa.text("SELECT action FROM admin_access_log"))]
    assert "ticket_view" in seen and "ticket_list" in seen


def test_faq_draft_publish_version(family, admin):  # noqa: ANN001, F811
    """AT-ADM-N7-2-01~05: 초안은 앱에 안 감 · 게시하면 판 +1 · 고치는 동안 앞 판 그대로 · 내리기 · 도움 비율 · 백업"""
    mom = family["mom"]
    c, _ = admin
    with _session() as db:
        db.execute(sa.text("DELETE FROM faq_item"))  # 처음 글(0086)을 비우고 이 시험의 글만 본다
        db.commit()
    new = {"id": "alarm-silent", "category": "alarm", "order": 1, "question": "약 알림이 안 울려요", "answer": "배터리"}
    r = c.post("/admin/api/faq", json=new, headers=_h())
    assert r.status_code == 200, r.text
    assert r.json()["version"] == 0 and r.json()["draft"] and not r.json()["published"]
    assert mom.c.get("/v1/faq", headers=mom.h).json()["items"] == []
    r = c.post("/admin/api/faq/alarm-silent/publish", headers=_h())
    assert r.json()["version"] == 1 and r.json()["published"] and not r.json()["draft"]
    assert [x["answer"] for x in mom.c.get("/v1/faq", headers=mom.h).json()["items"]] == ["배터리"]
    # 고치기(초안) → 앱은 앞 판 그대로
    c.post("/admin/api/faq", json=new | {"answer": "배터리 제한 풀기"}, headers=_h())
    assert [x["answer"] for x in mom.c.get("/v1/faq", headers=mom.h).json()["items"]] == ["배터리"]
    assert c.post("/admin/api/faq/alarm-silent/publish", headers=_h()).json()["version"] == 2
    assert [x["answer"] for x in mom.c.get("/v1/faq", headers=mom.h).json()["items"]] == ["배터리 제한 풀기"]
    # 도움 비율: 5명 중 2명 안 됨(40%) → 주황
    for helpful in (True, True, True, False, False):
        mom.post("/v1/faq/alarm-silent/feedback", {"helpful": helpful}, 204)
    row = c.get("/admin/api/faq", headers=_h()).json()["items"][0]
    assert (row["helpful"], row["not_helpful"], row["warn"]) == (3, 2, True)
    # 내리기
    assert not c.post("/admin/api/faq/alarm-silent/unpublish", headers=_h()).json()["published"]
    # 잘못된 값
    assert c.post("/admin/api/faq", json=new | {"category": "x"}, headers=_h()).status_code == 422
    assert c.post("/admin/api/faq", json=new | {"id": "A B"}, headers=_h()).status_code == 422
    # 백업: 내보내기 · 가져오기(초안으로만)
    out = c.get("/admin/api/faq/export", headers=_h()).json()
    assert [x["id"] for x in out] == ["alarm-silent"] and out[0]["version"] == 2
    items = [{"id": "new-phone", "category": "start", "question": "폰을 바꾸면?", "answer": "옮기기", "order": 3}]
    assert c.post("/admin/api/faq/import", json=items, headers=_h()).json() == {"imported": 1}
    got = {x["id"]: x for x in c.get("/admin/api/faq", headers=_h()).json()["items"]}
    assert got["new-phone"]["draft"] and not got["new-phone"]["published"]
    assert c.post("/admin/api/faq/import", json=[{"id": "x"}], headers=_h()).status_code == 422
    acts = {a for a, _ in _audit()}
    assert {"faq_save", "faq_publish", "faq_unpublish", "faq_export", "faq_import"} <= acts


def test_words_check(admin):  # noqa: F811
    """AT-ADM-N7-2-06: 금지어 검사 — 약 이름 사전 · 복용 판단 · 함량(경고만)"""
    c, _ = admin
    with _session() as s:
        s.execute(
            sa.text(
                "INSERT INTO drug_item (item_seq, item_name, name_key, chosung, canceled, seen_run, updated_at) "
                "VALUES ('A-1', '해나정 5mg', '해나정5mg', 'ㅎㄴㅈ', false, 0, CURRENT_TIMESTAMP)"
            )
        )
        s.commit()
    r = c.post("/admin/api/words/check", json={"text": "해나 5mg을 반으로 나눠 드세요"}, headers=_h())
    kinds = {(h["kind"], h["word"]) for h in r.json()["hits"]}
    assert ("judge", "드세요") in kinds and ("dose", "5mg") in kinds
    r = c.post("/admin/api/words/check", json={"text": "해나정 문의 주셔서 고마워요"}, headers=_h())
    assert ("drug", "해나정") in {(h["kind"], h["word"]) for h in r.json()["hits"]}
    clean = "더보기 › 알림 › 배터리 제한 풀기를 눌러 주세요"
    assert c.post("/admin/api/words/check", json={"text": clean}, headers=_h()).json() == {"hits": []}


def test_mail_urgent_now_and_daily_digest(family, monkeypatch):  # noqa: ANN001
    """옛 test_support_admin에서 옮김: 약 알림 · 기록 신고는 바로 메일, 그 밖은 하루 한 번(내용 없음)"""
    mom, client = family["mom"], family["client"]
    sent: list[tuple[str, str]] = []
    from dana import mailer

    monkeypatch.setattr(mailer, "send", lambda s, b, *_: sent.append((s, b)) or True)
    b = _bug(mom)
    assert len(sent) == 1 and b["ref_no"] in sent[0][0]
    assert "알림이 안 울렸어요" not in sent[0][1]
    _bug(mom, category="screen")
    q = _ask(mom)
    assert len(sent) == 1

    from datetime import UTC, datetime

    from dana import support
    from dana.access import bypass

    nine = datetime(2030, 1, 2, 1, 0, tzinfo=UTC)
    with _session() as s, bypass(s):
        assert support.digest(s, nine) == 2
        assert support.digest(s, nine) == 0
        s.commit()
    assert len(sent) == 2 and q["ref_no"] in sent[1][1] and b["ref_no"] not in sent[1][1]
    r = client.post("/internal/jobs/tick", headers={"X-Dana-Internal": SECRET})
    assert "support_digest" in r.json()


def test_migration_0034_keeps_old_rows(family):  # noqa: ANN001
    """D-A5 이관 확인: 옛 /admin이 쓰던 문의 · FAQ 줄이 0034 뒤에도 그대로, 단계 · 판은 지금 상태에서 채움"""
    from alembic import command
    from alembic.config import Config

    from dana.access import bypass

    mom = family["mom"]
    q = _ask(mom)
    b = _bug(mom)
    cfg = Config("alembic.ini")
    command.downgrade(cfg, "0030")
    with _session() as s, bypass(s):
        s.execute(sa.text("UPDATE support_ticket SET status = 'fixed' WHERE ref_no = :r"), {"r": b["ref_no"]})
        s.execute(
            sa.text(
                "INSERT INTO faq_item (id, category, question, answer, ord, published, updated_at) VALUES "
                "('old-1', 'alarm', '옛 질문', '옛 답', 1, true, CURRENT_TIMESTAMP), "
                "('old-2', 'start', '숨긴 질문', '답', 2, false, CURRENT_TIMESTAMP)"
            )
        )
        s.commit()
    command.upgrade(cfg, "head")
    with _session() as s, bypass(s):
        got = dict(s.execute(sa.text("SELECT ref_no, stage FROM support_ticket")).all())
        faq = dict(s.execute(sa.text("SELECT id, version FROM faq_item WHERE id LIKE 'old-%'")).all())
    assert got == {q["ref_no"]: "received", b["ref_no"]: "closed"}
    assert faq == {"old-1": 1, "old-2": 0}
