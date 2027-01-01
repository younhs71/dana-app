"""코드 · 설정값 · 오류 메시지 조회 + 운영 값(크레딧 잔액) 입력(SRV-ADM-12, 와이어프레임 v4.2 ⑪ · ⑫, A6 제안 2 · 3).

- ⑪ 설정값: 설계안 '하드코딩 값' 표 중 와이어프레임 9줄. 서버에 있는 값은 서버 상수에서 읽고,
  앱에만 있는 값은 코드 기본값을 그대로 적는다
  (앱이 서버에서 설정을 읽는 전환은 MVP 결함 처리 다음 회차, 편집 · 발행은 P1).
- ⑪ 코드: 서버 schema_spec.ENUMS(DB 제약과 같은 값 목록) + 한글 메타(code_meta 표, 없으면 code_meta.py 기본값).
  희성님 12/20 10:55 카드 '앱 값은 잠그고 예약 등록': 앱이 쓰는 값은 메타만 고침(저장 전 확인 ADM0081),
  새 값은 '예약'으로 등록 · 숨기기(지우지 않음). 설정 줄 한글 메타(setting_meta)와 서버 숫자 4개(knobs)도 고침.
- ⑪ 운영 값: 크레딧 잔액(금액@기준일) 입력 → admin_setting + 감사 → 상태판 바로 반영(A1 결정 12/13 19:29).
- ⑫ 메시지: 서버 errors.py의 코드를 자동으로 모으고(새 코드가 생기면 자동 줄),
  앱 화면 · 문구는 아래 표, 7일 건수는 error_tally.
"""

from datetime import date, timedelta

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import code_meta, cost, errors, history, knobs
from ...db import get_db
from ...models import AdminSetting, CodeMeta, SettingMeta
from .auth import Admin, current_admin, record

router = APIRouter(include_in_schema=False)

# 등급: security 보안 · alarm 알람 · normal 일반 · ops 기술운영(설계안 '위험 등급')
GRADE_WORD = {"security": "보안", "alarm": "알람", "normal": "일반", "ops": "기술운영"}
FAMILY_WORD = {"no": "아니요", "new": "예 · 새 가족 처음 값만", "yes": "예"}

