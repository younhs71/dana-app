"""설정 키 레지스트리 — 운영 정책 값(아키텍처 P-6, 데이터 사전 v4.20 '설정 키 레지스트리', 희성님 12/20).

키마다 기본값 · 최소 · 최대를 여기에 한 번만 둔다. 값은 admin_setting(key = 아래 키, value = 글자)에 두고
줄이 없거나 범위 밖이면 기본값(= 지금까지 코드에 박혀 있던 값)을 쓴다 — 잘못 넣은 값이 가입 · 알림을 막지 않게.

- 정수 키: value(db, key) → int
- 목록 키(`_choices`): choices(db, key) → list[int]. 값 글자는 쉼표로 이은 정수('10,20,30,60'),
  항목 수(n_lo~n_hi) · 항목 범위(lo~hi)를 벗어나거나 겹치면 기본값
- S4 키(약 알람 · 진료와 약 끝 알림 · 폰 기록 보관)는 폰 Kotlin도 같은 값을 읽는다
  (android Knobs.kt가 기본값 · 범위를 한 번 더 지킨다).
  이 키를 모르는 옛 APK는 기본값으로 울리므로, 기본값과 다르게 바꾸는 것은 모든 폰이 새 APK가 된 뒤에 한다

앱은 GET /v1/app/version의 `settings`(settings(db))로 받아 저장해 둔다. 관리자 ⑪에서 바꿀 수 있는 키는
catalog.SETTING_ROWS가 고른다 — 앱 문구가 그 값을 따라가게 고친 뒤(S1~S3)에만 연다.
"""

import re
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass

import sqlalchemy as sa
from sqlalchemy.orm import Session


@dataclass(frozen=True)
class Knob:
    key: str
    label: str
    unit: str
    default: int | tuple[int, ...]
    lo: int
    hi: int
    # 목록 키만: 항목 수 범위
    n_lo: int = 0
    n_hi: int = 0
    # 앱에 보내는 키인가(GET /v1/app/version settings). 모임 값(cm_*)은 서버만 쓴다 — 닫힌 모임이 앱에 새지 않게
    app: bool = True

    @property
    def is_list(self) -> bool:
        return isinstance(self.default, tuple)


def _k(key: str, label: str, unit: str, default: int, lo: int, hi: int) -> Knob:
    return Knob(key, label, unit, default, lo, hi)


def _cm(key: str, label: str, unit: str, default: int, lo: int, hi: int) -> Knob:
    """같은 병 모임 값: 서버와 관리자 웹 '모임'에서만"""
    return Knob(key, label, unit, default, lo, hi, app=False)


def _srv(key: str, label: str, unit: str, default: int, lo: int, hi: int) -> Knob:
    """서버만 쓰는 운영 값(앱 문구에 나오지 않아 앱에 보내지 않는다)"""
    return Knob(key, label, unit, default, lo, hi, app=False)


def _list(key: str, label: str, default: tuple[int, ...], lo: int, hi: int, n_lo: int, n_hi: int) -> Knob:
    return Knob(key, label, "분 목록", default, lo, hi, n_lo, n_hi)


