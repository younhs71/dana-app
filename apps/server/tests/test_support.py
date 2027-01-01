"""도움·문의(FR-COM-004~008): 내 것만 보임(다른 계정 · 가족 차단) · 자동 정보에 건강 기록 없음 ·
1년 지우기 · 원격 스위치.

예시 사람 · 내용은 지어낸 것.
"""

import base64
import uuid
from datetime import UTC, datetime, timedelta

import pytest
import sqlalchemy as sa

from tests.conftest import SECRET
from tests.test_people_sync import Phone, _child_phone, join, share_ok


def nid() -> str:
    return str(uuid.uuid4())


def _session():  # noqa: ANN202
    from dana.db import session_factory

    return session_factory()()


PNG = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 100).decode()


def _ask(phone: Phone, **over: object) -> dict:
    body = {
        "id": nid(),
        "kind": "question",
        "category": "alarm",
        "title": "알림 소리를 바꾸고 싶어요",
        "body": "아침 알림 소리가 너무 커요",
    } | over
    return phone.post("/v1/support/tickets", body, 201)


def _bug(phone: Phone, **over: object) -> dict:
    body = {
        "id": nid(),
        "kind": "bug",
        "category": "alarm",
        "body": "아침 8:00 알림이 안 울렸어요",
        "target_device": "this",
        "attachments": [{"mime": "image/png", "data": PNG}],
        "device_info": {"app_ver": "0.1.348", "web_ver": "web 035539b", "model": "Pixel 7", "os": "Android 14"},
    } | over
    return phone.post("/v1/support/tickets", body, 201)


def test_ticket_flow_and_only_mine(family):  # noqa: ANN001
    mom, client = family["mom"], family["client"]
    q = _ask(mom)
    assert q["ref_no"].startswith("Q-") and q["ref_no"].endswith("-01") and q["status"] == "received"
    assert q["title"] == "알림 소리를 바꾸고 싶어요"
    b = _bug(mom)
    assert b["ref_no"].startswith("R-") and b["ref_no"].endswith("-01")
    # 같은 id로 다시 보내면(폰 보낼 줄 재시도) 같은 것
    again = mom.post("/v1/support/tickets", {"id": q["id"], "kind": "question", "category": "alarm", "body": "x"}, 201)
    assert again["ref_no"] == q["ref_no"]

    mine = mom.c.get("/v1/support/tickets", headers=mom.h).json()
    assert {x["id"] for x in mine["items"]} == {q["id"], b["id"]} and mine["new_answers"] == 0

    # 다른 계정(따로 가입한 사람)은 목록이 비고, 남의 것을 열 수 없다
    other = Phone(client)
    other.post("/v1/me/person", {"display_name": "다른 사람", "birth_year": 1980}, 201)
    assert other.c.get("/v1/support/tickets", headers=other.h).json()["items"] == []
    r = other.c.get(f"/v1/support/tickets/{q['id']}", headers=other.h)
    assert r.status_code == 404 and r.json()["code"] == "SUP0002"
    r = other.c.post(f"/v1/support/tickets/{q['id']}/resolve", headers=other.h)
    assert r.status_code == 404
    # 남의 id로 새로 만들기도 막힘
    r = other.c.post(
        "/v1/support/tickets",
        json={"id": q["id"], "kind": "question", "category": "alarm", "body": "x"},
        headers=other.h,
    )
    assert r.status_code == 403

    # 가족(같은 아이를 챙기는 다른 보호자)도 못 본다
    share_ok(mom, family["kid"])
    inv = mom.post("/v1/invites", {"person_id": family["kid"], "role": "guardian_phone", "permission": "view"}, 201)
    dad = Phone(client)
    join(dad, {"link_token": inv["link_token"], "name": "아빠"})
    assert dad.c.get("/v1/support/tickets", headers=dad.h).json()["items"] == []

    # 자동 정보: 판 · 기종 · OS만. 건강 기록 · 약 이름 · 병명 칸이 없다
    d = mom.c.get(f"/v1/support/tickets/{b['id']}", headers=mom.h).json()
    assert d["photos"] == 1 and d["target_device"] == "this"
    assert set(d["device_info"]) == {"app_ver", "web_ver", "model", "os", "sent_at", "trail"}
    assert d["messages"][0]["body"] == "아침 8:00 알림이 안 울렸어요"

    # 운영자 답 → 답 온 수 1 → 열면 0 → 더 묻기는 다시 받음 → 해결됐어요
    from dana import support
    from dana.access import bypass
    from dana.models import SupportTicket

    with _session() as s, bypass(s):
        t = s.get(SupportTicket, q["id"])
        assert t is not None
        support.add_message(s, str(t.person_id), t, "operator", "더보기 › 알림 › 소리에서 고를 수 있어요")
        s.commit()
    assert mom.c.get("/v1/support/tickets", headers=mom.h).json()["new_answers"] == 1
    d = mom.c.get(f"/v1/support/tickets/{q['id']}", headers=mom.h).json()
    assert d["status"] == "answered" and [m["author"] for m in d["messages"]] == ["user", "operator"]
    assert mom.c.get("/v1/support/tickets", headers=mom.h).json()["new_answers"] == 0
    more = mom.post(f"/v1/support/tickets/{q['id']}/messages", {"body": "아이 폰도 같나요?"}, 201)
    assert more["status"] == "received" and len(more["messages"]) == 3
    assert mom.post(f"/v1/support/tickets/{q['id']}/resolve", {})["status"] == "resolved"

    # 제목 · 내용은 DB에 평문으로 남지 않는다
    with _session() as s, bypass(s):
        raw = s.execute(sa.text("SELECT body FROM support_message")).scalars().all()
        assert all("알림" not in bytes(x).decode("latin-1", "ignore") for x in raw)