# 설정 줄 기본값: 키 → (한글 이름, 설명, 쓰이는 곳, 가족이 바꿈, 등급, 값 출처, 서버 숫자 키들)
SETTING_ROWS: dict[str, tuple[str, str, str, str, str, str, tuple[str, ...]]] = {
    "invite": (
        "초대 링크 · 코드",
        "가족초대 링크와 6자리 코드가 열려 있는 시간",
        "G1 · OP11q · F2",
        "no",
        "security",
        "server",
        ("invite_link_days", "invite_code_minutes"),
    ),
    "transfer": (
        "새 폰 옮기기 번호",
        "새 폰으로 옮길 때 쓰는 번호의 유효 시간과 틀림 잠금",
        "O03a · X7t",
        "no",
        "security",
        "server",
        ("transfer_hours", "code_tries", "code_tries_all", "family_transfer_minutes", "device_new_max"),
    ),
    "erase": (
        "탈퇴 뒤 지우기",
        "초기화 뒤 서버에서 실제로 지우기까지 · 오래 안 쓴 기록(동의서 속 숫자 — 바꾸면 약관 판이 올라가 다시 동의)",
        "OP5a · 처리방침 · 오래 안 쓴 기록 알림",
        "no",
        "security",
        "server",
        ("erase_days", "push_ttl_min", "idle_days", "idle_notice_days"),
    ),
    "support_limits": (
        "문의 한도",
        "문의 보관 기간과 본문 글자 · 사진 장 수 · 사진 크기",
        "X12a · X13",
        "no",
        "normal",
        "server",
        ("support_keep_days", "support_body_max", "support_photo_max", "support_photo_mb"),
    ),
    "support_room": (
        "오류 접수 방",
        "한 번에 붙이는 수와 크기 · 이어 적기 시간 · 붙인 것 보관 · 시험한 안드로이드(밖이면 안내만)",
        "C13 · C13a · C13v",
        "no",
        "normal",
        "server",
        (
            "support_file_max",
            "support_doc_mb",
            "support_files_mb",
            "support_join_minutes",
            "support_file_fixed_days",
            "support_file_days",
            "tested_android_min",
            "tested_android_max",
        ),
    ),
    "symptom_media": (
        "아픈 곳 사진 · 동영상 한도",
        "기록 하나의 사진 장 수와 동영상 길이(둘 다 찍은 폰에만 저장)",
        "S1",
        "new",
        "normal",
        "app",
        ("symptom_photo_max", "symptom_video_seconds"),
    ),
    "place_first": (
        "아픈 곳 처음 목록",
        "처음 아픈 곳을 적을 때 병 · 약에서 가져와 목록에 넣는 말의 수",
        "S1 · K5 · E3",
        "new",
        "normal",
        "app",
        ("place_from_disease_max", "place_from_drug_max"),
    ),
    "place_ask": (
        "자주 아픈 곳 등록 권하기",
        "대화방에서 권하는 때(처음 적은 날부터 며칠 · 몇 번부터) · 한 번에 보이는 수 · 나중에 뒤 다시 묻기",
        "C2w (SC19) · C2m (SC20)",
        "new",
        "normal",
        "app",
        (
            "place_ask_days",
            "place_ask_times_min",
            "place_ask_show_max",
            "place_ask_again_days",
            "place_ask_again_max",
            "place_new_med_max",
        ),
    ),
    "reask": (
        "미루기 · 다시 묻는 간격 선택지",
        "약 물음 '조금 있다가'(C9)와 아이 폰 '조금 뒤에'(F5)에 보이는 분 선택지",
        "C9 · F5",
        "new",
        "alarm",
        "app",
        ("snooze_choices",),
    ),
    "phone_alarm": (
        "폰 약 알람 간격",
        "폰이 꺼져 있던 동안 지난 약을 늦게라도 울리는 한계, 알림 '나중에' 간격, 미리 알림 · 다시 알림에서 고를 수 "
        "있는 분. 새 앱을 깐 폰만 따르므로 모든 폰이 새 앱이 된 뒤에 바꾼다",
        "S2 · 알림 설정",
        "no",
        "alarm",
        "app",
        ("late_window_min", "later_minutes", "pre_mins_choices", "again_mins_choices"),
    ),
    "care_notice": (
        "진료 · 약 끝나기 전 알림",
        "진료 전날 알림과 하루 요약을 보내는 저녁 시각, 약 끝나기 며칠 전에 알릴지, 폰이 며칠 앞까지 미리 걸어 둘지. "
        "새 앱을 깐 폰만 따르므로 모든 폰이 새 앱이 된 뒤에 바꾼다",
        "SC14 · SC15 · GM8",
        "no",
        "alarm",
        "server",
        ("evening_hour", "med_end_days_before", "care_horizon_days"),
    ),
    "phone_keep": (
        "폰 기록 보관",
        "폰 안 사본을 며칠치 두는지(서버 원본은 그대로)",
        "기록 화면",
        "no",
        "normal",
        "app",
        ("phone_keep_days",),
    ),
    "guardian_after": (
        "엄마에게 알릴 때",
        "환자 기록이 없을 때 보호자에게 알리기까지",
        "F5 (IX-16)",
        "new",
        "alarm",
        "server",
        ("late_notice_min",),
    ),
    "guardian_mode": (
        "보호자 알림 받는 방식",
        "보호자마다 매번 · 약을 안 먹었을 때만 · 안 받음",
        "S7 (IX-16)",
        "new",
        "alarm",
        "app",
        (),
    ),
    "alert_timing": (
        "보호자 알림 시점",
        "'매번' 알림을 약 시각부터 보낼 수 있는 폭, 지난 약을 거슬러 알리지 않는 한계, 어른이 많이 아플 때 알리는 세기",
        "S7 · S5n · 매번 알림",
        "no",
        "alarm",
        "server",
        ("on_time_window_min", "alert_lookback_hours", "risk_adult_from"),
    ),
    "elder": (
        "어르신 화면",
        "크게 보기를 미리 권하는 나이와, 4단계 이상 아팠을 때 몇 분 뒤에 다시 여쭤볼지. 켜고 끄기는 배포 정책의 스위치",
        "E0 · E2r · E2rL",
        "no",
        "normal",
        "server",
        ("elder_from_age", "elder_recheck_choices"),
    ),
    "invite_nudge": (
        "초대 안 열림 알림",
        "보낸 초대를 며칠 동안 열지 않으면 만든 사람 방에 알리는지(SC13)",
        "SC13",
        "no",
        "normal",
        "server",
        ("invite_unopened_days",),
    ),
    "record_window": (
        "기록 시각 기준",
        "약 시각 몇 시간 전부터 '먹었어요'를 받는지와, 예정과 몇 시간 넘게 차이 나면 '나중에 적음'인지",
        "H1 · C1 · K2 · C10",
        "no",
        "normal",
        "server",
        ("early_record_hours", "late_record_hours"),
    ),
    "quiet": ("조용한 시간 · 하루 상한", "약 알림 말고 다른 알림을 쉬는 시간", "앱 2.4", "no", "normal", "app", ()),
    "chat_keep": ("대화 보관 기간", "대화방 글을 폰에 남겨 두는 기간", "X16", "yes", "normal", "app", ()),
    "dict_refresh": (
        "약 사전 새로고침",
        "폰이 약 사전을 다시 받는 주기",
        "MNA1 · MN2",
        "no",
        "normal",
        "server",
        ("drug_dict_refresh_days",),
    ),
    "app_limits": (
        "앱 안 기간 · 한도",
        "배너 안 보기 · 새 앱 안내 숨김 · 다시 동의 미루기 기간, 가족 폰 번호 칸 수, 투약일수 확인(노랑) 기준",
        "H1 · C7 · X14c · X3 · MN2",
        "no",
        "normal",
        "server",
        (
            "banner_hide_days",
            "app_notice_hide_days",
            "notice_line_days",
            "consent_defer_days",
            "family_phone_max",
            "med_days_check_over",
        ),
    ),
    "account": (
        "계정 연결(Google · 카카오)",
        "혼자 쓰는 사람에게 계정 연결을 다시 안내하는 간격(0 = 다시 안내 안 함)과, 가족 연결(초대 만들기 · 받기)에 "
        "계정(Google · 카카오)을 요구하는 스위치(두 폰 시험 통과 전에는 끔), "
        "한 사람이 하루에 보낼 수 있는 Google 주소 초대 수",
        "OP5a · X7g · F2 · OGI",
        "no",
        "security",
        "server",
        ("account_nudge_days", "family_requires_account", "account_invite_daily"),
    ),
    "handover": (
        "폰을 바꾼 뒤 이전 폰",
        "이어받아 풀린 이전 폰이 안 보낸 기록을 다시 올려 보는 날 수(그 뒤에는 비움)와, 다른 폰의 기록을 이어 쓸 때 "
        "카카오 비밀번호를 다시 확인한 것으로 보는 시간",
        "O00r · O03r2",
        "no",
        "security",
        "server",
        ("handover_retry_days", "reauth_minutes"),
    ),
    "moves": (
        "새 폰으로 옮기는 동안",
        "새 폰에서 마치는 기한(지나면 새 폰에 받은 것을 지움), 가족이 연결할 때 이전 폰의 허락을 기다리는 시간, "
        "이전 폰을 쓸 수 없다고 할 수 있을 때까지, 옮기는 동안 '기록 없음' 알림을 미루는 시간",
        "O03v · O03w · X3w",
        "no",
        "security",
        "server",
        ("move_finish_hours", "move_ask_minutes", "move_ask_wait_minutes", "moving_quiet_minutes"),
    ),
    "tick": ("tick 주기", "서버 주기 작업(알림 · 밤 마감) 간격", "서버(조회만)", "no", "ops", "server", ()),
}


