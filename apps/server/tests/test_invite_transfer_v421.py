"""초대 분리 · 새 폰 옮기기(정의 v4.2 · 명세 v4.21, 희성님 12/20 확정) — 서버 SRV-INV-01 · SRV-TRF-02.

예시 사람: 하늘이(환자 · 본인 폰), 엄마(보호자 폰). 실명 · 약 이름은 쓰지 않는다.
"""

from datetime import timedelta

import pytest
import sqlalchemy as sa

from dana import rows
from tests.test_pair_rule import _invite, _patient
from tests.test_people_sync import Phone, add_med_and_schedule, join, rows_of


def _pair(client):  # noqa: ANN001, ANN202
    """환자 폰 + 링크로 이어진 엄마 폰(PG-01 모양)"""
    pat, me = _patient(client)
    add_med_and_schedule(pat, me)
    inv = _invite(pat, me)
    mom = Phone(client)
    gid = join(mom, {"link_token": inv["link_token"]})["me"]
    return pat, me, mom, gid


def _invite_row(token: str):  # noqa: ANN202
    from dana.access import bypass
    from dana.db import session_factory
    from dana.people import _h
    from dana.schema import TABLES

    inv = TABLES["invite"]
    with session_factory()() as db, bypass(db):  # PG RLS: 시험이 서버 자신처럼 읽는다
        return db.execute(sa.select(inv).where(inv.c.link_hash == _h(token))).first()


@pytest.mark.scenario("UT-G1-V02")
def test_invite_is_family_and_link_page_shows_code(client):  # noqa: ANN001
    """가족초대 줄은 kind=family, `/i/` 페이지가 같은 6자리 코드를 보여 준다(토큰은 다시 쓰지 않음)"""
    pat, me = _patient(client)
    inv = _invite(pat, me)
    row = _invite_row(inv["link_token"])
    assert row.kind == "family" and row.code is not None and bytes(row.code) != inv["code"].encode()
    r = client.get(f"/i/{inv['link_token']}")
    assert r.status_code == 200 and inv["link_token"] not in r.text
    assert f"{inv['code'][:3]} {inv['code'][3:]}" in r.text and "초대를 받았어요" in r.text
    # 코드가 지났으면 페이지가 같은 초대에 새 코드를 만들고, 그 코드로 이어진다
    from dana.access import bypass
    from dana.db import session_factory
    from dana.schema import TABLES

    t = TABLES["invite"]
    with session_factory()() as db, bypass(db):
        n = db.execute(sa.update(t).values(code_expires_at=rows.now() - timedelta(minutes=1))).rowcount
        db.commit()
    assert n == 1
    page = client.get(f"/i/{inv['link_token']}").text
    assert f"{inv['code'][:3]} {inv['code'][3:]}" not in page
    import re

    shown = re.search(r"(\d{3}) (\d{3})</p>", page)
    assert shown
    mom = Phone(client)
    out = join(mom, {"code": shown.group(1) + shown.group(2), "expect": "guardian_phone"})
    assert out["role"] == "guardian_phone"
    # 쓴 초대 페이지는 코드를 보이지 않는다
    assert "이미 썼거나" in client.get(f"/i/{inv['link_token']}").text


@pytest.mark.scenario("UT-OGL-02")
def test_invite_preview_and_accept_name(client):  # noqa: ANN001
    """D-758-06 · D-758-02: 받아들이기 전 미리보기(읽기만, 초대는 그대로)와, 코드로 이어도 받자마자 환자 이름"""
    pat, me = _patient(client)
    inv = _invite(pat, me)
    mom = Phone(client)
    pv = mom.post("/v1/invites/preview", {"link_token": inv["link_token"]})
    assert pv["state"] == "open" and not pv["at_once"]
    assert (pv["role"], pv["person_name"], pv["from"]) == ("guardian_phone", "하늘이", "하늘이")
    assert (pv["relation"], pv["permission"], pv["alert_mode"]) == ("엄마", "manage", "missed")
    # 미리보기는 초대를 쓰지 않는다 — 코드로 받아도 환자 이름이 같이 온다
    out = join(mom, {"code": inv["code"], "expect": "guardian_phone"})
    assert out["person_name"] == "하늘이"
    # 쓴 초대 · 없는 링크는 미리보기도 막힌다
    assert mom.c.post("/v1/invites/preview", json={"link_token": inv["link_token"]}, headers=mom.h).status_code >= 400
    assert mom.c.post("/v1/invites/preview", json={"link_token": "nope"}, headers=mom.h).status_code >= 400


