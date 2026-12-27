"""대화 스튜디오(SRV-ADM-05 · 화면 S1~S4 · ①-4, 계획서 v4.0 · 결정 D-A3 '시험 가구 실제 실행만').

P0는 조회와 시험 가구에서 실제로 돌려 보기까지다(편집 · 발행 · 규칙 엔진 · 가상 하루는 P1).
- GET  /studio/scenarios            SC01~SC20 목록: 문구 판 · 버튼(글자 + 동작 이름 F-02) · 등급 · 여정 · 7일 건수
- GET  /studio/scenarios/{code}     시나리오 한 장(S2): 트리거 · 조건 · 답마다 동작 · 무응답 · 폴백
- GET  /studio/households           시험 가구 목록 · POST 지정(이유 필수 · 감사)
- GET  /studio/day                  한 가구의 하루(S1 대화 지도 · S3 처리 기록): 시각 · 등급 · 코드 · 상태만
- POST /studio/scenarios/{code}/test-run  시험 가구에 실제로 한 번 보냄(사건 studio:… 으로 따라감)
- POST /studio/retest/sc10          ①-4: 오늘 남은 약 회차에 열린 물음을 열어
                                    '보호자 대신 적기 → SC10'을 양쪽 폰에서 시험
- GET  /studio/campaigns            S4: 다나 소식 방으로 가는 공지(조회 · 읽음 수 · 규칙 점검)
기록 내용(말풍선 본문 · 이름 · 약 · 아픈 곳)은 내보내지 않는다. 시나리오 제목은 정의 문구의 짧은 이름이다.
"""

import secrets
import uuid
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import crypto, errors, history, plan, push, rows
from ...access import bypass
from ...alerts import SLOT, _guardian_name, _name, _room, _zone, system_device
from ...code_word import Words, scenario_title
from ...db import get_db
from ...models import Device, HouseholdAlias, Notice, NoticeRead, TestHousehold
from ...schema import TABLES
from .auth import Admin, current_admin, record
from .words import check as word_check

router = APIRouter(prefix="/studio")

# 등급(대화창 설계서 v4.0 '메시지 등급'): A 안전 · B 복약 · C 확인 · D 안내 · E 돌아보기 · F 소식 · G 광고
GRADE_WORD = {"A": "안전", "B": "복약", "C": "확인", "D": "안내", "E": "돌아보기", "F": "소식", "G": "광고"}
# 하루 상한(3개)에 세는 등급 · 조용한 시간에 쌓는 등급(앱 2.4)
COUNTED = {"C", "D", "E"}