# 순서 · 값은 데이터 사전 v4.20 표 그대로(tests/test_settings_s0.py가 사전 표와 대조)
KNOBS: dict[str, Knob] = {
    k.key: k
    for k in (
        # S1 문구 어긋남 (앞 4개는 12/20 관리자 ⑪에서 이미 바꾸는 중 — 이름 그대로)
        _k("invite_link_days", "초대 링크 유효", "일", 7, 1, 30),
        _k("invite_code_minutes", "6자리 코드 유효 · 잠금", "분", 10, 5, 60),
        _k("code_tries", "코드 틀림 허용", "번", 5, 3, 10),
        _k("transfer_hours", "새 폰 옮기기 번호 유효", "시간", 1, 1, 72),
        _k("family_transfer_minutes", "가족 도움 옮기기 번호 유효", "분", 10, 5, 60),
        _srv("code_tries_all", "코드 틀림 허용(모든 폰을 합쳐)", "번", 30, 10, 300),
        _srv("device_new_max", "한 곳에서 새로 등록하는 폰 수(10분)", "대", 20, 5, 200),
        _k("late_notice_min", "보호자 '놓쳤을 때' 알림 처음 값", "분", 30, 10, 120),
        # S2 동의서 · 보관 · 한도
        _k("erase_days", "탈퇴 뒤 지우기까지", "일", 30, 7, 90),
        _k("idle_days", "오래 안 쓴 기록 기준", "일", 365, 180, 1095),
        _k("idle_notice_days", "오래 안 쓴 기록 지우기 전 알림", "일", 30, 14, 90),
        _k("push_ttl_min", "알림 내용 서버 보관", "분", 60, 10, 180),
        _k("support_keep_days", "문의 보관", "일", 365, 90, 1095),
        _k("banner_hide_days", "배너 '안 보기' 기간", "일", 7, 1, 30),
        _k("app_notice_hide_days", "새 앱 안내 × 뒤 숨김", "일", 3, 1, 30),
        _k("notice_line_days", "공지 한 줄을 띄우는 기간(올린 날부터)", "일", 14, 1, 60),
        _k("consent_defer_days", "다시 동의 미루기", "일", 7, 1, 14),
        _k("drug_dict_refresh_days", "약 사전 받기 주기", "일", 7, 1, 30),
        _k("support_body_max", "문의 본문 글자 수", "자", 1000, 200, 3000),
        _k("support_photo_max", "문의 사진 장 수", "장", 3, 0, 5),
        _k("support_photo_mb", "문의 사진 한 장 크기", "MB", 2, 1, 5),
        # 오류 접수 방(명세 v4.122)
        _k("support_file_max", "오류 접수 한 번에 붙이는 수", "개", 5, 1, 10),
        _k("support_doc_mb", "오류 접수 문서 한 개 크기", "MB", 5, 1, 10),
        _k("support_files_mb", "오류 접수 한 번에 보내는 합계", "MB", 10, 2, 15),
        _k("support_join_minutes", "오류 접수 이어 적기", "분", 10, 0, 60),
        _srv("support_file_fixed_days", "오류 접수 붙인 것 지우기(고친 뒤)", "일", 30, 7, 90),
        _srv("support_file_days", "오류 접수 붙인 것 보관(가장 길게)", "일", 90, 30, 365),
        _k("tested_android_min", "시험한 안드로이드(가장 낮은)", "판", 14, 14, 30),
        _k("tested_android_max", "시험한 안드로이드(가장 높은)", "판", 17, 14, 40),
        _k("symptom_photo_max", "아픈 곳 사진 장 수", "장", 3, 0, 5),
        _k("symptom_video_seconds", "아픈 곳 동영상 길이", "초", 60, 10, 60),
        _k("family_phone_max", "가족 폰 수(번호 칸)", "개", 3, 1, 5),
        _k("med_days_check_over", "투약일수 확인(노랑) 기준", "일", 90, 30, 365),
        # S3 알림 값(웹 · 서버)
        _list("snooze_choices", "미루기 선택지", (10, 20, 30, 60), 1, 180, 2, 6),
        _k("on_time_window_min", "정시 알림 허용 폭", "분", 40, 20, 90),
        _k("alert_lookback_hours", "지난 약 거슬러 알리지 않는 한계", "시간", 6, 1, 12),
        _k("risk_adult_from", "어른 '많이 아플 때' 보호자 알림 기준 세기", "단계", 4, 3, 5),
        # 어르신 화면(MVP2, 요구사항 NFR-ACC-002)
        _k("elder_from_age", "어르신 화면을 권하는 나이", "세", 75, 60, 90),
        _list("elder_recheck_choices", "많이 아플 때 다시 여쭤보기(기록 뒤)", (30, 60), 10, 180, 1, 2),
        _k("invite_unopened_days", "초대 뒤 안 열면 보호자 알림", "일", 2, 1, 7),
        _k("late_record_hours", "'나중에 적음' 기준", "시간", 2, 1, 12),
        _k("early_record_hours", "약 시각 전 적기 가능", "시간", 1, 1, 3),
        # IDN Google 가입 · 가족 연결(데이터 사전 v4.23).
        # 희성님 12/25 계획서 8장 ④: 가족 연결 계정 필요는 두 폰 시험 통과 뒤 켬
        _k("account_nudge_days", "계정 연결 다시 안내", "일", 7, 0, 30),
        _k("family_requires_account", "가족 연결에 계정 필요(0 끔 · 1 켬)", "끔/켬", 0, 0, 1),
        _k("account_invite_daily", "Google 주소 초대 하루 한도", "건", 5, 1, 20),
        # 탈퇴 · 폰 이전 WDR-1(데이터 사전 v4.41)
        _k("handover_retry_days", "이전 폰의 안 보낸 기록 다시 올려 보기", "일", 7, 1, 30),
        _k("reauth_minutes", "비밀번호를 다시 확인한 것으로 보는 시간", "분", 5, 1, 30),
        # 두 단계 옮기기와 이전 폰의 허락 WDR-2(데이터 사전 v4.53)
        _srv("move_finish_hours", "새 폰에서 옮기기를 마치는 기한", "시간", 24, 1, 72),
        _srv("move_ask_wait_minutes", "이전 폰을 쓸 수 없다고 할 수 있을 때까지", "분", 10, 5, 60),
        _srv("move_ask_minutes", "이전 폰의 허락을 기다리는 시간", "분", 60, 20, 240),
        _srv("moving_quiet_minutes", "옮기는 동안 가족의 '기록 없음' 알림을 미루는 시간", "분", 60, 10, 240),
        # S4 폰 값(데이터 사전 v4.27). 약 알람이 빠지지 않게 하한을 둔다
        _k("late_window_min", "지난 약 알림 새로 걸지 않는 한계", "분", 30, 30, 120),
        _k("later_minutes", "알림 '나중에'", "분", 10, 5, 30),
        _list("pre_mins_choices", "약 시각 전 알림 선택지", (5, 10, 15, 30), 5, 60, 2, 6),
        _list("again_mins_choices", "다시 알림 선택지", (15, 30, 60), 10, 120, 2, 4),
        _k("evening_hour", "진료 전날 · 하루 요약 시각", "시", 20, 18, 21),
        _k("care_horizon_days", "진료 · 약 끝 알림 미리 거는 날", "일", 8, 8, 14),
        _k("med_end_days_before", "약 끝 알림 며칠 전", "일", 3, 2, 7),
        _k("phone_keep_days", "폰 기록 보관", "일", 90, 90, 365),
        # 아픈 곳 고르기(명세 v4.110)
        _k("place_from_disease_max", "처음 목록에 병에서 넣는 말", "개", 2, 0, 4),
        _k("place_from_drug_max", "처음 목록에 약에서 넣는 말", "개", 2, 0, 4),
        _k("place_ask_days", "등록을 권하기까지", "일", 7, 3, 30),
        _k("place_ask_times_min", "자주로 치는 횟수(이 수부터)", "번", 2, 2, 10),
        _k("place_ask_show_max", "한 번에 권하는 곳", "개", 3, 1, 5),
        _k("place_ask_again_days", "나중에 뒤 다시 묻기까지", "일", 7, 3, 30),
        _k("place_ask_again_max", "나중에 뒤 다시 묻는 횟수", "번", 1, 0, 3),
        _k("place_new_med_max", "새 약 뒤 권하는 말", "개", 2, 0, 4),
        # 같은 병 모임(COM-1, 데이터 사전 v4.40 · 요구사항 FR-COM-003). 스위치 셋은 처음에 모두 닫힘
        _cm("cm_open", "모임 열기", "끔/켬", 0, 0, 1),
        _cm("cm_autocheck", "자동 점검 열기", "끔/켬", 0, 0, 1),
        _cm("cm_peer", "또래 모임 열기", "끔/켬", 0, 0, 1),
        _cm("cm_all_open", "모두의 방 켜기", "끔/켬", 0, 0, 1),
        # 단계마다 다른 값(community/stage.py KEYS)의 기본은 1단계 값, 한도 0은 제한 없음
        _cm("cm_stage", "운영 단계(1 파일럿 · 2 열린 시범 · 3 정식)", "단계", 1, 1, 3),
        _cm("cm_pick_open", "새 병 고르기 화면 열기", "끔/켬", 0, 0, 1),
        _cm("cm_join_days", "가입하고 들어올 수 있는 날", "일", 0, 0, 30),
        _cm("cm_adult_age", "어른으로 보는 나이", "살", 20, 19, 20),
        _cm("cm_elder_age", "어르신으로 보는 나이(병 고르기 묶음)", "살", 65, 60, 80),
        _cm("cm_name_daily_max", "한 폰이 하루에 넣어 달라고 보내는 이름", "개", 20, 1, 100),
        _cm("cm_room_active_max", "대화방 요즘 말하는 사람 한도", "명", 0, 0, 100),
        _cm("cm_active_days", "'요즘'의 기준", "일", 7, 1, 30),
        _cm("cm_room_total_max", "대화방 모두 한도", "명", 0, 0, 300),
        _cm("cm_wait_open_max", "새 대화방을 여는 기다림 수", "명", 10, 2, 50),
        _cm("cm_seat_idle_days", "안 온 사람 자리를 비우는 날", "일", 30, 7, 90),
        _cm("cm_show_days", "대화가 보이는 날", "일", 7, 1, 30),
        _cm("cm_keep_days", "대화를 보관하는 날", "일", 90, 30, 180),
        _cm("cm_new_days", "새로 온 사람 기간", "일", 0, 0, 14),
        _cm("cm_new_msgs_max", "새로 온 사람 하루 말 수", "개", 20, 5, 200),
        _cm("cm_report_fold_max", "말을 접는 신고 수", "명", 3, 2, 10),
        _cm("cm_kick_votes_max", "글쓰기를 멈추는 추천 수", "명", 5, 3, 10),
        _cm("cm_vote_member_days", "추천할 수 있는 회원 기간", "일", 0, 0, 60),
        _cm("cm_vote_daily_max", "하루 추천 수", "번", 0, 0, 10),
        _cm("cm_vote_ban_days", "까닭 없는 추천 뒤 막는 날", "일", 30, 1, 180),
        _cm("cm_return_days", "내보낸 뒤 돌아오는 날", "일", 30, 1, 180),
        _cm("cm_ban_keep_days", "다시 못 들어오게 한 값 보관", "일", 1095, 180, 1825),
        _cm("cm_remind_hours", "멈춘 사람을 다시 알리는 간격", "시간", 24, 6, 72),
        _cm("cm_name_days", "이름을 다시 바꿀 수 있는 날", "일", 30, 1, 180),
        _cm("cm_edit_min", "말을 고칠 수 있는 시간", "분", 10, 0, 60),
        _cm("cm_leave_days", "나갈 때 지울 수 있는 최근 말", "일", 7, 1, 30),
        _cm("cm_poll_sec", "새 말을 받는 간격", "초", 5, 3, 60),
        _cm("cm_online_min", "'지금'의 기준", "분", 5, 1, 30),
        _cm("cm_repeat_max", "같은 말 되풀이 한도", "번", 0, 0, 10),
        _cm("cm_burst_max", "1분에 보낼 수 있는 말", "개", 15, 5, 60),
        _cm("cm_rec_max", "추천으로 보이는 모임 수", "개", 3, 1, 10),
        _cm(
            "cm_profile_need",
            "내 소개에 꼭 쓰는 칸(1 이름 · 2 환자인지 가족인지 · 3 캐릭터와 한 줄 소개)",
            "묶음",
            1,
            1,
            3,
        ),
        _cm("cm_peer_linked", "또래 모임은 보호자와 이어진 사람만", "끔/켬", 0, 0, 1),
        _cm("cm_light_show_max", "불빛 수를 보이기 시작하는 사람 수", "명", 5, 2, 50),
        _cm("cm_lived_gap_days", "같은 사람에게 다시 부탁하는 간격", "일", 7, 1, 60),
        _cm("cm_lived_daily_max", "겪은 분께 하루에 묻는 수", "번", 1, 1, 5),
        _cm("cm_picked_max", "고른 글 수", "개", 3, 1, 10),
        _cm("cm_recheck_days", "자료를 다시 확인하는 날", "일", 180, 30, 365),
        # 지키기와 운영 한 장(COM-5)
        _cm("cm_report_once", "판매 · 돈 부탁 · 개인정보 신고는 한 번에 접기", "끔/켬", 1, 0, 1),
        _cm("cm_all_users_max", "모두의 방을 두는 가입자 수(넘으면 알림만)", "명", 10000, 100, 100000),
        _cm("cm_want_open_max", "모임을 여는 알림 받기 수", "명", 10, 2, 100),
        _cm("cm_name_ask_max", "이름 후보로 올리는 수", "번", 5, 1, 50),
        _cm("cm_stage_notice_days", "단계를 올리기 전 알리는 날", "일", 7, 1, 30),
        # 알림과 자동 점검(COM-6)
        _cm("cm_push_gap_min", "새 이야기 알림 사이 간격", "분", 30, 5, 240),
        _cm("cm_quiet_from", "모임 알림을 쉬기 시작하는 시각", "시", 22, 0, 23),
        _cm("cm_quiet_to", "모임 알림을 다시 보내는 시각", "시", 7, 0, 23),
        Knob("cm_check_choices", "자동 점검 시각", "시 목록", (9, 13, 18, 23), 0, 23, 1, 8, app=False),
    )
}


