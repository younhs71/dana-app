"""대화방 기록 줄(명세 v4.29 'v4.28 변경' 2·3절): 서버가 바꾸는 연결 · 역할 · 알림 방식은 환자 방에 기록 줄을 남긴다.
예시 사람(엄마 · 아빠 · 하늘이)은 지어낸 것."""

import re
from pathlib import Path

import pytest

from dana import code_meta, record_lines
from tests.test_people_sync import Phone, consent_all, rows_of, share_ok

APP = Path(__file__).resolve().parents[2] / "mobile/web/src/data/recordLines.ts"


def _dad(family, perm: str = "manage") -> tuple[Phone, str]:  # noqa: ANN001
    mom, kid = family["mom"], family["kid"]
    share_ok(mom, kid)
    inv = mom.post("/v1/invites", {"person_id": kid, "role": "guardian_phone", "permission": perm}, 201)
    dad = Phone(family["client"])
    me = dad.post("/v1/invites/accept", {"code": inv["code"], "me": {"display_name": "아빠"}})["me"]
    return dad, me


def _lines(phone: Phone, kid: str) -> list[dict]:
    got = rows_of(phone.pull_all(), "chat_message")
    return [m for m in got if m["person_id"] == kid and str(m.get("subject_key") or "").startswith("line:")]


def test_text_fills_template_and_drops_empty():
    assert record_lines.text("med_edit", what="점심 약", before="12:30", after="13:00", at="14:02") == (
        "점심 약 12:30 → 13:00 · 14:02 바뀜"
    )
    assert record_lines.text("no_pain", at="21:30") == "오늘 아픈 곳 없음 · 21:30 기록됨"
    assert record_lines.text("link_on", what="엄마가") == "엄마가 함께해요"
    assert record_lines.text("med_add", what="약 3개") == "약 3개 등록"  # 시각이 없으면 꼬리 ' ·' 지움


def test_app_and_server_tables_match():
    """줄 종류 표는 앱(recordLines.ts)과 서버가 같아야 한다(P-6 · 관리자 ⑪에 보이는 값 = 앱이 쓰는 값)"""
    if not APP.exists():
        return
    src = APP.read_text(encoding="utf-8")
    found = dict(
        (k, (n, on == "true", aud, tpl))
        for k, n, on, aud, tpl in re.findall(
            r"(\w+): \{\s*name: '([^']+)',\s*on: (true|false),\s*audience: '(\w+)',\s*tpl: '([^']+)',?\s*\}", src
        )
    )
    assert found == record_lines.LINE_KINDS


def test_line_kind_group_in_admin_codes():
    assert "chat_message.line_kind" in code_meta.groups()
    assert code_meta.is_system("chat_message.line_kind", "role")
    name, desc = code_meta.default_value("chat_message.line_kind", "role")
    assert name == "보호자 역할 · 알림 바꿈" and "환자와 그 보호자만" in desc


@pytest.mark.scenario("UT-SV-RL-01")
def test_link_role_style_and_leave_lines(family):  # noqa: ANN001
    mom, kid, me = family["mom"], family["kid"], family["me"]
    consent_all(mom, kid, child=True)
    dad, dad_id = _dad(family)
    bodies = [m["body"] for m in _lines(mom, kid)]
    assert "아빠가 함께해요" in bodies

    # 대신 적기 끔 → 역할 줄(아빠 id를 subject_key에)
    r = mom.c.put(f"/v1/people/{kid}/guardians/{dad_id}", json={"permission": "view"}, headers=mom.h)
    assert r.status_code == 204
    role = [m for m in _lines(mom, kid) if m["subject_key"] == f"line:role:{dad_id}"]
    assert role and role[-1]["body"] == "아빠 대신 적기: 켬 → 끔" and role[-1]["sender_id"] == me

    # 알림 방식(받는 보호자 본인) — 같은 값이면 줄 없음
    dad.c.put(f"/v1/people/{kid}/alert-style", json={"style": "alarm"}, headers=dad.h)
    dad.c.put(f"/v1/people/{kid}/alert-style", json={"style": "alarm"}, headers=dad.h)
    style = [m["body"] for m in _lines(mom, kid) if m["body"].startswith("아빠 알림 방식")]
    assert style == ["아빠 알림 방식: 푸시 → 알람"]

    # 그만 보기 → '아빠 연결이 끊겼어요'(환자 방, 엄마 폰이 받음)
    assert dad.c.delete(f"/v1/people/{kid}/guardians/{dad_id}", headers=dad.h).status_code == 204
    assert "아빠 연결이 끊겼어요" in [m["body"] for m in _lines(mom, kid)]
