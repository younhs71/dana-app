"""B6 공지 · 홈 배너 · 문서 판 · 문의 해결자(F-04 · F-07). 예시 글은 지어낸 것."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from tests.test_admin_a0 import admin  # noqa: F401
from tests.test_people_sync import Phone
from tests.test_support import _ask, _session


def _seed():  # noqa: ANN202
    from dana.access import bypass
    from scripts.seed_notices import seed

    with _session() as s, bypass(s):
        seed(s)
        s.commit()


def test_notices_list_read_and_since(family):  # noqa: ANN001
    mom, client = family["mom"], family["client"]
    _seed()
    r = mom.c.get("/v1/notices", headers=mom.h).json()
    assert len(r["items"]) == 3 and r["unread"] == 3
    assert r["items"][0]["pinned"] and r["items"][0]["important"]  # 고정 · 중요가 맨 위
    nid = r["items"][0]["id"]
    assert mom.c.post(f"/v1/notices/{nid}/read", headers=mom.h).status_code == 204
    assert mom.c.post(f"/v1/notices/{nid}/read", headers=mom.h).status_code == 204  # 두 번 읽어도 한 줄
    again = mom.c.get("/v1/notices", headers=mom.h).json()
    assert again["unread"] == 2 and [x["read"] for x in again["items"]][0] is True
    # 읽음은 사람마다: 다른 사람은 그대로 안 읽음
    other = Phone(client)
    other.post("/v1/me/person", {"display_name": "다른 사람", "birth_year": 1980}, 201)
    assert other.c.get("/v1/notices", headers=other.h).json()["unread"] == 3
    assert mom.c.post(f"/v1/notices/{uuid.uuid4()}/read", headers=mom.h).status_code == 404
    # since: 숨긴 공지는 published=false로 와서 폰이 지운다
    from dana.models import Notice

    with _session() as s:
        n = s.get(Notice, nid)
        n.published, n.updated_at = False, datetime.now(UTC) + timedelta(seconds=5)
        s.commit()
    since = (datetime.now(UTC) + timedelta(seconds=2)).isoformat()
    delta = mom.c.get("/v1/notices", params={"since": since}, headers=mom.h).json()["items"]
    assert [(x["id"], x["published"]) for x in delta] == [(nid, False)]


def test_banners_max3_period_and_off(family):  # noqa: ANN001
    mom = family["mom"]
    _seed()
    from dana.models import Banner

    now = datetime.now(UTC)
    with _session() as s:
        for i in range(4):
            s.add(
                Banner(
                    id=str(uuid.uuid4()), title=f"견본 {i}", link="MN1", starts_at=now - timedelta(days=1), ord=i + 1
                )
            )
        s.add(
            Banner(
                id=str(uuid.uuid4()),
                title="끝난 것",
                starts_at=now - timedelta(days=9),
                ends_at=now - timedelta(days=1),
            )
        )
        s.add(Banner(id=str(uuid.uuid4()), title="꺼 둔 것", starts_at=now - timedelta(days=1), status="off"))
        s.commit()
    items = mom.c.get("/v1/home/banners", headers=mom.h).json()["items"]
    assert (
        len(items) == 3 and items[0]["link"] == "MN1" and "끝난 것" not in str(items) and "꺼 둔 것" not in str(items)
    )


def test_banner_metrics_only_banner_id(family):  # noqa: ANN001
    mom = family["mom"]
    for name, props in (
        ("banner_view", {"banner": "abc-123", "name": "엄마"}),
        ("banner_close", {"banner": "abc-123", "days": "7"}),
    ):
        mom.post("/v1/metrics", {"name": name, "props": props}, 204)
    import sqlalchemy as sa

    from dana.schema import TABLES

    with _session() as s:
        got = [r.props for r in s.execute(sa.select(TABLES["metric_event"]).order_by(TABLES["metric_event"].c.name))]
    assert {"banner": "abc-123"} in got and {"banner": "abc-123", "days": "7"} in got
    assert all("name" not in p for p in got)


@pytest.mark.scenario("IT-V4-006N")
def test_docs_from_policy_doc_and_pending(family):  # noqa: ANN001
    mom, client = family["mom"], family["client"]
    # 첫 판은 파일에서(문서 판 줄이 없어도 읽힌다)
    d = client.get("/v1/docs/privacy").json()
    assert d["version"] and d["changes"] == "" and d["reconsent_required"] is False
    assert mom.c.get("/v1/consents/pending", headers=mom.h).json()["items"] == []
    from dana.models import PolicyDoc

    with _session() as s:
        s.add(
            PolicyDoc(
                id=str(uuid.uuid4()),
                kind="privacy",
                version="1.3",
                effective="2999-01-01",
                title="개인정보 처리방침",
                body="새 본문",
                changes="3. 보관 · 지우기 — 문의 글은 1년 둬요",
                reconsent_required=True,
                created_at=datetime.now(UTC),
            )
        )
        s.commit()
    new = client.get("/v1/docs/privacy").json()
    assert new["version"] == "1.3" and "1년" in new["changes"] and new["reconsent_required"] is True
    # 동의한 적 없는 사람은 대상이 아니다. 예전 판에 동의한 사람은 대상
    from tests.test_people_sync import iso, nid, up

    row = {
        "id": nid(),
        "person_id": family["me"],
        "given_by": family["me"],
        "kind": "sensitive",
        "granted": True,
        "method": "screen_check",
        "text_version": "0.1-draft",
        "at": iso(datetime.now(UTC)),
    }
    assert mom.push(up("consent", row))[0]["status"] in ("ok", "conflict")
    items = mom.c.get("/v1/consents/pending", headers=mom.h).json()["items"]
    assert [x["version"] for x in items] == ["1.3"] and "1년" in items[0]["changes"]
    # 새 판에 동의하면(text_version = 새 판) 다시 묻지 않는다
    again = {**row, "id": nid(), "text_version": "1.3", "at": iso(datetime.now(UTC))}
    assert mom.push(up("consent", again))[0]["status"] in ("ok", "conflict")
    assert mom.c.get("/v1/consents/pending", headers=mom.h).json()["items"] == []


@pytest.mark.scenario("IT-V4-014N")
def test_support_resolved_by_and_status_push(family, admin, monkeypatch):  # noqa: ANN001, F811
    mom, client = family["mom"], family["client"]
    q = _ask(mom)
    assert q["resolved_by"] is None
    done = mom.c.post(f"/v1/support/tickets/{q['id']}/resolve", headers=mom.h).json()
    assert done["status"] == "resolved" and done["resolved_by"] == "user"
    q2 = _ask(mom)
    from dana import support
    from dana.access import bypass

    with _session() as s, bypass(s):
        support.set_status(s, q2["id"], "resolved")
        s.commit()
    assert mom.c.get(f"/v1/support/tickets/{q2['id']}", headers=mom.h).json()["resolved_by"] in (None, "operator")
    pushed: list[str] = []
    monkeypatch.setattr(support, "push_owner", lambda db, pid: pushed.append(pid) or 1)
    from tests.test_admin_a0 import HOST, token  # noqa: PLC0415

    h = {"host": HOST, "Cf-Access-Jwt-Assertion": token()}
    q3 = _ask(mom)
    # 관리자 웹 A4: 내부 단계 → 앱 상태. 분류 · 담당(확인 중 바뀜) → 담당(같은 확인 중) → 답 보냄(답함 바뀜)
    for st in ("triage", "assign", "answered"):
        r = client.post(f"/admin/api/support/tickets/{q3['id']}/stage", json={"stage": st}, headers=h)
        assert r.status_code == 200, r.text
    assert len(pushed) == 2  # 확인 중(바뀜) · 답함(바뀜). 같은 상태 반복은 알리지 않음


def test_old_app_gets_new_app_news(family):  # noqa: ANN001
    """UT-C12-U01: 최신 화면 묶음을 못 받는 옛 앱 폰에만 '새 앱이 나왔어요' 소식.

    읽으면 읽음으로 남고 다른 폰 목록은 그대로"""
    from dana.models import AppRelease, WebBundle

    mom = family["mom"]
    _seed()

    def got(app: str) -> dict:
        return mom.c.get("/v1/notices", headers={**mom.h, "X-Dana-App": app}).json()

    base = len(got("n813.w878.b4")["items"])
    with _session() as s:
        s.add(WebBundle(version=1085, sha256="0" * 64, min_bridge=5, signature="x", size=1))
        s.add(
            AppRelease(
                version_code=1072,
                version_name="0.1.1072",
                sha256="0" * 64,
                size=1,
                cert_sha256="AB",
                git_sha="abcdef1",
                status="live",
                published_at=datetime.now(UTC),
            )
        )
        s.commit()
    old = got("n813.w878.b4")
    assert len(old["items"]) == base + 1
    top = old["items"][0]
    assert top["title"] == "새 앱이 나왔어요" and "dana.yoonmaru.com/download" in top["body"] and not top["read"]
    # 새 화면을 받을 수 있는 폰은 홈 · 대화 목록의 안내 줄로 알린다
    assert len(got("n904.w943.b5")["items"]) == base
    for _ in range(2):
        assert mom.c.post(f"/v1/notices/{top['id']}/read", headers=mom.h).status_code == 204
    again = got("n813.w878.b4")
    assert again["items"][0]["read"] is True and again["unread"] == old["unread"] - 1
    assert len(got("n904.w943.b5")["items"]) == base
