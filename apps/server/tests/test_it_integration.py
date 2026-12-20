"""통합 시나리오(IT-*) 서버 확인 4차: 문의 메일·조회 · 새 폰 번호 · 초대 코드 · 동의 · 가족 권한."""

from datetime import UTC, datetime, timedelta

import pytest
import sqlalchemy as sa

from tests.test_admin_a0 import HOST, token
from tests.test_family_erase import _call, _dad
from tests.test_people_sync import Phone, consent_all, iso, nid, rows_of, up
from tests.test_support import _ask, _bug, _session


@pytest.fixture()
def mails(monkeypatch):  # noqa: ANN001, ANN201
    sent: list[tuple[str, str]] = []
    from dana import mailer

    monkeypatch.setattr(mailer, "send", lambda subject, body: sent.append((subject, body)) or True)
    return sent


@pytest.mark.scenario("IT-Q-002N")
def test_alarm_bug_mails_at_once_and_admin_sees_auto_info(family, admin, mails):  # noqa: ANN001, F811
    mom = family["mom"]
    b = _bug(mom)  # 분류 '약 알림'
    assert len(mails) == 1
    subject, body = mails[0]
    assert b["ref_no"] in subject and b["ref_no"] in body and "약 알림" in body
    # 본문에는 접수 번호 · 분류 · 시각뿐: 쓴 글 · 기기 정보가 없다
    assert "안 울렸어요" not in body and "Pixel" not in body and "Android" not in body
    c, _ = admin
    h = {"host": HOST, "Cf-Access-Jwt-Assertion": token()}
    listed = c.get("/admin/api/support/tickets", headers=h).json()["items"]
    assert [x["ref_no"] for x in listed] == [b["ref_no"]]
    d = c.get(f"/admin/api/support/tickets/{b['id']}", headers=h).json()
    assert d["device_info"]["model"] == "Pixel 7" and d["device_info"]["os"] == "Android 14"


@pytest.mark.scenario("IT-Q-003N")
def test_screen_bug_only_in_daily_digest(family, mails):  # noqa: ANN001
    mom = family["mom"]
    b = _bug(mom, category="screen", body="화면 글자가 겹쳐요")
    assert mails == []  # 바로 메일 없음
    from dana import rows, support
    from dana.access import bypass

    now = datetime.now(UTC)
    ten = rows.now().astimezone(support.SEOUL).replace(hour=10, minute=0, second=0, microsecond=0)
    with _session() as s, bypass(s):
        assert support.digest(s, ten) == 1
        s.commit()
    assert len(mails) == 1 and b["ref_no"] in mails[0][1] and "겹쳐요" not in mails[0][1]
    assert now


@pytest.mark.scenario("IT-Q-005E")
def test_same_family_cannot_open_my_ticket(family):  # noqa: ANN001
    from tests.test_people_sync import share_ok

    mom = family["mom"]
    q = _ask(mom)
    share_ok(mom, family["kid"])
    inv = mom.post("/v1/invites", {"person_id": family["kid"], "role": "guardian_phone", "permission": "view"}, 201)
    dad = Phone(family["client"])
    dad.post("/v1/invites/accept", {"link_token": inv["link_token"], "me": {"display_name": "아빠"}})
    r = dad.c.get(f"/v1/support/tickets/{q['id']}", headers=dad.h)
    assert r.status_code == 404 and r.json()["code"] == "SUP0002"
    assert dad.c.get("/v1/support/tickets", headers=dad.h).json()["items"] == []


@pytest.mark.scenario("IT-Q-008N")
def test_erase_everything_includes_my_tickets(family):  # noqa: ANN001
    solo = Phone(family["client"])
    pid = solo.post("/v1/me/person", {"display_name": "혼자 쓰는 사람", "birth_year": 1980}, 201)["person_id"]
    _ask(solo)
    _bug(solo)
    kept = _ask(family["mom"])
    r = _call(solo, "POST", f"/v1/people/{pid}/erase", {"confirm": True})
    assert r.status_code == 200, r.text
    from dana import erase
    from dana.access import bypass
    from dana.models import SupportTicket

    with _session() as s, bypass(s):
        assert (
            s.scalar(sa.select(sa.func.count()).select_from(SupportTicket).where(SupportTicket.person_id == pid)) == 2
        )
        assert erase.purge(s, datetime.now(UTC) + timedelta(days=31)) == 1
        s.commit()
    with _session() as s, bypass(s):
        assert (
            s.scalar(sa.select(sa.func.count()).select_from(SupportTicket).where(SupportTicket.person_id == pid)) == 0
        )
        assert s.get(SupportTicket, kept["id"]) is not None  # 다른 계정 문의는 그대로