def _setting_value(db: Session, key: str) -> str:
    kv = lambda k: knobs.value(db, k)  # noqa: E731
    sc = knobs.choices(db, "snooze_choices")
    return {
        "invite": f"링크 {kv('invite_link_days')}일 · 1회 / 코드 {kv('invite_code_minutes')}분",
        "transfer": (
            f"{kv('transfer_hours')}시간 · 1회 · {kv('code_tries')}번 틀리면 {kv('invite_code_minutes')}분 잠금"
            f" · 모든 폰을 합쳐 {kv('code_tries_all')}번 · 새 폰 등록 {kv('device_new_max')}대"
            f" · 가족 도움 번호 {kv('family_transfer_minutes')}분"
        ),
        "erase": (
            f"{kv('erase_days')}일 뒤 지움 · 못 전한 알림 {kv('push_ttl_min')}분 뒤 버림"
            f" · {kv('idle_days')}일 안 쓰면 {kv('idle_notice_days')}일 전 알리고 지움"
        ),
        "support_limits": (
            f"보관 {kv('support_keep_days')}일 · 본문 {kv('support_body_max')}자 · 사진 {kv('support_photo_max')}장"
            f" · {kv('support_photo_mb')}MB"
        ),
        "support_room": (
            f"한 번에 {kv('support_file_max')}개 · 문서 {kv('support_doc_mb')}MB · 합계 {kv('support_files_mb')}MB"
            f" · 이어 적기 {kv('support_join_minutes')}분"
            f" · 고친 뒤 {kv('support_file_fixed_days')}일, 가장 길게 {kv('support_file_days')}일 보관"
        ),
        "symptom_media": f"사진 {kv('symptom_photo_max')}장 · 동영상 {kv('symptom_video_seconds')}초",
        "place_first": f"병에서 {kv('place_from_disease_max')}개 · 약에서 {kv('place_from_drug_max')}개까지",
        "place_ask": (
            f"처음 적고 {kv('place_ask_days')}일 뒤 · {kv('place_ask_times_min')}번부터"
            f" · {kv('place_ask_show_max')}곳까지"
            f" · 나중에 뒤 {kv('place_ask_again_days')}일마다 {kv('place_ask_again_max')}번 더"
            f" · 새 약 뒤 {kv('place_new_med_max')}개까지"
        ),
        "app_limits": (
            f"배너 {kv('banner_hide_days')}일 · 새 앱 안내 {kv('app_notice_hide_days')}일"
            f" · 공지 한 줄 {kv('notice_line_days')}일"
            f" · 미루기 {kv('consent_defer_days')}일"
            f" · 가족 폰 {kv('family_phone_max')}개"
            f" · 투약일수 {kv('med_days_check_over')}일 초과 확인"
        ),
        "reask": f"새 가족 처음 값 {knobs.snooze_default(sc)}분 ({' · '.join(str(m) for m in sc)})",
        "phone_alarm": (
            f"늦은 알림 {kv('late_window_min')}분까지 · 나중에 {kv('later_minutes')}분"
            f" · 미리 {'/'.join(map(str, knobs.choices(db, 'pre_mins_choices')))}분"
            f" · 다시 {'/'.join(map(str, knobs.choices(db, 'again_mins_choices')))}분"
        ),
        "care_notice": (
            f"저녁 {kv('evening_hour')}시 · 약 끝나기 {kv('med_end_days_before')}일 전"
            f" · {kv('care_horizon_days')}일 앞까지 걸어 둠"
        ),
        "handover": f"{kv('handover_retry_days')}일 다시 올려 봄 · 다시 확인 {kv('reauth_minutes')}분",
        "moves": (
            f"{kv('move_finish_hours')}시간 안에 마침 · 허락 {kv('move_ask_minutes')}분"
            f"({kv('move_ask_wait_minutes')}분 뒤 가족이 이어 줌) · 가족 알림 {kv('moving_quiet_minutes')}분 미룸"
        ),
        "phone_keep": f"{kv('phone_keep_days')}일",
        "alert_timing": (
            f"약 시각부터 {kv('on_time_window_min')}분 안 · {kv('alert_lookback_hours')}시간 지난 약은 안 알림"
            f" · 어른은 세기 {kv('risk_adult_from')}부터"
        ),
        "elder": (
            f"{kv('elder_from_age')}세부터 권함"
            f" · 다시 여쭤보기 {'/'.join(map(str, knobs.choices(db, 'elder_recheck_choices')))}분"
        ),
        "invite_nudge": f"보낸 지 {kv('invite_unopened_days')}일 · 링크가 살아 있을 때 한 번",
        "record_window": (
            f"약 시각 {kv('early_record_hours')}시간 전부터 · {kv('late_record_hours')}시간 넘게 차이 나면 나중에 적음"
        ),
        "guardian_after": f"처음 값 {kv('late_notice_min')}분 (15 · 30 · 60 · 알리지 않기) · 20분 안팎 늦을 수 있음",
        "guardian_mode": "기록 없을 때만 (매번 · 받지 않음)",
        "quiet": "22~07시 · 약 알림 빼고 3개",
        "chat_keep": "7일 (하루 · 3일 · 30일 · 90일)",
        "dict_refresh": f"{kv('drug_dict_refresh_days')}일 (앱 시작 때 판 비교는 F-06)",
        "account": (
            (f"다시 안내 {kv('account_nudge_days')}일" if kv("account_nudge_days") else "다시 안내 안 함")
            + (" · 가족 연결에 계정 필요(켬)" if kv("family_requires_account") else " · 가족 연결에 계정 필요 없음(끔)")
            + f" · 주소 초대 하루 {kv('account_invite_daily')}건"
        ),
        "tick": "20분 · 24시간",
    }[key]