def _raw(db: Session | None, key: str) -> str | None:
    if db is None:
        return None
    from .models import AdminSetting

    held = db.info.get(_HELD)
    if held is not None:
        return held.get(key)
    row = db.get(AdminSetting, key)
    return None if row is None else row.value


_HELD = "knobs_held"


@contextmanager
def held(db: Session) -> Iterator[None]:
    """설정값을 한 번에 읽어 이 블록 안에서만 쓴다. 자주 불리는 읽기(모임의 새 말 받기)가 키마다 묻지 않게"""
    from .models import AdminSetting

    before = db.info.get(_HELD)
    db.info[_HELD] = {k: v for k, v in db.execute(sa.select(AdminSetting.key, AdminSetting.value)).tuples()}
    try:
        yield
    finally:
        if before is None:
            db.info.pop(_HELD, None)
        else:
            db.info[_HELD] = before


def parse_int(k: Knob, raw: str | None) -> int | None:
    """범위 안 정수면 그 값, 아니면 None"""
    try:
        v = int(raw)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return v if k.lo <= v <= k.hi else None


def parse_list(k: Knob, raw: str | None) -> list[int] | None:
    """'10,20,30,60' → [10, 20, 30, 60]. 항목 수 · 항목 범위 밖이거나 겹치면 None. 작은 것부터 늘어놓는다"""
    if raw is None:
        return None
    try:
        items = [int(x) for x in raw.split(",") if x.strip()]
    except ValueError:
        return None
    if not k.n_lo <= len(items) <= k.n_hi or len(set(items)) != len(items):
        return None
    if any(not k.lo <= x <= k.hi for x in items):
        return None
    return sorted(items)