# 코드 → 짧은 이름 · 등급 · 여정 · 계산 위치 · 트리거 · 조건들 · 무응답
# 지금 코드(scenarios.ts · guardian.py · sync.py) 그대로
META: dict[str, dict] = {
    "SC01": dict(
        title="새 약 몸 묻기",
        grade="C",
        journey="변화 감지",
        where="phone",
        trigger="기록 저장 · 새 약 먹고 1시간 뒤",
        conditions=["새 약 시작 1~3일", "오늘 '먹었어요' 있음", "몸 상태 묻기 켬(X5)"],
        silence="다시 묻지 않음 · 다음 날 새로",
    ),
    "SC02": dict(
        title="필요할 때 약 뒤 몸 묻기",
        grade="C",
        journey="변화 감지",
        where="phone",
        trigger="기록 저장 · 필요할 때 약 먹고 1시간 뒤",
        conditions=["아직 답 없음", "몸 상태 묻기 켬(X5)"],
        silence="다시 묻지 않음",
    ),
    "SC03": dict(
        title="이틀째 같은 때 기록 없음",
        grade="D",
        journey="매일 복약",
        where="server",
        trigger="시간 · 20분마다 점검(tick)",
        conditions=["어제 · 그제 같은 일정 기록 없음", "보호자 쪽 방"],
        silence="열린 채 대기열로",
    ),
    "SC04": dict(
        title="새 약 언제부터",
        grade="D",
        journey="변화 감지",
        where="phone",
        trigger="기록 저장 · 약봉투 새로 넣은 직후",
        conditions=["방금 넣은 묶음"],
        silence="열린 채 대기열로",
    ),
    "SC05": dict(
        title="같은 곳이 자주",
        grade="E",
        journey="변화 감지",
        where="phone",
        trigger="앱 열기",
        conditions=["같은 곳 사흘 중 이틀", "같은 곳마다 주 1회까지"],
        silence="닫힘",
    ),
    "SC06": dict(
        title="하루 요약(보호자)",
        grade="E",
        journey="매일 복약",
        where="server",
        trigger="시간 · 그 사람 20시 이후",
        conditions=["보호자가 켰을 때만(기본 꺼짐)", "하루 한 번"],
        silence="닫힘",
    ),
    "SC07": dict(
        title="이틀 동안 기록 없음",
        grade="C",
        journey="변화 감지",
        where="phone",
        trigger="앱 열기",
        conditions=["마지막 기록에서 이틀 지남", "마지막 기록 날짜마다 한 번"],
        silence="열린 채 대기열로",
    ),
    "SC08": dict(
        title="진료 다녀옴 · 약 바뀜",
        grade="C",
        journey="진료 전",
        where="phone",
        trigger="시간 · 진료 다음 날 · 모레",
        conditions=["진료 일정 있음", "진료마다 한 번"],
        silence="열린 채 대기열로",
    ),
    "SC09": dict(
        title="4주 기록 한 장",
        grade="E",
        journey="진료 전",
        where="phone",
        trigger="앱 열기",
        conditions=["처음 기록에서 28일", "한 번만"],
        silence="닫힘",
    ),
    "SC10": dict(
        title="가족이 대신 적어서 닫힘",
        grade="B",
        journey="매일 복약",
        where="server",
        trigger="기록 저장 · 보호자 대신 적기(after_write)",
        conditions=["그 기록의 열린 물음이 환자 폰에 있음"],
        silence="물음 · 버튼 없음(한 줄)",
    ),
    "SC11": dict(
        title="보호자가 보낸 말",
        grade="C",
        journey="매일 복약",
        where="server",
        trigger="기록 저장 · 보낼 말",
        conditions=["가족이 이어져 있음"],
        silence="닫힘",
    ),
    "SC12": dict(
        title="알림이 늦게 올 수 있어요",
        grade="D",
        journey="첫 7일 적응",
        where="phone",
        trigger="앱 열기",
        conditions=["폰 알림 또는 정확한 알람 꺼짐", "달마다 한 번"],
        silence="3일 뒤 남은 준비(C11)에 남음",
    ),
    "SC13": dict(
        title="초대를 아직 안 열었어요",
        grade="D",
        journey="첫 7일 적응",
        where="server",
        trigger="시간 · 20분마다 점검(tick)",
        conditions=["보낸 지 이틀", "초대 7일 안"],
        silence="열린 채 대기열로",
    ),
    "SC14": dict(
        title="진료 일주일 전",
        grade="D",
        journey="진료 전",
        where="phone",
        trigger="시간 · 진료 7~2일 전 · 전날 · 당일 아침",
        conditions=["진료 일정 있음", "알림 고른 때(X8)"],
        silence="열린 채 대기열로",
    ),
    "SC15": dict(
        title="약이 곧 끝나요",
        grade="D",
        journey="매일 복약",
        where="phone",
        trigger="시간 · 끝나는 날 3일 전 · 전날 · 당일",
        conditions=["알림 켠 묶음", "묶음 · 날마다 한 번"],
        silence="열린 채 대기열로",
    ),
    "SC16": dict(
        title="필요할 때 약 돌아보기",
        grade="E",
        journey="변화 감지",
        where="phone",
        trigger="앱 열기",
        conditions=["지난 14일 먹은 날 3일 이상", "그중 아픈 곳 같은 날 2일 이상", "2주에 한 번"],
        silence="닫힘",
    ),
    "SC19": dict(
        title="자주 아픈 곳 등록 권하기",
        grade="E",
        journey="변화 감지",
        where="phone",
        trigger="대화방 열기 · 처음 적은 날부터 7일 뒤",
        conditions=["최근 7일에 두 번 이상 적은 곳", "나중에 뒤 7일이 지나 한 번만 더", "아이 폰 · 어르신 화면 빼고"],
        silence="열린 채 대기열로",
    ),
    "SC20": dict(
        title="새 약 뒤 적을 곳 더하기",
        grade="E",
        journey="변화 감지",
        where="phone",
        trigger="대화방 열기 · 새 약을 넣은 뒤",
        conditions=["새 약 문서의 말이 목록에 없음", "아픈 곳을 적은 적이 있음", "약 묶음마다 한 번"],
        silence="열린 채 대기열로",
    ),
}