def _plain(v: int | tuple[int, ...]) -> int | list[int]:
    return list(v) if isinstance(v, tuple) else v


def _shown(v: int | list[int]) -> int | str:
    """저장 전 확인 · 감사 이력에 보이는 값: 목록은 '10 · 20 · 30 · 60'"""
    return " · ".join(str(x) for x in v) if isinstance(v, list) else v


def _alias(db: Session, admin_id: str | None) -> str | None:
    if not admin_id:
        return None
    from ...models import AdminUser

    u = db.get(AdminUser, admin_id)
    return u.alias if u else None


def _settings(db: Session) -> list[dict]:
    metas = {m.key: m for m in db.query(SettingMeta).all()}
    out = []
    for k, (n, d, w, f, g, src, knob_keys) in SETTING_ROWS.items():
        m = metas.get(k)
        out.append(
            {
                "key": k,
                "name": m.name_ko if m else n,
                "description": m.description if m else d,
                "where": m.used_in if m else w,
                "value": _setting_value(db, k),
                "family": FAMILY_WORD[f],
                "grade": g,
                "grade_word": GRADE_WORD[g],
                "source": src,
                "fields": [
                    {
                        "key": kk,
                        "label": knobs.KNOBS[kk].label,
                        "unit": knobs.KNOBS[kk].unit,
                        "value": knobs.current(db, kk),
                        "default": _plain(knobs.KNOBS[kk].default),
                        "list": knobs.KNOBS[kk].is_list,
                        "n_lo": knobs.KNOBS[kk].n_lo,
                        "n_hi": knobs.KNOBS[kk].n_hi,
                        "lo": knobs.KNOBS[kk].lo,
                        "hi": knobs.KNOBS[kk].hi,
                    }
                    for kk in knob_keys
                ],
                "edited_by": _alias(db, m.updated_by) if m else None,
                "edited_at": m.updated_at.isoformat() if m else None,
            }
        )
    return out


