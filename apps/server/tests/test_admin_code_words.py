"""관리자 화면에 코드만 보이지 않게(희성님 12/25 23:25). 시험 ID: AT-ADM-WORD-01~06."""

import re
from pathlib import Path

import pytest

from dana import code_meta, history
from dana.code_word import Words
from dana.db import session_factory
from dana.models import AdminAudit, CodeMeta, ErrorTally
from tests.test_admin_a0 import get, token

SRC = Path(__file__).parents[1] / "dana"
HANGUL = re.compile(r"[가-힣]")


@pytest.fixture
def words(admin):
    db = session_factory()()
    yield Words(db)
    db.close()


def test_every_audit_action_in_source_has_korean():
    """AT-ADM-WORD-01: 코드에 새 감사 조치 · 작업 · 푸시 종류가 생기면 한글 이름이 없을 때 실패로 알림"""
    actions, access, kinds, jobs = set(), set(), set(), set()
    for f in SRC.rglob("*.py"):
        text = f.read_text(encoding="utf-8")
        for call in re.findall(r"\b(?:record|AdminAudit|_save_\w+)\((?:[^()]|\([^()]*\))*\)", text):
            for expr in re.findall(r"action=([^,\n]+)", call):
                actions |= set(re.findall(r'"([a-z0-9_]+)"', expr))
        access |= set(re.findall(r'AdminAccessLog\(action="(\w+)"', text))
        access |= set(re.findall(r'_seen\(db, admin, "(\w+)"', text))
        kinds |= set(re.findall(r'push_logged\(\s*db,\s*[^,]+,\s*"(\w+)"', text))
        jobs |= set(re.findall(r'job_begin\(\s*db,\s*"(\w+)"', text))
    assert len(actions) > 35 and {"ticket_list", "admin_web_open"} <= access and "resync" in kinds and "tick" in jobs
    for group, codes in {
        "admin_audit.action": actions,
        "admin_access_log.action": access,
        "push_log.kind": kinds,
        "job_run.job": jobs,
    }.items():
        assert codes <= set(code_meta.system_values(group)), (group, codes - set(code_meta.system_values(group)))


def test_groups_match_server_constants():
    """AT-ADM-WORD-02: 문의 단계 · 스위치 · 진단 조회 · 약 원천 · 서버 주소 묶음이 서버 값과 같다"""
    from dana import diag, drugs, support
    from dana.main import app

    vals = {g: set(code_meta.system_values(g)) for g in code_meta.groups()}
    assert vals["support_ticket.stage"] == set(support.STAGES)
    assert vals["support_ticket.triage"] == set(support.TRIAGES)
    assert vals["app_policy.switches"] == set(support.DEFAULT_SWITCHES)
    assert vals["diag.query"] == set(diag.QUERIES)
    assert vals["job_run.source"] == {s.name for s in drugs.SOURCES}
    for c, w in support.CAT_WORD.items():
        assert code_meta.default_value("support_ticket.category", c)[0] == w
    routes = {history.route_group(p).rsplit("/", 1)[-1] for p in app.openapi()["paths"] if p.startswith("/v1/")}
    assert routes <= vals["error_tally.route"]
    for g in code_meta.groups():
        assert HANGUL.search(code_meta.default_group(g)[0]), g
        for v in vals[g]:
            assert HANGUL.search(code_meta.default_value(g, v)[0]) or g == "job_run.source", (g, v)


def test_reasons_and_unknown_codes(words):
    """AT-ADM-WORD-03: 오류 코드는 한글(코드), 모르는 값도 코드만 나오지 않음"""
    r = words.reason
    assert r("push_log.reason", "HTTP 404 UNREGISTERED") == "앱이 지워졌거나 푸시 주소가 바뀜(HTTP 404 UNREGISTERED)"
    assert r("push_log.reason", "HTTP 503 NEW_CODE") == "서버가 잠시 멈춤(HTTP 503 NEW_CODE)"
    assert r("push_log.reason", "no_token") == "폰의 푸시 주소 없음"
    assert r("job_run.error_code", "TimeoutError") == "응답 시간 초과(TimeoutError)"
    assert r("job_run.error_code", "원천 오류 22") == "원천 오류 22"
    assert r("job_run.error_code", "StrangeError") == "그 밖의 오류(StrangeError)"
    assert r("job_run.error_code", None) is None
    assert words.word("push_log.kind", "brand_new") == "이름 없는 값(brand_new)"
    assert words.route("/v1/sync") == "동기화(/v1/sync)" and words.http("500") == "서버 안 오류(500)"
    assert words.app_version("n3.w41.b3") == "앱 3판 · 화면 41판"
    assert words.aliases("닫힌 물음 · 사건 dose:O-5521") == "닫힌 물음 · 사건 약 물음 O-5521"
    assert words.aliases("studio:SC03·H-7Q2") == "시나리오 시험 이틀째 같은 때 기록 없음(SC03) · H-7Q2"


