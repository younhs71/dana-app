"""코드 · 설정값 · 오류 메시지 조회 + 운영 값(크레딧 잔액) 입력(SRV-ADM-12, 와이어프레임 v4.2 ⑪ · ⑫, A6 제안 2 · 3).

- ⑪ 설정값: 설계안 '하드코딩 값' 표 중 와이어프레임 9줄. 서버에 있는 값은 서버 상수에서 읽고,
  앱에만 있는 값은 코드 기본값을 그대로 적는다
  (앱이 서버에서 설정을 읽는 전환은 MVP 결함 처리 다음 회차, 편집 · 발행은 P1).
- ⑪ 코드: 서버 schema_spec.ENUMS(DB 제약과 같은 값 목록). 표시명 편집은 P1.
- ⑪ 운영 값: 크레딧 잔액(금액@기준일) 입력 → admin_setting + 감사 → 상태판 바로 반영(A1 결정 12/13 19:29).
- ⑫ 메시지: 서버 errors.py의 코드를 자동으로 모으고(새 코드가 생기면 자동 줄),
  앱 화면 · 문구는 아래 표, 7일 건수는 error_tally.
"""

from datetime import date, timedelta

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import cost, errors, history, people, transfers
from ...db import get_db
from ...models import AdminSetting
from ...schema_spec import ENUMS
from .auth import Admin, current_admin, record

router = APIRouter(include_in_schema=False)

# 등급: security 보안 · alarm 알람 · normal 일반 · ops 기술운영(설계안 '위험 등급')
GRADE_WORD = {"security": "보안", "alarm": "알람", "normal": "일반", "ops": "기술운영"}


def _settings() -> list[dict]:
    p, t = people, transfers
    rows = [
        (
            "invite",
            "초대 링크 · 코드",
            f"링크 {p.LINK_DAYS}일 · 1회 / 코드 {p.CODE_MINUTES}분",
            "no",
            "security",
            "G1 · OP11q · F2",
            "server",
        ),
        (
            "transfer",
            "새 폰 옮기기 번호",
            f"{t.HOURS}시간 · 1회 · {p.CODE_TRIES}번 틀리면 {p.CODE_MINUTES}분 잠금",
            "no",
            "security",
            "O03a · X7t",
            "server",
        ),
        ("reask", "다시 묻는 간격(아이)", "새 가족 처음 값 30분 (10 · 20 · 30 · 60)", "new", "alarm", "F5", "app"),
        (
            "guardian_after",
            "엄마에게 알릴 때",
            "30분 (15 · 30 · 60 · 알리지 않기) · 20분 안팎 늦을 수 있음",
            "new",
            "alarm",
            "F5 (IX-16)",
            "app",
        ),
        (
            "guardian_mode",
            "보호자 알림 받는 방식",
            "기록 없을 때만 (매번 · 받지 않음)",
            "new",
            "alarm",
            "S7 (IX-16)",
            "app",
        ),
        ("quiet", "조용한 시간 · 하루 상한", "22~07시 · 약 알림 빼고 3개", "no", "normal", "앱 2.4", "app"),
        ("chat_keep", "대화 보관 기간", "7일 (하루 · 3일 · 30일 · 90일)", "yes", "normal", "X16", "app"),
        ("dict_refresh", "약 사전 새로고침", "7일 (앱 시작 때 판 비교는 F-06)", "no", "normal", "MNA1 · MN2", "app"),
        ("tick", "tick 주기", "20분 · 07:00~23:40", "no", "ops", "서버(조회만)", "server"),
    ]
    family = {"no": "아니요", "new": "예 · 새 가족 처음 값만", "yes": "예"}
    return [
        {
            "key": k,
            "name": n,
            "value": v,
            "family": family[f],
            "grade": g,
            "grade_word": GRADE_WORD[g],
            "where": w,
            "source": s,
        }
        for k, n, v, f, g, w, s in rows
    ]


def _codes() -> list[dict]:
    return [{"group": f"{t}.{c}", "values": list(v)} for (t, c), v in ENUMS.items()]