def value(db: Session | None, key: str) -> int:
    """정수 키의 지금 값. db가 없으면(세션 밖 객체) 기본값"""
    k = KNOBS[key]
    if not isinstance(k.default, int):
        raise TypeError(f"{key}는 목록 키 — choices()로 읽는다")
    v = parse_int(k, _raw(db, key))
    return k.default if v is None else v


def choices(db: Session | None, key: str) -> list[int]:
    """목록 키의 지금 값"""
    k = KNOBS[key]
    if not isinstance(k.default, tuple):
        raise TypeError(f"{key}는 정수 키 — value()로 읽는다")
    v = parse_list(k, _raw(db, key))
    return list(k.default) if v is None else v


SNOOZE_FIRST = 30  # 미루기 '처음 고름'(데이터 사전 v4.20 `{snooze_default}`)


def snooze_default(items: list[int]) -> int:
    """미루기 선택지에서 처음 골라 둘 값: 30분이 있으면 30, 없으면 30에 가장 가까운 것(같으면 작은 것).
    앱 data/settings.ts snoozeDefault와 같은 규칙"""
    return min(items, key=lambda m: (abs(m - SNOOZE_FIRST), m)) if items else SNOOZE_FIRST


def current(db: Session | None, key: str) -> int | list[int]:
    return choices(db, key) if KNOBS[key].is_list else value(db, key)