# ── 새 폰 옮기기 번호 ─────────────────────────────────────────────────────────


def _transfer(family) -> dict:  # noqa: ANN001
    r = family["client"].post("/v1/transfers", headers=family["mom"].h)
    assert r.status_code == 201, r.text
    return r.json()


def _claim(c, phone: Phone, **body):  # noqa: ANN001, ANN202
    return c.post("/v1/transfers/claim", json=body, headers=phone.h)


@pytest.mark.scenario("IT-V4-053E")
def test_transfer_lock_counts_codes_only_and_opens_after_ten_minutes(family):  # noqa: ANN001
    c = family["client"]
    t = _transfer(family)
    wrong = "000000" if t["code"] != "000000" else "111111"
    # 틀린 QR은 횟수에 안 센다: 여러 번 틀려도 맞는 번호가 열려 있다
    probe = Phone(c)
    for _ in range(6):
        assert _claim(c, probe, qr="dana-transfer:nope").status_code == 410
    # 번호 5번 틀림 → 맞는 번호도 잠금(429)
    new = Phone(c)
    for _ in range(5):
        assert _claim(c, new, code=wrong).status_code == 410
    r = _claim(c, new, code=t["code"])
    assert r.status_code == 429 and r.json()["code"] == "DEV0005"
    # 10분 뒤: 셈이 풀려 맞는 번호가 성공
    from dana.models import Device

    with _session() as s:
        s.execute(
            sa.update(Device)
            .where(Device.id == new.device_id)
            .values(code_fail_since=datetime.now(UTC) - timedelta(minutes=11))
        )
        s.commit()
    r = _claim(c, new, code=t["code"])
    assert r.status_code == 200 and r.json()["person_id"] == family["me"]
    # 틀린 QR만 시도한 폰은 번호 잠금에 걸리지 않았다(위 반복 뒤에도 별도 폰이 아니라 같은 폰의 code 경로가 열림)
    assert _claim(c, probe, code=wrong).status_code == 410


@pytest.mark.scenario("IT-V4-054E")
def test_transfer_expired_second_and_old_code_say_the_same(family):  # noqa: ANN001
    from dana import rows
    from dana.models import Transfer

    c = family["client"]
    first = _transfer(family)
    second = _transfer(family)  # 새 번호 받기 → 앞 번호 닫힘
    out = [_claim(c, Phone(c), code=first["code"])]  # 앞 번호
    with _session() as s:
        s.execute(sa.update(Transfer).values(expires_at=rows.now() - timedelta(minutes=1)))
        s.commit()
    out.append(_claim(c, Phone(c), code=second["code"]))  # 24시간 뒤
    used = _transfer(family)
    assert _claim(c, Phone(c), code=used["code"]).status_code == 200
    out.append(_claim(c, Phone(c), code=used["code"]))  # 이미 쓴 번호(두 번째 받기)
    assert {(r.status_code, r.json()["code"], r.json()["message"]) for r in out} == {
        (410, "DEV0004", "옮기기 번호가 없거나 지났습니다(24시간 · 한 번)")
    }


# ── 초대 코드(아이 폰) ────────────────────────────────────────────────────────


@pytest.mark.scenario("IT-J-011E")
def test_child_phone_code_failures_then_locked(family):  # noqa: ANN001
    from dana.schema import TABLES

    mom, kid, c = family["mom"], family["kid"], family["client"]
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201)
    used = mom.post("/v1/invites", {"person_id": family["gran"], "role": "patient_phone"}, 201)
    ok = Phone(c)
    ok.post("/v1/invites/accept", {"code": used["code"]})  # 이미 쓴 코드
    from dana.access import bypass

    expired = mom.post("/v1/invites", {"person_id": family["gran"], "role": "patient_phone"}, 201)
    with _session() as s, bypass(s):
        s.execute(
            sa.update(TABLES["invite"])
            .values(code_expires_at=datetime.now(UTC) - timedelta(minutes=1))
            .where(TABLES["invite"].c.id == expired["invite_id"])
        )
        s.commit()
    child = Phone(c)
    seen = []
    for code in ("12345", used["code"], expired["code"], "000000", "000001", "000002", "000003"):
        r = child.c.post("/v1/invites/accept", json={"code": code}, headers=child.h)
        assert r.status_code in (404, 410, 422), (code, r.status_code)  # 연결 안 됨
        seen.append((r.status_code, r.json().get("code")))
    # 5번 틀린 뒤 맞는 코드도 6번째부터 잠김
    r = child.c.post("/v1/invites/accept", json={"code": inv["code"]}, headers=child.h)
    assert r.status_code == 429 and r.json()["code"] == "FAM0005"
    assert seen  # 낱낱의 응답은 어긋남 보고용(문구가 달라야 하는지는 화면 확인)