def _codes(db: Session) -> list[dict]:
    rows: dict[str, dict[str, CodeMeta]] = {}
    for r in db.query(CodeMeta).all():
        rows.setdefault(r.grp, {})[r.code] = r
    out = []
    for grp in code_meta.groups():
        mine = rows.get(grp, {})
        gm = mine.get("")
        gname, gused = code_meta.default_group(grp)
        sys_vals = code_meta.system_values(grp)
        reserved = sorted((c for c in mine if c and c not in sys_vals), key=lambda c: (mine[c].created_at, c))
        values = []
        for i, c in enumerate([*sys_vals, *reserved]):
            m = mine.get(c)
            dn, dd = code_meta.default_value(grp, c)
            system = c in sys_vals
            values.append(
                {
                    "code": c,
                    "name": m.name_ko if m else dn,
                    "description": m.description if m else dd,
                    "used_in": m.used_in if m else "",
                    "sort_no": m.sort_no if m and m.sort_no is not None else i + 1,
                    "state": "system" if system else ("reserved" if m and m.enabled else "hidden"),
                    "edited_by": _alias(db, m.updated_by) if m else None,
                }
            )
        values.sort(key=lambda v: (v["sort_no"], v["code"]))
        out.append(
            {
                "group": grp,
                "name": gm.name_ko if gm else gname,
                "description": gm.description if gm else "",
                "used_in": gm.used_in if gm else gused,
                "values": values,
            }
        )
    return out