def settings(db: Session | None) -> dict[str, int | list[int]]:
    """앱에 보내는 settings 블록: 앱이 쓰는 키(app)의 지금 값(줄이 없으면 기본값)"""
    if db is None:
        return {key: current(None, key) for key, k in KNOBS.items() if k.app}
    from .models import AdminSetting

    keys = [key for key, k in KNOBS.items() if k.app]
    rows = {r.key: r.value for r in db.query(AdminSetting).filter(AdminSetting.key.in_(keys)).all()}
    out: dict[str, int | list[int]] = {}
    for key in keys:
        k = KNOBS[key]
        if k.is_list:
            lv = parse_list(k, rows.get(key))
            out[key] = list(k.default) if lv is None else lv  # type: ignore[arg-type]
        else:
            iv = parse_int(k, rows.get(key))
            out[key] = k.default if iv is None else iv  # type: ignore[assignment]
    return out


# 문구 자리표시자 → 설정 키(데이터 사전 v4.20 '문구 자리표시자' 칸 · 앱 data/settings.ts PLACEHOLDERS와 같다)
PLACEHOLDERS: dict[str, str] = {
    "invite_days": "invite_link_days",
    "code_minutes": "invite_code_minutes",
    "code_tries": "code_tries",
    "transfer_hours": "transfer_hours",
    "family_minutes": "family_transfer_minutes",
    "late_min": "late_notice_min",
    "erase_days": "erase_days",
    "idle_days": "idle_days",
    "idle_notice": "idle_notice_days",
    "push_min": "push_ttl_min",
    "support_days": "support_keep_days",
    "hide_days": "banner_hide_days",
    "defer_days": "consent_defer_days",
    "body_max": "support_body_max",
    "photo_max": "support_photo_max",
    "photo_mb": "support_photo_mb",
    "file_max": "support_file_max",
    "doc_mb": "support_doc_mb",
    "files_mb": "support_files_mb",
    "sym_photo_max": "symptom_photo_max",
    "video_sec": "symptom_video_seconds",
    "phone_max": "family_phone_max",
    "days_over": "med_days_check_over",
    "late_hours": "late_record_hours",
    "early_hours": "early_record_hours",
}
_HOLE = re.compile(r"\{([a-z_]+)\}")