def test_child_phone_has_no_support(family):  # noqa: ANN001
    child = _child_phone(family)
    r = child.c.get("/v1/support/tickets", headers=child.h)
    assert r.status_code == 403
    r = child.c.post(
        "/v1/support/tickets", json={"id": nid(), "kind": "bug", "category": "alarm", "body": "x"}, headers=child.h
    )
    assert r.status_code == 403


def test_bad_category_and_photos(family):  # noqa: ANN001
    mom = family["mom"]
    r = mom.c.post(
        "/v1/support/tickets",
        json={"id": nid(), "kind": "question", "category": "screen", "body": "x"},
        headers=mom.h,
    )
    assert r.status_code == 422  # '화면'은 오류 신고 분류
    many = [{"mime": "image/png", "data": PNG}] * 6  # 신고는 5개까지(support_file_max, 명세 v4.122)
    r = mom.c.post(
        "/v1/support/tickets",
        json={"id": nid(), "kind": "bug", "category": "screen", "body": "x", "attachments": many},
        headers=mom.h,
    )
    assert r.status_code == 413 and r.json()["code"] == "SUP0005"
    big = base64.b64encode(b"0" * (2 * 1024 * 1024 + 1)).decode()
    r = mom.c.post(
        "/v1/support/tickets",
        json={
            "id": nid(),
            "kind": "bug",
            "category": "screen",
            "body": "x",
            "attachments": [{"mime": "image/png", "data": big}],
        },
        headers=mom.h,
    )
    assert r.status_code == 413
    r = mom.c.post(
        "/v1/support/tickets",
        json={"id": nid(), "kind": "question", "category": "use", "body": "x" * 1001},
        headers=mom.h,
    )
    assert r.status_code == 422


def test_switch_off_hides_support(family):  # noqa: ANN001
    mom, client = family["mom"], family["client"]
    assert client.get("/v1/app/version").json()["switches"]["support"] is True
    r = client.post("/internal/app/policy", json={"switches": {"support": False}}, headers={"X-Dana-Internal": SECRET})
    assert r.status_code == 200 and r.json()["switches"]["support"] is False
    assert client.get("/v1/app/version").json()["switches"]["support"] is False
    r = mom.c.get("/v1/support/tickets", headers=mom.h)
    assert r.status_code == 404 and r.json()["code"] == "SUP0001"
    assert mom.c.get("/v1/faq", headers=mom.h).status_code == 404
    # 다시 켜면 그대로
    client.post("/internal/app/policy", json={"switches": {"support": True}}, headers={"X-Dana-Internal": SECRET})
    assert mom.c.get("/v1/support/tickets", headers=mom.h).status_code == 200