# ── 가족 권한 · 동의 ──────────────────────────────────────────────────────────


@pytest.mark.scenario("IT-R-051E")
def test_view_only_guardian_cannot_edit_symptom_places(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    dad, _ = _dad(family)  # 보기만
    place = next(p for p in rows_of(dad.pull_all(), "symptom_place") if p["person_id"] == kid)
    res = dad.push(up("symptom_place", {"id": place["id"], "visible": False}, base=place["version"]))
    assert res[0]["status"] == "forbidden"
    res = dad.push(up("symptom_place", {"id": nid(), "person_id": kid, "name": "무릎", "visible": True}))
    assert res[0]["status"] == "forbidden"
    again = next(p for p in rows_of(mom.pull_all(), "symptom_place") if p["id"] == place["id"])
    assert again["visible"] == place["visible"]


@pytest.mark.scenario("IT-R-078E")
def test_new_records_not_shared_after_withdrawal_until_reconsent(family):  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    dad, _ = _dad(family)

    def bundle(name: str) -> str:
        bid = nid()
        res = mom.push(up("med_bundle", {"id": bid, "person_id": kid, "kind": "single", "name": name}))
        assert res[0]["status"] == "ok", res
        return bid

    first = bundle("a")
    assert first in {b["id"] for b in rows_of(dad.pull_all(), "med_bundle")}
    withdraw = {
        "id": nid(),
        "person_id": kid,
        "given_by": family["me"],
        "kind": "share",
        "granted": False,
        "method": "screen_check",
        "text_version": "v1",
        "at": iso(datetime.now(UTC)),
    }
    assert mom.push(up("consent", withdraw))[0]["status"] == "ok"
    blocked = nid()
    res = mom.push(up("med_bundle", {"id": blocked, "person_id": kid, "kind": "single", "name": "b"}))
    assert res[0]["status"] == "forbidden" and res[0]["message"] == "consent_required"
    assert blocked not in {b["id"] for b in rows_of(dad.pull_all(), "med_bundle")}
    consent_all(mom, kid, child=True)  # 다시 동의
    again = bundle("c")
    assert again in {b["id"] for b in rows_of(dad.pull_all(), "med_bundle")}


@pytest.mark.scenario("IT-R-090N")
def test_records_are_in_server_db_encrypted_without_photo_columns(family):  # noqa: ANN001
    from dana.access import bypass
    from dana.schema import TABLES
    from tests.test_people_sync import add_med_and_schedule

    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    _, med, _ = add_med_and_schedule(mom, kid)
    with _session() as s, bypass(s):
        row = s.execute(sa.select(TABLES["medication"]).where(TABLES["medication"].c.id == med)).first()
        assert row is not None and "약A".encode() not in bytes(row.name)
    # 처방 사진 자체는 서버에 없다: 사진 위치 칸(photo_key)은 비어 있고, 사진을 받는 길(앱 쪽 API)도 없다
    with _session() as s, bypass(s):
        keys = s.execute(sa.select(TABLES["med_bundle"].c.photo_key)).scalars().all()
    assert keys and all(k is None for k in keys)
    from dana.main import app

    paths = [r.path for r in app.routes if "photo" in getattr(r, "path", "") and r.path.startswith("/v1")]
    assert all(p.startswith("/v1/support") for p in paths), paths
    bad = [
        f"{t}.{c}"
        for t, tbl in TABLES.items()
        if not t.startswith("support")
        for c in (x.name for x in tbl.c)
        if any(w in c for w in ("image", "picture", "scan"))
    ]
    assert bad == []