@pytest.mark.scenario("IT-V4-045E")
def test_code_only_in_its_role_path(client):  # noqa: ANN001
    """정의 v4.2 1.1: 환자 길(OP1s)은 폰 잇기 초대만, 보호자 길(OG1)은 보호자 초대만. 다른 쪽이면 초대를 쓰지 않는다"""
    pat, me = _patient(client)
    inv = _invite(pat, me)
    other = Phone(client)
    r = client.post("/v1/invites/accept", json={"code": inv["code"], "expect": "patient_phone"}, headers=other.h)
    assert r.status_code == 404 and r.json()["code"] == "FAM0003"
    assert _invite_row(inv["link_token"]).status == "open"
    assert join(other, {"code": inv["code"], "expect": "guardian_phone"})["role"] == "guardian_phone"


@pytest.mark.scenario("IT-V4-043E")
def test_patient_path_code_joins_virtual_patient(client):  # noqa: ANN001
    """경우 ②: 보호자만 가입(가상 환자) → 환자 폰이 '초대를 받았어요' 코드로 같은 사람에 붙음"""
    mom = Phone(client)
    gid = mom.post("/v1/me/person", {"display_name": "엄마"}, 201)["person_id"]
    kid = mom.post("/v1/people", {"display_name": "하늘이", "birth_year": 1990, "relation": "child"}, 201)["person_id"]
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "patient_phone"}, 201)
    pat = Phone(client)
    out = join(pat, {"code": inv["code"], "expect": "patient_phone"})
    assert out["person_id"] == kid and out["role"] == "patient_phone"
    people = {p["id"] for p in rows_of(pat.pull_all(), "person")}
    assert kid in people and gid in people


def _consented(new: Phone, old: Phone, by: dict) -> dict:
    """어른의 새 폰은 이전 폰이 허락해야 받는다(명세 v4.116)"""
    tid = new.post("/v1/transfers/claim", by | {"can_wait": True})["ask"]
    old.post(f"/v1/moves/ask/{tid}", {"allow": True}, 204)
    return new.post(f"/v1/moves/take/{tid}", {})


@pytest.mark.scenario("IT-V4-059N")
def test_family_helps_patient_move(client):  # noqa: ANN001
    """M2: 엄마 폰 X3 '새 폰 이어 주기' → 환자 새 폰이 O03a에 넣음 → 같은 사람 · 같은 약, 예전 폰 해제, 방에 한 줄"""
    pat, me, mom, gid = _pair(client)
    t = mom.post("/v1/transfers/family", {"person_id": me}, 201)
    assert len(t["code"]) == 6 and t["qr"].startswith("dana-transfer:")
    new = Phone(client)
    out = _consented(new, pat, {"code": t["code"]})
    # 본인 폰(환자 본인 · 보호자)의 기기 역할은 guardian_phone(아이 폰 · 폰 잇기로 붙은 폰만 patient_phone)
    assert out == {"person_id": me, "role": "guardian_phone"}
    got = new.pull_all()
    assert [m["person_id"] for m in rows_of(got, "medication")] == [me]
    r = client.get("/v1/me", headers=pat.h)
    assert r.status_code == 401 and r.json()["code"] == "DEV0003"
    lines = [
        m["body"] for m in rows_of(mom.pull_all(), "chat_message") if m.get("subject_key", "").startswith("transfer:")
    ]
    assert lines == ["하늘이가 새 폰으로 바꿨어요"]
    # 한 번만
    r = client.post("/v1/transfers/claim", json={"code": t["code"]}, headers=Phone(client).h)
    assert r.status_code == 410 and r.json()["code"] == "DEV0004"


@pytest.mark.scenario("IT-V4-059N")
def test_patient_helps_guardian_move_and_arrives_as_guardian(client):  # noqa: ANN001
    """M2 반대쪽: 환자 폰이 보호자(엄마)의 새 폰 번호를 만든다 → 새 폰은 보호자 폰(도착 G5)"""
    pat, me, mom, gid = _pair(client)
    t = pat.post("/v1/transfers/family", {"person_id": gid}, 201)
    new = Phone(client)
    assert _consented(new, mom, {"qr": t["qr"]}) == {"person_id": gid, "role": "guardian_phone"}
    assert client.get("/v1/me", headers=mom.h).status_code == 401