@pytest.mark.parametrize(
    ("action", "target", "reason", "want_target", "want_reason"),
    [
        ("ticket_stage", "R-1207-03", "단계 triage R-1207-03", "R-1207-03", "단계 분류 R-1207-03"),
        (
            "ticket_meta",
            "R-1207-03",
            "담당 클로이 · 분류 defect R-1207-03",
            "R-1207-03",
            "담당 클로이 · 분류 결함 R-1207-03",
        ),
        (
            "policy_change",
            "min_native 1→2, web_mode AUTO→BUILTIN, support 끔",
            "시험",
            "최소 지원 앱 판 1→2, 비상 스위치 자동→내장만, 도움 · 문의 끔",
            "시험",
        ),
        ("code_meta_set", "dose_occurrence.status:taken", "말", "복용 기록 · 상태 › 먹었어요", "말"),
        ("setting_set", "invite 초대 링크 유효 7→3일", "말", None, "말"),
        ("bundle_withdraw", "w42", "말", "화면 묶음 42판", "말"),
        ("apk_publish", "apk712", "CI 자동 공개(DANA_AUTO_PUBLISH 켬)", "APK 712판", "CI 자동 공개(자동 공개 설정 켬)"),
        ("ocr_fix_retest", "v3 pass", "말", "교정표 3판 통과", "말"),
        ("ocr_fix_restore", "v0 ← v3", "말", "교정표 3판 → 0판", "말"),
        ("credit_set", "87@2026-12-01", "말", "87달러 · 2026-12-01 기준", "말"),
        ("studio_test_run", "T-01 SC03", "말", "T-01 이틀째 같은 때 기록 없음(SC03)", "말"),
        ("diag_read", "sync R-1207-03", "말", "동기화 R-1207-03", "말"),
        ("resync", "D-9F", "dose:O-5521 물음 남음", "D-9F", "약 물음 O-5521 물음 남음"),
    ],
)
def test_audit_rows_read_in_korean(words, action, target, reason, want_target, want_reason):
    """AT-ADM-WORD-04: 이미 쌓인 감사 줄도 읽을 때 한글(표는 그대로)"""
    got = words.audit_target(action, target)
    assert got == want_target if want_target else got.endswith("초대 링크 유효 7→3일") and "invite" not in got
    assert words.audit_reason(action, reason, target) == want_reason


def test_trail_in_korean(words):
    """AT-ADM-WORD-05: 오류 신고 진단 기록의 화면 번호 · 표.칸 · 누른 차례"""
    e = words.trail(
        {
            "screen": "MN7",
            "what": "life_time.at_time",
            "row": "1a2b3c4d",
            "from": "08:00",
            "to": "08:30",
            "via": "TP1 open 08:00 > hour 8 scroll 08:00 > ampm am 08:00 > step +30 08:30 > ok 08:30",
        }
    )
    assert (e["screen_word"], e["what_word"]) == ("약 먹는 시간 정하기(MN7)", "생활 시간 · 평일 시각")
    assert e["via_word"] == (
        "시각 고르기(TP1) 열기 08:00 › 시 8 굴림 08:00 › 오전 · 오후 오전 08:00 › 옮기기(분) +30 08:30 › 정하기 08:30"
    )
    n = words.trail({"screen": "?", "what": "dose_schedule.new", "to": "slot=morning fixed_time=08:00"})
    assert (n["screen_word"], n["to_word"], n["from_word"]) == ("화면 모름", "시간 칸 아침 · 정한 시각 08:00", None)
    assert words.trail({"screen": "M7", "what": "dose_schedule.slot", "from": "morning", "to": "dinner"})[
        "to_word"
    ] == ("저녁")


def test_edited_name_flows_to_screens(admin):
    """AT-ADM-WORD-06: ⑪에서 고친 이름이 감사 이력 · 실행 이력에 바로 나온다"""
    c, _ = admin
    db = session_factory()()
    db.add(CodeMeta(grp="admin_audit.action", code="diag_read", name_ko="기록 살펴보기"))
    db.add(AdminAudit(action="diag_read", target="server", reason="시험", result="ok"))
    history.push_logged(db, "00000000-0000-4000-8000-000000000001", "sync", False, "HTTP 404 UNREGISTERED")
    hour = history.now().replace(minute=0, second=0, microsecond=0)
    db.add(ErrorTally(hour=hour, code="500", route="/v1/sync", count=1))
    db.commit()
    db.close()
    a = get(c, "/admin/api/audit", token()).json()
    assert (a["items"][0]["action_word"], a["items"][0]["target_word"]) == ("기록 살펴보기", "서버 상태")
    assert all(HANGUL.search(w) for w in a["filters"]["actions"].values())
    h = get(c, "/admin/api/history", token()).json()
    assert h["push_failures"][0]["kind_word"] == "동기화 신호"
    assert h["errors"][0]["route_word"] == "동기화(/v1/sync)" and h["errors"][0]["code_word"] == "서버 안 오류(500)"