def fill(db: Session | None, text: str) -> str:
    """문구 채우기: '링크 {invite_days}일' → '링크 7일'. 모르는 자리표시자는 그대로 둔다(눈에 띄어 시험에서 잡힘).
    db가 없으면 기본값으로 채운다."""

    def one(m: re.Match[str]) -> str:
        if m.group(1) == "idle_span":  # 동의 문구 '1년 동안 쓰지 않으면'. 앱 fillText와 같은 규칙
            days = int(value(db, "idle_days"))
            return f"{days // 365}년" if days % 365 == 0 else f"{days}일"
        key = PLACEHOLDERS.get(m.group(1))
        return m.group(0) if key is None else str(value(db, key))

    return _HOLE.sub(one, text)


# 동의서(소프트 ① · ②)와 처리방침에 숫자로 적힌 설정 키. 이 값이 기본값에서 달라지면 약관 판이 올라간다(희성님 12/20)
CONSENT_KEYS = ("erase_days", "push_ttl_min", "idle_days")


def consent_suffix(db: Session | None) -> str:
    """동의 문구 판 꼬리표. 동의서 속 기간 숫자가 모두 기본값이면 ''(지금 판 그대로, 다시 묻지 않음),
    하나라도 바뀌었으면 '-e60-p30'처럼 바뀐 값을 담아 판이 올라가게 한다. 앱 consentTextVersion()과 같은 규칙."""
    parts = []
    for key, tag in (("erase_days", "e"), ("push_ttl_min", "p"), ("idle_days", "i")):
        v, d = value(db, key), KNOBS[key].default
        if v != d:
            parts.append(f"-{tag}{v}")
    return "".join(parts)


def is_set(db: Session, key: str) -> bool:
    from .models import AdminSetting

    return db.get(AdminSetting, key) is not None