# 버튼 동작 이름(데이터 사전 v4.3 '동작 이름', F-02) → 관리자가 읽는 말 · 남는 기록
ACTION_WORD: dict[str, tuple[str, str]] = {
    "close_no_record": ("기록 없이 닫기", "없음"),
    "open_symptom": ("아픈 곳 적기(S1)", "아픈 곳 기록(symptom_record)"),
    "prn_recheck": ("필요할 때 약 다시 보기 답", "필요할 때 약 · 다시 본 답(prn_dose.recheck_answer)"),
    "proxy_record": ("대신 적기(F3b)", "보호자 복용 기록(dose_occurrence · guardian)"),
    "change_time": ("알림 시각 고치기(MN52)", "복용 일정(dose_schedule)"),
    "pick_start_date": ("시작 날짜 고르기", "약 바뀐 내용(med_change)"),
    "add_to_sheet": ("진료 한 장에 넣기", "진료 한 장(visit_sheet)"),
    "open_records": ("지난 기록 보기", "없음"),
    "open_night_close": ("밤 정리(S8)", "아픈 곳 기록(symptom_record) · 괜찮은 날(no_symptom_day)"),
    "pause_alarm": ("알림 쉬기(M10)", "약 알림 쉬기(med_pause · med_pause_time)"),
    "add_med": ("약 추가(MN1)", "약 묶음(med_bundle)"),
    "stop_med": ("그만 먹기(M9)", "약마다 끝나는 날(schedule_item.ends_date)"),
    "open_sheet": ("한 장 보기(X9)", "없음"),
    "register_places": ("자주 아픈 곳으로 등록", "아픈 곳 목록 차례(symptom_place) · 기록 줄"),
    "pick_places": ("골라서 등록(S9r)", "아픈 곳 목록 차례(symptom_place) · 기록 줄"),
    "later": ("나중에 할게요", "없음"),
    "add_places": ("적을 곳 더하기", "아픈 곳 목록(symptom_place)"),
    "hide_places": ("숨겨 둔 곳으로", "아픈 곳 목록(symptom_place)"),
    "open_phone_settings": ("폰 알림 설정 열기", "없음"),
    "resend_invite": ("초대 다시 보내기", "가족 초대(invite)"),
    "open_visit": ("진료 보기(X2 · X8)", "없음"),
}

# 같은 동작에서 고른 값(0022 arg)
ARG_WORD = {
    "better": "나아졌어요",
    "same": "그대로예요",
    "tonight": "오늘 저녁부터",
    "tomorrow": "내일 아침부터",
    "code": "코드로 보기",
}

JOURNEYS = [
    {"name": "첫 7일 적응", "enter": "가입", "goal": "첫 약 답 · 가족 연결 / 7일", "codes": ["C11", "SC12", "SC13"]},
    {"name": "매일 복약", "enter": "약 등록", "goal": "— / 약 모두 끝남", "codes": ["약 물음", "S7", "SC03", "SC10"]},
    {
        "name": "변화 감지",
        "enter": "같은 곳 자주 · 새 약",
        "goal": "진료 한 장에 넣음 / 14일",
        "codes": ["SC01", "SC04", "SC05", "SC16", "SC19", "SC20"],
    },
    {"name": "진료 전", "enter": "진료 7일 전", "goal": "한 장 열기 / 진료 다음 날", "codes": ["SC14", "SC08", "SC09"]},
]

# 지금 정책(앱 2.4, 조회만) — 값 바꾸기는 파일럿 전(승인 필요)
POLICY = [
    "약 알림 빼고 먼저 거는 말 하루 3개",
    "조용한 시간 22~07시는 쌓기만(중요 증상만 예외)",
    "같은 일은 한 번만 · 답하면 닫힘",
    "다나 소식 방 글은 공지 포함 주 1회",
]
QUIET = (22, 7)
TEST_VARS = {
    "slot": "아침",
    "place": "[아픈 곳]",
    "when": "내일",
    "days": "3",
    "hit": "2",
    "places": "[아픈 곳] 3번",
    "n": "2",
}