@pytest.mark.scenario("IT-Q-007N")
def test_purge_after_a_year(family):  # noqa: ANN001
    mom, client = family["mom"], family["client"]
    old = _bug(mom)
    keep = _ask(mom)
    from dana.access import bypass
    from dana.models import SupportTicket

    with _session() as s, bypass(s):
        s.execute(
            sa.update(SupportTicket)
            .where(SupportTicket.id == old["id"])
            .values(purge_at=datetime.now(UTC) - timedelta(minutes=1))
        )
        s.commit()
    r = client.post("/internal/jobs/tick", headers={"X-Dana-Internal": SECRET})
    assert r.status_code == 200 and r.json()["support_purged"] == 1
    ids = {x["id"] for x in mom.c.get("/v1/support/tickets", headers=mom.h).json()["items"]}
    assert ids == {keep["id"]}
    with _session() as s, bypass(s):
        left = s.execute(sa.text("SELECT count(*) FROM support_attachment")).scalar()
        assert left == 0
    # 1년 기준
    with _session() as s, bypass(s):
        t = s.get(SupportTicket, keep["id"])
        assert t is not None
        made = t.created_at if t.created_at.tzinfo else t.created_at.replace(tzinfo=UTC)
        until = t.purge_at if t.purge_at.tzinfo else t.purge_at.replace(tzinfo=UTC)
        assert until - made == timedelta(days=365)


def test_faq_read_and_feedback(family):  # noqa: ANN001
    mom = family["mom"]
    from dana.models import FaqFeedback, FaqItem

    now = datetime.now(UTC)
    with _session() as s:
        s.execute(sa.delete(FaqItem))  # 처음 글(0086)을 비우고 이 시험의 두 줄만 본다
        s.add(
            FaqItem(
                id="alarm-silent",
                category="alarm",
                question="약 알림이 안 울려요",
                answer="1. 배터리 제한 풀기",
                ord=1,
                published=True,
                updated_at=now,
            )
        )
        s.add(
            FaqItem(
                id="old", category="start", question="숨긴 질문", answer="-", ord=2, published=False, updated_at=now
            )
        )
        s.commit()
    out = mom.c.get("/v1/faq", headers=mom.h).json()
    assert [x["id"] for x in out["items"]] == ["alarm-silent"] and out["server_time"]
    since = (now - timedelta(seconds=1)).isoformat()
    later = mom.c.get("/v1/faq", params={"since": since}, headers=mom.h).json()["items"]
    assert {x["id"]: x["published"] for x in later} == {"alarm-silent": True, "old": False}
    r = mom.c.post("/v1/faq/alarm-silent/feedback", json={"helpful": True}, headers=mom.h)
    assert r.status_code == 204
    assert mom.c.post("/v1/faq/none/feedback", json={"helpful": False}, headers=mom.h).status_code == 404
    with _session() as s:
        assert s.scalar(sa.select(sa.func.count()).select_from(FaqFeedback)) == 1


def test_rls_owner_only(family):  # noqa: ANN001
    """PostgreSQL에서는 앱 조건이 빠져도 RLS가 남의 문의를 막는다"""
    mom = family["mom"]
    q = _ask(mom)
    with _session() as s:
        if s.get_bind().dialect.name != "postgresql":
            return
        from dana.access import set_session

        set_session(s, person_ids={family["kid"]}, me=family["kid"], device=None)
        assert s.execute(sa.text("SELECT count(*) FROM support_ticket")).scalar() == 0
        set_session(s, person_ids={family["me"]}, me=family["me"], device=None)
        assert s.execute(sa.text("SELECT id FROM support_ticket")).scalars().all() == [uuid.UUID(q["id"])]


def test_erase_purges_support(family):  # noqa: ANN001
    mom = family["mom"]
    _ask(mom)
    from dana import support
    from dana.access import bypass

    with _session() as s, bypass(s):
        assert support.purge_person(s, family["me"]) == 1
        s.commit()
    assert mom.c.get("/v1/support/tickets", headers=mom.h).json()["items"] == []


# ── 오류 접수 방(C13, 명세 v4.122)


def _doc(name: str, raw: bytes, mime: str = "application/octet-stream") -> dict:
    return {"mime": mime, "name": name, "data": base64.b64encode(raw).decode()}


def _zip(*names: str) -> bytes:
    import io
    import zipfile

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for n in names:
            z.writestr(n, "x")
    return buf.getvalue()


PDF = b"%PDF-1.7\n" + b"0" * 50
PHONE = {"app_ver": "0.1.1500", "web_ver": "web abc1234", "model": "SM-S906N", "os": "Android 16"}


def _room_on(client) -> None:  # noqa: ANN001
    client.post("/internal/app/policy", json={"switches": {"report_room": True}}, headers={"X-Dana-Internal": SECRET})