def test_family_transfer_rules(client):  # noqa: ANN001
    """이어진 가족만 · 나 자신은 X7t · 10분 지나면 끝 · 새로 만들면 앞 번호 못 씀 · 폰 없는 가상 환자는 안 됨"""
    pat, me, mom, gid = _pair(client)
    stranger, sid = _patient(client)
    r = client.post("/v1/transfers/family", json={"person_id": me}, headers=stranger.h)
    assert r.status_code == 403
    r = client.post("/v1/transfers/family", json={"person_id": me}, headers=pat.h)
    assert r.status_code == 403
    first = mom.post("/v1/transfers/family", {"person_id": me}, 201)
    second = mom.post("/v1/transfers/family", {"person_id": me}, 201)
    r = client.post("/v1/transfers/claim", json={"code": first["code"]}, headers=Phone(client).h)
    assert r.status_code == 410
    from dana.db import session_factory
    from dana.models import Transfer

    with session_factory()() as db:
        db.execute(sa.update(Transfer).values(expires_at=rows.now() - timedelta(seconds=1)))
        db.commit()
    r = client.post("/v1/transfers/claim", json={"code": second["code"]}, headers=Phone(client).h)
    assert r.status_code == 410 and r.json()["code"] == "DEV0004"
    # 가상 환자(폰 없음)
    g = Phone(client)
    g.post("/v1/me/person", {"display_name": "아빠"}, 201)
    v = g.post("/v1/people", {"display_name": "바다", "birth_year": 1990, "relation": "child"}, 201)["person_id"]
    r = client.post("/v1/transfers/family", json={"person_id": v}, headers=g.h)
    assert r.status_code == 409 and r.json()["code"] == "DEV0006"


@pytest.mark.scenario("IT-V4-052E")
def test_claim_on_used_phone_is_fam0002(client):  # noqa: ANN001
    """이 폰에 이미 사람이 있으면 옮겨 오지 않는다(앱 문구 '이 폰은 이미 쓰고 있어요…')"""
    pat, me, mom, gid = _pair(client)
    t = mom.post("/v1/transfers/family", {"person_id": me}, 201)
    used, _ = _patient(client)
    r = client.post("/v1/transfers/claim", json={"code": t["code"]}, headers=used.h)
    assert r.status_code == 409 and r.json()["code"] == "FAM0002"


@pytest.mark.scenario("IT-V4-INV-APK")
def test_invite_page_links_latest_apk(client):  # noqa: ANN001
    """앱이 없을 때 열리는 /i/ 페이지에 최신 APK 받기 버튼이 있고, 카톡 안이면 다른 브라우저 안내가 붙는다"""
    pat, me = _patient(client)
    inv = _invite(pat, me)
    page = client.get(f"/i/{inv['link_token']}").text
    assert 'href="/download/apk"' in page and "카카오톡 안에서는" not in page
    # 앱을 콕 집어 여는 버튼이 앱 받기 · 코드보다 먼저(희성님 실사용 12/26), 토큰은 폰에서 붙인다
    assert page.index("다나 앱에서 초대 열기") < page.index("다나 앱 받기") < page.index("초대를 받았어요")
    assert "package=com.yoonmaru.dana;S.browser_fallback_url=https%3A%2F%2Fdana.yoonmaru.com%2Fdownload;end" in page
    # 갤럭시 자동 차단: 잠깐 끄는 법은 '다시 켜기'와 함께(R-0101-02). 아이폰 초대 쪽에는 없음
    assert page.index("다나 앱 받기") < page.index("보안 위험 자동 차단") < page.index("다시 켜요")
    ios = {"user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"}
    assert "자동 차단" not in client.get(f"/i/{inv['link_token']}", headers=ios).text
    ua = {"user-agent": "Mozilla/5.0 (Linux; Android 14) KAKAOTALK 10.0"}
    kk = client.get(f"/i/{inv['link_token']}", headers=ua).text
    assert (
        "카카오톡 안에서는" in kk
        and "오른쪽 아래" in kk
        and "package=com.android.chrome" in kk
        and "openExternal" in kk
    )
    # 일반초대 주소도 같은 최신 판 페이지로 간다
    assert client.get("/download?k=g").status_code == 200