# ── 도움 ───────────────────────────────────────────────────────────────


def _defs(db: Session) -> dict[str, dict]:
    sd = TABLES["scenario_def"]
    out = {}
    for r in db.execute(sa.select(sd).order_by(sd.c.code)):
        raw = r.buttons if isinstance(r.buttons, list) else []
        buttons = []
        for b in raw:
            b = b if isinstance(b, dict) else {"label": str(b), "action": "close_no_record"}
            word, rec = ACTION_WORD.get(str(b.get("action")), ("(모르는 동작)", "-"))
            buttons.append(
                {
                    "label": b.get("label"),
                    "action": b.get("action"),
                    "arg": b.get("arg"),
                    "arg_word": ARG_WORD.get(b.get("arg") or ""),
                    "word": word,
                    "record": rec,
                }
            )
        out[r.code] = {
            "code": r.code,
            "priority": r.priority,
            "target": r.target,
            "text_version": r.text_version,
            "text": r.text,  # 정의 문구(틀) — {name} 같은 자리만 있고 사람 정보는 없다
            "enabled": bool(r.enabled),
            "bypass_quiet": bool(r.bypass_quiet),
            "buttons": buttons,
        }
    return out


def _week_counts(db: Session, at: datetime) -> dict[str, dict]:
    """코드별 7일 건수(보냄 · 답 · 대신 닫힘 · 만료 · 열림). 성과 P0 = 답률 · 대리 응답 정상 종료"""
    cm = TABLES["chat_message"]
    q = (
        sa.select(cm.c.scenario_code, cm.c.state, sa.func.count())
        .where(cm.c.scenario_code.is_not(None), cm.c.created_at >= at - timedelta(days=7))
        .group_by(cm.c.scenario_code, cm.c.state)
    )
    out: dict[str, dict] = {}
    with bypass(db):
        for code, state, n in db.execute(q):
            c = out.setdefault(code, {"sent": 0, "answered": 0, "closed_silent": 0, "expired": 0, "open": 0})
            c["sent"] += n
            if state in c:
                c[state] += n
    return out


def _one(code: str, d: dict, counts: dict) -> dict:
    m = META.get(code, {})
    return {
        **d,
        "title": m.get("title") or f"이름 없는 시나리오({code})",
        "grade": m.get("grade", "C"),
        "grade_word": GRADE_WORD.get(m.get("grade", "C")),
        "journey": m.get("journey"),
        "where": m.get("where"),
        "week": counts.get(code, {"sent": 0, "answered": 0, "closed_silent": 0, "expired": 0, "open": 0}),
    }


def _household(db: Session, key: str) -> tuple[HouseholdAlias, str | None]:
    """가구 가명(H-xxx) 또는 시험 이름(T-01) → (가명 가구, 시험 이름)"""
    key = (key or "").strip().upper()
    th = db.scalar(sa.select(TestHousehold).where(TestHousehold.label == key))
    ha = (
        db.get(HouseholdAlias, th.household_id)
        if th
        else db.scalar(sa.select(HouseholdAlias).where(HouseholdAlias.alias == key))
    )
    if ha is None:
        raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
    if th is None:
        th = db.scalar(sa.select(TestHousehold).where(TestHousehold.household_id == ha.id))
    return ha, (th.label if th else None)


def _guardians(db: Session, anchor: str) -> list[str]:
    cl = TABLES["care_link"]
    return [
        str(g)
        for g in db.execute(
            sa.select(cl.c.guardian_id).where(
                cl.c.person_id == anchor, cl.c.guardian_id != anchor, cl.c.deleted_at.is_(None)
            )
        ).scalars()
    ]


def _need(reason: str) -> str:
    if not reason or not reason.strip():
        raise errors.fail(errors.ADMIN_NEED_REASON)
    return reason.strip()


def _hm(t: datetime | None, tz: ZoneInfo) -> str:
    a = history.aware(t)
    return a.astimezone(tz).strftime("%H:%M") if a else "—"