@pytest.mark.scenario("IT-COM-RR-01")
def test_room_shows_every_report_with_files(family):  # noqa: ANN001
    mom, client = family["mom"], family["client"]
    assert client.get("/v1/app/version").json()["switches"]["report_room"] is False
    r = mom.c.get("/v1/support/room", headers=mom.h)
    assert r.status_code == 404 and r.json()["code"] == "SUP0001"  # 켜기 전에는 없는 것처럼
    _room_on(client)

    old = _bug(mom)  # 신고 화면(X13)에서 보낸 것도 방에 보인다
    _ask(mom)  # 문의는 방에 없다
    mine = _bug(mom, body="", category="other", attachments=[_doc("알림 기록.pdf", PDF)], device_info=PHONE)
    more = {"id": nid(), "body": "저녁에도 그래요", "attachments": [{"mime": "image/png", "data": PNG}]}
    more["device_info"] = PHONE | {"os": "Android 17"}
    d = mom.post(f"/v1/support/tickets/{mine['id']}/messages", more, 201)
    again = mom.post(f"/v1/support/tickets/{mine['id']}/messages", more, 201)  # 폰 재시도: 글도 붙인 것도 한 번만
    assert len(d["files"]) == len(again["files"]) == 2 and len(again["messages"]) == 2

    items = mom.c.get("/v1/support/room", headers=mom.h).json()["items"]
    assert [x["id"] for x in items] == [old["id"], mine["id"]]
    doc, photo = items[1]["files"]
    assert (doc["name"], doc["mime"], doc["size"]) == ("알림 기록.pdf", "application/pdf", len(PDF))
    assert doc["message_id"] == items[1]["messages"][0]["id"] and photo["message_id"] == more["id"]
    assert "phone" not in items[1]["messages"][0]  # 말풍선에는 폰 정보를 보내지 않는다
    got = mom.c.get(f"/v1/support/tickets/{mine['id']}/files/{doc['id']}", headers=mom.h).json()
    assert base64.b64decode(got["data"]) == PDF

    # 남은 볼 수 없다. 다른 접수의 번호로도 열리지 않는다
    other = Phone(client)
    other.post("/v1/me/person", {"display_name": "다른 사람", "birth_year": 1980}, 201)
    assert other.c.get("/v1/support/room", headers=other.h).json()["items"] == []
    url = f"/v1/support/tickets/{mine['id']}/files/{doc['id']}"
    assert other.c.get(url, headers=other.h).status_code == 404
    assert mom.c.get(f"/v1/support/tickets/{old['id']}/files/{doc['id']}", headers=mom.h).status_code == 404

    # 문서 이름 · 내용은 DB에 평문으로 남지 않고, 글마다 보낸 때의 폰이 남는다
    from dana import support
    from dana.access import bypass

    with _session() as s, bypass(s):
        raw = s.execute(sa.text("SELECT name FROM support_attachment WHERE name IS NOT NULL")).scalars().all()
        assert raw and all("알림".encode() not in bytes(x) for x in raw)
        phones = support.phones(s, mine["id"])
        assert [phones[m["id"]]["os"] for m in items[1]["messages"]] == ["Android 16", "Android 17"]


@pytest.mark.scenario("IT-COM-RR-02")
def test_files_kind_and_size(family):  # noqa: ANN001
    mom = family["mom"]

    def send(*files: dict, **over: object) -> int:
        body = {"id": nid(), "kind": "bug", "category": "other", "body": "x", "attachments": list(files)} | over
        return mom.c.post("/v1/support/tickets", json=body, headers=mom.h).status_code

    ole = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"0" * 20
    assert send(_doc("a.hwp", ole), _doc("b.hwpx", _zip("Contents/section0.xml")), _doc("c.txt", b"ok")) == 201
    assert send(_doc("a.docx", _zip("word/document.xml")), _doc("b.xlsx", _zip("xl/workbook.xml"))) == 201
    # 매크로 · 압축 · 설치 파일 · 이름만 바꾼 것 · 동영상
    assert send(_doc("a.docx", _zip("word/document.xml", "word/vbaProject.bin"))) == 422
    for name in ("a.zip", "a.apk", "a.docm", "이름없음", "a.docx", "a.pdf"):
        assert send(_doc(name, _zip("x/y"))) == 422, name
    assert send(_doc("a.txt", b"MZ\0\0")) == 422
    assert send(_doc("a.mp4", b"0000ftyp", "video/mp4")) == 422
    # 개수 · 문서 크기 · 합계
    assert send(*[_doc("a.pdf", PDF)] * 5) == 201
    assert send(*[_doc("a.pdf", PDF)] * 6) == 413
    assert send(_doc("a.pdf", PDF + b"0" * (5 * 1024 * 1024))) == 413
    assert send(*[_doc("a.pdf", PDF + b"0" * (4 * 1024 * 1024))] * 3) == 413
    # 글도 붙인 것도 없으면 안 됨, 문의에는 문서를 붙일 수 없음
    assert send(body=" ") == 422
    assert send(_doc("a.pdf", PDF), kind="question") == 413


