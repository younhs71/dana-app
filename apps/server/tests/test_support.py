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
from tests.test_people_sync import Phone, _child_phone, share_ok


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
    dad.post("/v1/invites/accept", {"link_token": inv["link_token"], "me": {"display_name": "아빠"}})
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
    many = [{"mime": "image/png", "data": PNG}] * 4
    r = mom.c.post(
        "/v1/support/tickets",
        json={"id": nid(), "kind": "bug", "category": "screen", "body": "x", "attachments": many},
        headers=mom.h,
    )
    assert r.status_code == 413 and r.json()["code"] == "SUP0003"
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