def _quiet(t: datetime) -> bool:
    h = t.hour
    return h >= QUIET[0] or h < QUIET[1]


# ── 목록 · 한 장 ─────────────────────────────────────────────────────────


@router.get("/scenarios")
def scenarios(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    defs, counts = _defs(db), _week_counts(db, history.now())
    return {
        "scenarios": [_one(c, d, counts) for c, d in defs.items()],
        "journeys": [
            {**j, "names": {c: f"{scenario_title(c)}({c})" for c in j["codes"] if scenario_title(c)}} for j in JOURNEYS
        ],
        "policy": POLICY,
        "grades": GRADE_WORD,
    }


@router.get("/scenarios/{code}")
def scenario(code: str, _: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    defs = _defs(db)
    if code not in defs:
        raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
    m = META.get(code, {})
    one = _one(code, defs[code], _week_counts(db, history.now()))
    return {
        **one,
        "trigger": m.get("trigger"),
        "conditions": m.get("conditions", []),
        "silence": m.get("silence"),
        "quiet_word": "조용한 시간 예외" if defs[code]["bypass_quiet"] else "조용한 시간엔 쌓기만",
        "counted": one["grade"] in COUNTED,
    }


# ── 시험 가구 ─────────────────────────────────────────────────────────


class MarkIn(BaseModel):
    household: str = Field(min_length=3, max_length=10)
    label: str = Field(pattern=r"^T-\d{2}$")
    reason: str = Field(default="", max_length=500)


@router.get("/households")
def households(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    q = sa.select(TestHousehold.label, HouseholdAlias.alias).join(
        HouseholdAlias, HouseholdAlias.id == TestHousehold.household_id
    )
    return {"items": [{"label": lab, "household": al} for lab, al in db.execute(q.order_by(TestHousehold.label))]}


@router.post("/households")
def mark(body: MarkIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """가명 가구 하나를 시험 가구로 지정(이유 필수 · 감사). 같은 가구 · 같은 이름이 이미 있으면 409"""
    reason = _need(body.reason)
    ha = db.scalar(sa.select(HouseholdAlias).where(HouseholdAlias.alias == body.household.strip().upper()))
    if ha is None:
        raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
    taken = db.scalar(
        sa.select(TestHousehold).where(sa.or_(TestHousehold.label == body.label, TestHousehold.household_id == ha.id))
    )
    if taken is not None:
        raise errors.fail(errors.ADMIN_STUDIO_BUSY, detail="already_marked")
    db.add(TestHousehold(label=body.label, household_id=ha.id))
    record(db, admin, action="test_household_mark", target=f"{ha.alias}→{body.label}", reason=reason, ok=True)
    db.commit()
    return {"label": body.label, "household": ha.alias}


# ── 하루(S1 · S3) ────────────────────────────────────────────────────


def _item(m, lane: str, tz: ZoneInfo, titles: dict[str, str]) -> dict | None:
    """말풍선 한 줄 → 지도 칸(본문 없이 종류 · 코드 · 상태만)"""
    key = str(m.subject_key or "")
    code = m.scenario_code
    if m.kind in ("memo", "cheer", "send_phrase"):
        return None  # 가족이 쓴 말은 지도에 넣지 않는다(내용 원칙)
    if code:
        grade, title = META.get(code, {}).get("grade", "C"), f"{titles.get(code) or '이름 없는 시나리오'}({code})"
    elif m.kind == "recorded_line":
        grade, title = "B", "대신 적어서 닫힘 한 줄(SC10)"
    elif key.startswith("alert:no_record"):
        grade, title = "B", "약 기록이 아직 없어요 알림(S7)"
    elif key.startswith("alert:risk"):
        grade, title = "A", "아파요 → 보호자 바로"
    elif key.startswith("news:taken"):
        grade, title = "B", "먹었어요 알림(N3)"
    elif key.startswith("dose:"):
        grade, title = "B", "약 물음(열린 물음)"
    elif m.kind == "news":
        grade, title = "F", "다나 소식"
    else:
        grade, title = "C", "여남이 말"
    if key.startswith("studio:"):
        title += " · 시험"
    at = history.aware(m.created_at)
    return {
        "at": history.as_iso(at),
        "hm": _hm(at, tz),
        "lane": lane,
        "grade": grade,
        "title": title,
        "state": m.state or ("closed" if m.kind == "recorded_line" else "shown"),
        "quiet": bool(m.quiet),
        "event_id": key if key.startswith(("dose:", "studio:")) else None,
    }


@router.get("/day")
def day(
    household: str = Query(..., max_length=10),
    on: date | None = Query(None, alias="date"),
    _: Admin = Depends(current_admin),
    db: Session = Depends(get_db),
) -> dict:
    ha, label = _household(db, household)
    anchor = str(ha.person_id)
    cm, room = TABLES["chat_message"], TABLES["chat_room"]
    titles = {c: m["title"] for c, m in META.items()}
    with bypass(db):
        tz = _zone(db, anchor)
        local_day = on or history.now().astimezone(tz).date()
        # 그 사람의 하루를 UTC로 바꿔 비교(SQLite는 시각을 글자로 비교해서 +09:00 그대로면 자정~09시가 빠짐)
        start = datetime.combine(local_day, datetime.min.time(), tz).astimezone(UTC)
        end = start + timedelta(days=1)
        guardians = _guardians(db, anchor)
        rooms = {
            str(r.id): r.kind
            for r in db.execute(sa.select(room.c.id, room.c.kind).where(room.c.person_id.in_([anchor, *guardians])))
        }
        msgs = db.execute(
            sa.select(cm)
            .where(cm.c.room_id.in_(list(rooms)), cm.c.created_at >= start, cm.c.created_at < end)
            .order_by(cm.c.created_at)
        ).all()
        sd = TABLES["scenario_def"]
        target = {r.code: r.target for r in db.execute(sa.select(sd.c.code, sd.c.target))}
        items: list[dict] = []
        for m in msgs:
            kind = rooms.get(str(m.room_id))
            key = str(m.subject_key or "")
            if kind == "news":
                lane = "news"
            elif (
                str(m.person_id) != anchor
                or key.startswith("alert:")
                or target.get(m.scenario_code or "") == "guardian"
            ):
                lane = "guardian"
            else:
                lane = "patient"
            it = _item(m, lane, tz, titles)
            if it:
                items.append(it)
        # 약 물음(B): 그날 계획된 회차와 답 상태(약 이름 없이 때만)
        occ = TABLES["dose_occurrence"]
        for d in plan.plan(db, anchor, local_day, tz):
            st = db.execute(sa.select(occ.c.status, occ.c.entered_via).where(occ.c.id == d.id)).first()
            state = st.status if st and st.status else "waiting"
            via = st.entered_via if st else None
            items.append(
                {
                    "at": history.as_iso(d.at),
                    "hm": _hm(d.at, tz),
                    "lane": "patient",
                    "grade": "B",
                    "title": f"{SLOT.get(d.slot or '', '')} 약 물음".strip(),
                    "state": state + (" · 대신" if via == "guardian" else ""),
                    "quiet": False,
                    "event_id": f"dose:{d.id}",
                }
            )
    items.sort(key=lambda x: x["at"] or "")
    # 규칙 점검(S3 아래 칩): 조용한 시간 위반 · 하루 상한 C·D·E · 쌓기
    counted = [i for i in items if i["grade"] in COUNTED and i["lane"] == "patient"]
    loud_quiet = [
        i
        for i in items
        if i["grade"] in COUNTED and not i["quiet"] and _quiet(datetime.fromisoformat(i["at"]).astimezone(tz))
    ]
    held = [i for i in items if i["quiet"] and i["grade"] in COUNTED]
    return {
        "household": ha.alias,
        "label": label,
        "date": local_day.isoformat(),
        "items": items,
        "checks": {
            "quiet_violations": len(loud_quiet),
            "daily_counted": len(counted),
            "daily_limit": 3,
            "quiet_held": len(held),
            "proxy_closed": sum(1 for i in items if i["state"] == "closed_silent"),
        },
    }


# ── 실제로 돌리기(시험 가구만) ─────────────────────────────────────────


class RunIn(BaseModel):
    household: str = Field(min_length=3, max_length=10)
    reason: str = Field(default="", max_length=500)


def _test_only(db: Session, key: str) -> tuple[HouseholdAlias, str]:
    ha, label = _household(db, key)
    if not label:
        raise errors.fail(errors.ADMIN_NOT_TEST_HOUSEHOLD)
    return ha, label


def _signal(db: Session, people: list[str], event_id: str) -> list[dict]:
    """그 가구 폰들에 동기화 신호(내용 없음) → push_log · 사건 단계"""
    send = push.sender()
    words = Words(db)
    out = []
    for dev in db.query(Device).filter(Device.person_id.in_(people), Device.revoked_at.is_(None)):
        ok, why = False, "no_fcm" if send is None else ("no_token" if not dev.push_token else None)
        if send is not None and dev.push_token:
            try:
                keys = crypto.keys_for(db, str(dev.person_id), create=False)
                token = crypto.decrypt(keys, "device", "push_token", str(dev.id), bytes(dev.push_token))
                ok = bool(send(token))
                why = push.reason_of(send) or ("ok" if ok else "fail")
            except Exception as e:  # noqa: BLE001 — 키가 없으면(파기됨) 보내지 못함
                ok, why = False, type(e).__name__
        row = history.push_logged(db, str(dev.id), "studio", ok, why, event_id)
        step = "push_patient" if dev.role != "guardian_phone" else "push_guardian"
        history.trace(db, event_id, step, device_id=str(dev.id), ok=ok, ref=f"push_log {row.id[:8]}")
        said = words.reason("push_log.reason", why)
        out.append({"device": history.short("D", dev.id, 2), "ok": ok, "reason": why, "reason_word": said})
    return out


def _recent(db: Session, prefix: str) -> bool:
    cm = TABLES["chat_message"]
    since = history.now() - timedelta(minutes=1)
    return (
        db.execute(
            sa.select(cm.c.id).where(cm.c.subject_key.like(f"{prefix}%"), cm.c.created_at >= since).limit(1)
        ).first()
        is not None
    )


@router.post("/scenarios/{code}/test-run")
def test_run(code: str, body: RunIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """시험 가구의 기준 사람 방에 그 시나리오를 한 번 실제로 보낸다.
    조건 계산 없이 · 하루 상한에 세지 않음 · 문구 앞에 '(시험)'."""
    reason = _need(body.reason)
    defs = _defs(db)
    if code not in defs:
        raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
    ha, label = _test_only(db, body.household)
    anchor = str(ha.person_id)
    d = defs[code]
    with bypass(db):
        if _recent(db, f"studio:{code}:{ha.alias}:"):
            raise errors.fail(errors.ADMIN_STUDIO_BUSY)
        room = _room(db, anchor)
        if not room:
            raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
        guardians = _guardians(db, anchor)
        vars_ = {
            **TEST_VARS,
            "name": _name(db, anchor),
            "guardian": _guardian_name(db, anchor, guardians[0]) if guardians else "가족",
        }
        text = d["text"]
        for k, word in vars_.items():
            text = text.replace("{" + k + "}", word)
        event_id = f"studio:{code}:{ha.alias}:{secrets.token_hex(3)}"
        ask = bool(d["buttons"])
        sys_dev = system_device(db)
        v = rows.insert(
            db,
            "chat_message",
            {
                "id": str(uuid.uuid4()),
                "person_id": anchor,
                "room_id": room,
                "sender_kind": "yeonami" if d["target"] == "person" else "system",
                "kind": "question" if ask else "card",
                "scenario_code": code,
                "subject_key": event_id,
                "body": f"(시험) {text}",
                "state": "open" if ask else None,
                "quiet": False,
            },
            actor_person=anchor,
            actor_device=sys_dev,
        )
        history.trace(db, event_id, "studio_sent", device_id=sys_dev, ref=f"{code} · {label} · seq {v['seq']}")
        pushes = _signal(db, [anchor, *guardians], event_id)
    record(db, admin, action="studio_test_run", target=f"{label} {code}", reason=reason, ok=True)
    db.commit()
    return {"event_id": event_id, "label": label, "household": ha.alias, "seq": v["seq"], "pushes": pushes}


@router.post("/retest/sc10")
def retest_sc10(body: RunIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """①-4: 오늘 답 없는 약 회차 하나에 환자 폰 열린 물음(dose:{회차})을 연다.
    보호자 폰에서 그 회차를 '대신 적기' 하면 서버 after_write가 물음을 조용히 닫고
    SC10 한 줄을 남긴다(실제 길 그대로)."""
    reason = _need(body.reason)
    ha, label = _test_only(db, body.household)
    anchor = str(ha.person_id)
    occ = TABLES["dose_occurrence"]
    cm = TABLES["chat_message"]
    with bypass(db):
        tz = _zone(db, anchor)
        now = history.now()
        today = now.astimezone(tz).date()
        pick = None
        for d in sorted(plan.plan(db, anchor, today, tz), key=lambda x: abs((x.at - now).total_seconds())):
            st = db.execute(sa.select(occ.c.status).where(occ.c.id == d.id)).scalar()
            opened = db.execute(
                sa.select(cm.c.id).where(cm.c.subject_key == f"dose:{d.id}", cm.c.state == "open")
            ).first()
            if st not in ("taken", "not_taken", "no_record") and opened is None:
                pick = d
                break
        if pick is None:
            raise errors.fail(errors.ADMIN_NO_OPEN_DOSE)
        room = _room(db, anchor)
        if not room:
            raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
        event_id = f"dose:{pick.id}"
        sys_dev = system_device(db)
        slot = SLOT.get(pick.slot or "", "")
        v = rows.insert(
            db,
            "chat_message",
            {
                "id": str(uuid.uuid4()),
                "person_id": anchor,
                "room_id": room,
                "sender_kind": "yeonami",
                "kind": "question",
                "subject_key": event_id,
                "body": f"(시험) {slot} 약 먹었어요?".replace("  ", " "),
                "state": "open",
                "quiet": False,
            },
            actor_person=anchor,
            actor_device=sys_dev,
        )
        history.trace(db, event_id, "studio_sent", device_id=sys_dev, ref=f"SC10 시험 물음 · {label} · seq {v['seq']}")
        pushes = _signal(db, [anchor, *_guardians(db, anchor)], event_id)
    record(
        db,
        admin,
        action="studio_retest_sc10",
        target=f"{label} {history.short('O', pick.id, 4)}",
        reason=reason,
        ok=True,
    )
    db.commit()
    return {
        "event_id": event_id,
        "label": label,
        "household": ha.alias,
        "slot_word": slot,
        "planned": _hm(pick.at, tz),
        "seq": v["seq"],
        "pushes": pushes,
    }


# ── 캠페인(S4, 조회 · 공지 연결) ─────────────────────────────────────────


@router.get("/campaigns")
def campaigns(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    now = history.now()
    week = now - timedelta(days=7)
    with bypass(db):
        reads: dict[str, int] = {
            str(k): int(n)
            for k, n in db.execute(sa.select(NoticeRead.notice_id, sa.func.count()).group_by(NoticeRead.notice_id))
        }
        ns = list(db.scalars(sa.select(Notice).order_by(Notice.pinned.desc(), Notice.starts_at.desc()).limit(30)))
    words = Words(db)
    items = []
    for n in ns:
        ends = history.aware(n.ends_at)
        starts = history.aware(n.starts_at) or now
        live = bool(n.published) and starts <= now and (ends is None or ends > now)
        state = (
            "게시 중"
            if live
            else ("끝남" if n.published and ends and ends <= now else ("예정" if n.published else "초안"))
        )
        hits = word_check(db, f"{n.title}\n{n.body}")
        items.append(
            {
                "id": str(n.id),
                "title": n.title,
                "body": n.body,  # 운영자가 쓴 공지 본문(사람 정보 아님)
                "grade": "F",
                "state": state,
                "important": bool(n.important),
                "pinned": bool(n.pinned),
                "link": n.link or "X17a",
                "link_word": "다른 공지" if (n.link or "").startswith("notice:") else words.screen(n.link or "X17a"),
                "starts_at": history.as_iso(n.starts_at),
                "ends_at": history.as_iso(n.ends_at),
                "reads": reads.get(str(n.id), 0),
                "words": hits,
            }
        )
    this_week = sum(1 for n in ns if n.published and (history.aware(n.starts_at) or now) >= week)
    return {"items": items, "week_sent": this_week, "week_limit": 1}