@pytest.mark.scenario("IT-COM-RR-03")
def test_category_later_and_urgent_mail(family, monkeypatch):  # noqa: ANN001
    mom = family["mom"]
    from dana import support

    sent: list[str] = []
    monkeypatch.setattr(support, "notify_new", lambda x: sent.append(x["ref_no"]))
    b = _bug(mom, category="other")
    sent.clear()
    url = f"/v1/support/tickets/{b['id']}/category"
    assert mom.post(url, {"category": "screen"})["category"] == "screen" and sent == []
    assert mom.post(url, {"category": "alarm"})["category"] == "alarm" and sent == [b["ref_no"]]
    mom.post(url, {"category": "record"})
    assert len(sent) == 1  # 이미 바로 알린 접수는 다시 알리지 않음
    assert mom.c.post(url, json={"category": "use"}, headers=mom.h).status_code == 422


@pytest.mark.scenario("IT-COM-RR-04")
def test_files_purged_after_fixed_or_90_days(family):  # noqa: ANN001
    mom, client = family["mom"], family["client"]
    _room_on(client)
    from dana.access import bypass
    from dana.models import SupportAttachment, SupportTicket

    fixed, late, fresh, legacy = (_bug(mom, attachments=[_doc("a.pdf", PDF)])["id"] for _ in range(4))
    now = datetime.now(UTC)
    with _session() as s, bypass(s):
        s.execute(
            sa.update(SupportTicket)
            .where(SupportTicket.id == fixed)
            .values(stage="closed", status="fixed", updated_at=now - timedelta(days=31))
        )
        s.execute(
            sa.update(SupportTicket)
            .where(SupportTicket.id == fresh)
            .values(stage="closed", status="fixed", updated_at=now - timedelta(days=29))
        )
        s.execute(
            sa.update(SupportAttachment)
            .where(SupportAttachment.ticket_id.in_([late, legacy]))
            .values(created_at=now - timedelta(days=91))
        )
        # 0083 전에 받은 사진은 어느 글에 붙었는지 없다 → 전에 알린 대로 1년
        s.execute(sa.update(SupportAttachment).where(SupportAttachment.ticket_id == legacy).values(message_id=None))
        s.commit()
    r = client.post("/internal/jobs/tick", headers={"X-Dana-Internal": SECRET})
    assert r.json()["support_files_purged"] == 2
    files = {x["id"]: x["files"][0] for x in mom.c.get("/v1/support/room", headers=mom.h).json()["items"]}
    assert {k: v["purged"] for k, v in files.items()} == {fixed: True, late: True, fresh: False, legacy: False}
    assert files[fixed]["name"] is None
    r = mom.c.get(f"/v1/support/tickets/{fixed}/files/{files[fixed]['id']}", headers=mom.h)
    assert r.status_code == 404
    r = client.post("/internal/jobs/tick", headers={"X-Dana-Internal": SECRET})
    assert r.json()["support_files_purged"] == 0


def test_faq_seed_0086(family):  # noqa: ANN001
    """처음 글 16개가 게시된 채 앱에 간다(id는 시험 서버 씨앗 · 관리자 글과 겹치지 않게 base-)"""
    items = family["mom"].c.get("/v1/faq", headers=family["mom"].h).json()["items"]
    assert len(items) == 16 and all(x["id"].startswith("base-") and x["published"] for x in items)
    assert {x["category"] for x in items} == {"start", "alarm", "record", "family", "child", "privacy"}
    # 0087: 초대 · 아이 폰 답은 새 더보기의 메뉴 이름
    answers = {x["id"]: x["answer"] for x in items}
    for fid in ("base-family-invite", "base-child-link"):
        assert "더보기 › 가족(보호자) 연결 › " in answers[fid]