@router.get("/config")
def config_view(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    row = db.get(AdminSetting, cost.CREDIT_KEY)
    by = _alias(db, row.updated_by) if row is not None else None
    return {"settings": _settings(db), "codes": _codes(db), "credit": cost.credit(db), "credit_by": by}


class MetaIn(BaseModel):
    name_ko: str = Field(min_length=1, max_length=40)
    description: str = Field(default="", max_length=200)
    used_in: str = Field(default="", max_length=200)
    sort_no: int | None = Field(default=None, ge=1, le=999)
    reason: str = Field(default="", max_length=500)
    confirm: bool = False


class CodeIn(MetaIn):
    code: str = Field(min_length=1, max_length=40)


class ReasonIn(BaseModel):
    reason: str = Field(default="", max_length=500)


def _group_or_404(grp: str) -> None:
    if grp not in code_meta.groups():
        raise errors.fail(errors.ADMIN_CODE_NOT_FOUND)


def _code_row(db: Session, grp: str, code: str) -> CodeMeta | None:
    return db.get(CodeMeta, (grp, code))


def _apply(row: CodeMeta, body: MetaIn) -> None:
    row.name_ko = body.name_ko.strip()
    row.description = body.description.strip()
    row.used_in = body.used_in.strip()
    if body.sort_no is not None:
        row.sort_no = body.sort_no


@router.put("/config/codes/{grp}")
def set_group_meta(
    grp: str, body: MetaIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    """코드 그룹 자체의 한글 이름 · 설명 · 쓰이는 곳(앱 동작과 무관 — 확인 단계 없음)"""
    _group_or_404(grp)
    if not body.name_ko.strip():
        raise errors.fail(errors.ADMIN_CODE_BAD)
    row = _code_row(db, grp, "")
    if row is None:
        row = CodeMeta(grp=grp, code="")
        db.add(row)
    _apply(row, body)
    record(db, admin, action="code_meta_set", target=grp, reason=body.reason or "그룹 한글 메타", ok=True)
    db.commit()
    return {"codes": _codes(db)}


@router.put("/config/codes/{grp}/{code}")
def set_code_meta(
    grp: str, code: str, body: MetaIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    """값 하나의 한글 메타. 앱이 쓰는 값은 confirm이 있어야 저장(ADM0081)"""
    _group_or_404(grp)
    row = _code_row(db, grp, code)
    system = code_meta.is_system(grp, code)
    if not system and row is None:
        raise errors.fail(errors.ADMIN_CODE_NOT_FOUND)
    if not body.name_ko.strip():
        raise errors.fail(errors.ADMIN_CODE_BAD)
    if system and not body.confirm:
        before = row.name_ko if row else code_meta.default_value(grp, code)[0]
        raise errors.fail(errors.ADMIN_CONFIRM_CORE, before=before, after=body.name_ko.strip())
    if row is None:
        row = CodeMeta(grp=grp, code=code)
        db.add(row)
    _apply(row, body)
    record(db, admin, action="code_meta_set", target=f"{grp}:{code}", reason=body.reason or "한글 메타", ok=True)
    db.commit()
    return {"codes": _codes(db)}


@router.post("/config/codes/{grp}")
def add_code(grp: str, body: CodeIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """새 값을 '예약'으로 등록(앱 · DB는 아직 안 받음 — 개발 회차에서 ENUMS에 넣으면 '앱 사용 중')"""
    _group_or_404(grp)
    code = body.code.strip()
    if not code_meta.CODE_RE.match(code) or not body.name_ko.strip():
        raise errors.fail(errors.ADMIN_CODE_BAD)
    if code_meta.is_system(grp, code) or _code_row(db, grp, code) is not None:
        raise errors.fail(errors.ADMIN_CODE_EXISTS)
    row = CodeMeta(grp=grp, code=code, enabled=True)
    _apply(row, body)
    db.add(row)
    record(db, admin, action="code_add", target=f"{grp}:{code}", reason=body.reason or "예약 값 등록", ok=True)
    db.commit()
    return {"codes": _codes(db)}


def _toggle(db: Session, admin: Admin, grp: str, code: str, on: bool, reason: str) -> dict:
    _group_or_404(grp)
    if code_meta.is_system(grp, code):
        raise errors.fail(errors.ADMIN_CODE_LOCKED)
    row = _code_row(db, grp, code)
    if row is None or code == "":
        raise errors.fail(errors.ADMIN_CODE_NOT_FOUND)
    row.enabled = on
    record(
        db,
        admin,
        action="code_show" if on else "code_hide",
        target=f"{grp}:{code}",
        reason=reason or ("다시 씀" if on else "사용 안 함"),
        ok=True,
    )
    db.commit()
    return {"codes": _codes(db)}


@router.post("/config/codes/{grp}/{code}/hide")
def hide_code(
    grp: str, code: str, body: ReasonIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    """삭제 = 숨기기(사용 안 함). 줄은 지우지 않는다(실사용 시험 중 데이터 유지)"""
    return _toggle(db, admin, grp, code, False, body.reason.strip())


@router.post("/config/codes/{grp}/{code}/show")
def show_code(
    grp: str, code: str, body: ReasonIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    return _toggle(db, admin, grp, code, True, body.reason.strip())


class SettingIn(BaseModel):
    name_ko: str = Field(min_length=1, max_length=40)
    description: str = Field(default="", max_length=200)
    used_in: str = Field(default="", max_length=200)
    values: dict[str, int | list[int]] = Field(default_factory=dict)
    reason: str = Field(default="", max_length=500)
    confirm: bool = False


@router.put("/config/settings/{key}")
def set_setting(
    key: str, body: SettingIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    """설정 줄 한글 메타 + (서버 값 줄이면) 숫자. 숫자가 바뀌면 confirm이 있어야 저장 — 바로 가입 · 옮기기에 쓰인다"""
    spec = SETTING_ROWS.get(key)
    if spec is None:
        raise errors.fail(errors.ADMIN_CODE_NOT_FOUND)
    if not body.name_ko.strip():
        raise errors.fail(errors.ADMIN_CODE_BAD)
    allowed = spec[6]
    changes: dict[str, tuple[int | list[int], int | list[int]]] = {}
    for k, v in body.values.items():
        if k not in allowed:
            raise errors.fail(errors.ADMIN_CODE_NOT_FOUND)
        kn = knobs.KNOBS[k]
        if kn.is_list:
            # 목록 키: 항목 수 n_lo~n_hi · 항목 lo~hi · 겹침 없음(knobs.parse_list와 같은 규칙). 작은 것부터 저장
            got = knobs.parse_list(kn, ",".join(str(x) for x in v)) if isinstance(v, list) else None
            if got is None:
                raise errors.fail(errors.ADMIN_SETTING_RANGE, key=k, lo=kn.lo, hi=kn.hi)
            v = got
        elif isinstance(v, list) or not kn.lo <= v <= kn.hi:
            raise errors.fail(errors.ADMIN_SETTING_RANGE, key=k, lo=kn.lo, hi=kn.hi)
        now_v = knobs.current(db, k)
        if v != now_v:
            changes[k] = (now_v, v)
    if changes and not body.confirm:
        raise errors.fail(
            errors.ADMIN_CONFIRM_CORE,
            changes=[
                {
                    "key": k,
                    "label": knobs.KNOBS[k].label,
                    "unit": knobs.KNOBS[k].unit,
                    "before": _shown(a),
                    "after": _shown(b),
                }
                for k, (a, b) in changes.items()
            ],
        )
    m = db.get(SettingMeta, key)
    if m is None:
        m = SettingMeta(key=key)
        db.add(m)
    m.name_ko = body.name_ko.strip()
    m.description = body.description.strip()
    m.used_in = body.used_in.strip()
    for k, (_, v) in changes.items():
        text = ",".join(str(x) for x in v) if isinstance(v, list) else str(v)
        row = db.get(AdminSetting, k)
        if row is None:
            row = AdminSetting(key=k, value=text)
            db.add(row)
        row.value = text
        row.updated_by = admin.id
        row.updated_at = history.now()
    said = " · ".join(
        f"{knobs.KNOBS[k].label} {_shown(a)}→{_shown(b)}{knobs.KNOBS[k].unit}" for k, (a, b) in changes.items()
    )
    target = f"{key}{(' ' + said) if said else ''}"[:200]
    record(db, admin, action="setting_set", target=target, reason=body.reason or "설정 한글 메타", ok=True)
    db.commit()
    return {"settings": _settings(db)}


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
    "FAM0005": "OG2 '코드를 너무 많이 틀렸어요. {code_minutes}분 뒤에 다시 해 주세요'",
    "FAM0006": "OGN '부르는 이름을 적어 주세요'",
    "FAM0007": "X3 '같이 기록하는 가족이 한 명은 있어야 해요'",
    "FAM0008": "X3 '혼자 챙기는 사람이 있어요'",
    "FAM0009": "X3 '이미 빠진 가족이에요'",
    "DEV0002": "처음 화면으로",
    "DEV0003": "O00r '이 폰은 로그아웃됐어요'(까닭 · 때 · 새 폰을 함께 답함)",
    "IDN0008": "O03r2 카카오계정 창(비밀번호 다시 확인)",
    "DEV0004": "O03a '번호가 맞지 않거나 지났어요'",
    "DEV0005": "O03a '번호를 너무 많이 틀렸어요. {code_minutes}분 뒤에 다시 해 주세요'",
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
            "meaning": knobs.fill(db, meaning),
            "app_text": knobs.fill(db, APP_TEXT.get(code, "")),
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