@router.get("/config")
def config_view(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    row = db.get(AdminSetting, cost.CREDIT_KEY)
    by = None
    if row is not None and row.updated_by:
        from ...models import AdminUser

        u = db.get(AdminUser, row.updated_by)
        by = u.alias if u else None
    return {"settings": _settings(), "codes": _codes(), "credit": cost.credit(db), "credit_by": by}


class CreditIn(BaseModel):
    amount: float = Field(ge=0, le=100000)
    on: date
    reason: str = Field(default="", max_length=500)


@router.post("/config/credit")
def set_credit(body: CreditIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """크레딧 잔액(포털에서 본 값)을 손으로 넣는다. 기준일은 오늘(서울)이나 그 앞만"""
    today = (history.now() + timedelta(hours=9)).date()
    if body.on > today:
        raise errors.fail(errors.ADMIN_BAD_CREDIT)
    value = f"{body.amount:g}@{body.on.isoformat()}"
    row = db.get(AdminSetting, cost.CREDIT_KEY)
    if row is None:
        row = AdminSetting(key=cost.CREDIT_KEY, value=value)
        db.add(row)
    row.value = value
    row.updated_by = admin.id
    row.updated_at = history.now()
    record(db, admin, action="credit_set", target=value, reason=body.reason.strip() or "포털 잔액 옮겨 적음", ok=True)
    db.commit()
    return {"credit": cost.credit(db), "credit_by": admin.alias}


# ── ⑫ 메시지 ──────────────────────────────────────────────────────

AREA_WORD = {
    "COM": "공통",
    "DEV": "기기",
    "APP": "앱 판",
    "FAM": "가족",
    "SYN": "동기화",
    "SUP": "도움 · 문의",
    "ADM": "관리자 웹",
}
# 앱 화면 · 사용자 문구(사용자에게 보이는 말은 화면 묶음이 정함 — 여기는 조회용 대응표, 편집은 P1)
APP_TEXT = {  # 앱 data/invites.ts · people.ts · transfers.ts · 화면 문구 그대로(12/13 main)
    "FAM0002": "OG2 '이 폰은 이미 다나를 쓰고 있어요'",
    "FAM0003": "OG2 '없거나 이미 쓴 초대예요'",
    "FAM0004": "OG2 · OGL '초대 기한이 지났어요. 새 코드를 받아 주세요'",
    "FAM0005": "OG2 '코드를 너무 많이 틀렸어요. 10분 뒤에 다시 해 주세요'",
    "FAM0006": "OGN '부르는 이름을 적어 주세요'",
    "FAM0007": "X3 '같이 기록하는 가족이 한 명은 있어야 해요'",
    "FAM0008": "X3 '혼자 챙기는 사람이 있어요'",
    "FAM0009": "X3 '이미 빠진 가족이에요'",
    "DEV0002": "처음 화면으로",
    "DEV0003": "O00r '이 폰은 연결이 풀렸어요'",
    "DEV0004": "O03a '번호가 맞지 않거나 지났어요'",
    "DEV0005": "O03a '번호를 너무 많이 틀렸어요. 10분 뒤에 다시 해 주세요'",
    "SUP0001": "X1 '도움 · 문의' 줄 숨김",
    "APP0001": "X14a 업데이트가 필요해요",
}
NEW_CODES = {"DEV0003": "F-03"}  # 새로 생긴 코드(와이어프레임 '새로 · F-03')


def _all_codes() -> list[tuple[int, str, str]]:
    out = []
    for name in dir(errors):
        v = getattr(errors, name)
        is_err = isinstance(v, tuple) and len(v) == 3 and isinstance(v[0], int) and isinstance(v[1], str)
        if is_err and len(v[1]) == 7 and v[1][:3].isalpha() and v[1][3:].isdigit():
            out.append(v)
    seen: dict[str, tuple[int, str, str]] = {}
    for v in out:
        seen.setdefault(v[1], v)
    return sorted(seen.values(), key=lambda v: (v[1][:3], v[1]))


@router.get("/messages")
def messages(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    counts = history.codes_since(db, history.now() - timedelta(days=7))
    items = [
        {
            "code": code,
            "area": code[:3],
            "area_word": AREA_WORD.get(code[:3], code[:3]),
            "status": status,
            "meaning": meaning,
            "app_text": APP_TEXT.get(code, ""),
            "new": NEW_CODES.get(code),
            # 관리자 웹 자신의 코드(ADM)는 세지 않는다
            "count_7d": None if code.startswith("ADM") else counts.get(code, 0),
        }
        for status, code, meaning in _all_codes()
    ]
    return {
        "items": items,
        "areas": AREA_WORD,
        "server_5xx_7d": history.errors_since(db, history.now() - timedelta(days=7)),
    }
