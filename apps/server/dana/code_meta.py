"""공통 코드 한글 메타 기본값(관리자 웹 ⑪ 코드 · 설정값, 희성님 12/20 10:55 카드 '앱 값은 잠그고 예약 등록').

- 값 목록의 원본은 schema_spec.ENUMS(DB CHECK · 폰 schema와 같은 값). 여기는 그 값의 한글 이름 · 설명 · 쓰이는 곳.
- 관리자 웹에서 고친 메타는 code_meta 표(0054)에 남고, 표에 줄이 없으면 아래 기본값을 보여 준다
  (언제든 다시 돌릴 수 있는 '미리 채움' — 적재 스크립트 없이 새 코드도 바로 기본값이 붙는다).
- 기본값의 근거: 데이터 사전 v4.18 코드값 · 컬럼 시트, 화면 용어(방 구조 · 보호자 역할 설계 v4.1).
- ENUMS에 있는 값 = '앱 사용 중'(잠금: 메타만 고침). 관리자 웹에서 새로 등록한 값 = '예약'(앱 · DB는 아직 안 받음,
  개발 회차에서 ENUMS에 넣으면 자동으로 '앱 사용 중'). 숨기기(사용 안 함)는 예약 값만.
"""

import re
from collections.abc import Sequence

from .code_meta_ops import OPS
from .record_lines import AUDIENCE_KO, LINE_KINDS
from .schema_spec import ENUMS

# 표 칸이 없는 코드 그룹(값이 다른 칸에 담기거나, DB ENUM이 아닌 운영 코드 code_meta_ops).
# 기록 줄 종류는 chat_message.subject_key 'line:{종류}'로 저장(명세 v4.28 3절)
VIRTUAL: dict[tuple[str, str], tuple[str, ...]] = {
    ("chat_message", "line_kind"): tuple(LINE_KINDS),
    **{(g.partition(".")[0], g.partition(".")[2]): tuple(r[0] for r in rows) for g, (_, _, rows) in OPS.items()},
}

# 표.칸 → (한글 이름, 쓰이는 곳)
GROUP_META: dict[str, tuple[str, str]] = {
    "person.relation": ("사람 · 관계", "인트로 OM · 함께하는 사람 X3"),
    "person.phone_kind": ("사람 · 폰 종류", "인트로 · 아이 폰 K"),
    "person.severity_scale": ("사람 · 세기 말 세트", "아픈 곳 기록 S"),
    "person.motion": ("사람 · 움직임", "인트로 몸 상태"),
    "person.sex": ("사람 · 성별", "인트로 OM"),
    "device.role": ("기기 · 역할", "가입 · 새 폰 옮기기"),
    "device.platform": ("기기 · 앱 종류", "폰이 안드로이드인지 아이폰인지"),
    "care_link.permission": ("챙김 · 대신 적기", "함께하는 사람 X3 · 보호자 역할"),
    "care_link.face": ("챙김 · 보호자 캐릭터", "X7c 보호자 얼굴"),
    "invite.role": ("초대 · 역할", "가족초대 OP11 · G1"),
    "invite.permission": ("초대 · 줄 권한", "가족초대 OP11"),
    "invite.status": ("초대 · 상태", "초대 목록 · 관리자 가구"),
    "invite.kind": ("초대 · 종류", "가족초대 · 앱 추천 X15"),
    "invite.via": ("초대 · 보낸 길", "가족 초대 F2 · OP11(Google 주소 초대 IDN-4)"),
    "invite.accepted_provider": ("초대 · 받은 쪽이 가입한 계정", "초대 마지막 확인 ACK"),
    "invite.alert_mode": ("초대 · 보호자 약 알림 처음 값", "가족 초대 F2 약 알림"),
    "consent.kind": ("동의 · 종류", "동의 화면 O08~O10"),
    "life_time.slot": ("생활 시간 · 칸", "생활 시간 OP · X5"),
    "busy_window.kind": ("바쁜 시간 · 종류", "생활 시간(학교 · 일)"),
    "med_bundle.kind": ("약 묶음 · 종류", "약 등록 MN"),
    "med_bundle.status": ("약 묶음 · 상태", "약 목록 M6"),
    "medication.source": ("약 · 등록 경로", "약 등록 MN(사진 · 검색 · 직접)"),
    "dose_schedule.slot": ("복용 일정 · 시간 칸", "약 등록 MN8 · 오늘 H1"),
    "med_pause_time.slot": ("시간 묶음 알림 쉬기 · 시간 칸", "알림 쉬기 M10"),
    "dose_schedule.meal": ("복용 일정 · 식사 기준", "약 등록 MN8"),
    "dose_schedule.repeat_kind": ("복용 일정 · 주기", "약 등록 MN8 특수 주기"),
    "dose_schedule.alert_mode": ("복용 일정 · 알림 방식", "약 알림 설정"),
    "med_change.kind": ("약 바뀐 내용 · 종류", "약 바뀐 내용 M11 · 진료 한 장"),
    "dose_occurrence.status": ("복용 기록 · 상태", "대화방 약 물음 · 오늘 H1 · 진료 한 장"),
    "dose_occurrence.entered_via": ("복용 기록 · 누가 적음", "대화방 · 보호자 대신 적기"),
    "dose_exception.status": ("복용 예외 · 상태", "약 쉬기 · 건너뛰기"),
    "prn_dose.entered_via": ("필요할 때 약 · 누가 적음", "필요할 때 약 기록"),
    "symptom_record.entered_via": ("아픈 곳 기록 · 누가 적음", "아픈 곳 기록 S"),
    "no_symptom_day.entered_via": ("괜찮은 날 · 누가 적음", "대화방 '오늘 괜찮아요'"),
    "health_log.kind": ("건강 기록 · 종류", "몸 · 물 · 잠 기록"),
    "health_log.entered_via": ("건강 기록 · 누가 적음", "몸 · 물 · 잠 기록"),
    "chat_room.kind": ("대화방 · 종류", "대화방 C · 다나 소식 C12"),
    "chat_message.sender_kind": ("대화 · 보낸 쪽", "대화방 C"),
    "chat_message.kind": ("대화 · 말 종류", "대화방 C"),
    "chat_message.state": ("대화 · 물음 상태", "대화방 약 물음"),
    "chat_message.answer_type": ("대화 · 답이 된 기록", "대화방 약 물음 답"),
    "chat_message.line_kind": ("대화 · 기록 줄 종류", "대화방 C1 · C2 기록 줄(subject_key 'line:종류')"),
    "scenario_def.target": ("시나리오 · 받는 사람", "관리자 대화 스튜디오 S1~S4"),
    "phrase.kind": ("문구 · 종류", "응원 · 보낼 말 · 답"),
    "phrase.grp": ("문구 · 묶음", "보낼 말 C(마음 · 지금 나는 · 엄마에게)"),
    "person_setting.child_voice": ("설정 · 여남이 목소리", "아이 폰 설정"),
    "person_setting.text_size": ("설정 · 글자 크기", "설정 X6"),
    "alert_pref.kind": ("알림 받기 · 종류", "알림 설정 S7 · 보호자 알림"),
    "alert_pref.style": ("알림 받기 · 방식", "보호자 알림 방식(푸시 · 알람)"),
    "metric_event.name": ("지표 사건 · 이름", "관리자 상태판 · 배너"),
    "app_policy.web_mode": ("앱 정책 · 화면 묶음 방식", "관리자 배포 F2-4 비상 스위치"),
}

# (표.칸, 값) → (한글 이름, 설명). 설명이 비면 화면에 한글 이름만.
VALUE_META: dict[tuple[str, str], tuple[str, str]] = {}


def _put(group: str, rows: Sequence[tuple[str, ...]]) -> None:
    for r in rows:
        VALUE_META[(group, r[0])] = (r[1], r[2] if len(r) > 2 else "")


_ENTERED: list[tuple[str, ...]] = [
    ("self", "본인", "환자가 직접 적음"),
    ("guardian", "보호자", "보호자가 대신 적음('○○이 대신 적음')"),
    ("child_phone", "아이 폰", "아이 폰에서 적음"),
    ("night_close", "밤 마감", "밤에 답이 없어 서버가 닫음"),
]
_SLOT = [
    ("before_breakfast", "아침 식전"),
    ("morning", "아침"),
    ("lunch", "점심"),
    ("dinner", "저녁"),
    ("bedtime", "자기 전"),
]
_PHONE_ROLE = [("guardian_phone", "보호자 폰"), ("patient_phone", "환자 폰")]
_PERMISSION = [("manage", "대신 적기 켬", "옛 용어 '관리 권한'"), ("view", "보기만", "대신 적기 끔")]

_put(
    "person.relation",
    [("self", "나"), ("child", "아이"), ("parent", "부모"), ("spouse", "배우자"), ("other", "그 밖")],
)
_put(
    "person.phone_kind",
    [("own", "자기 폰"), ("child", "아이 폰", "보호자가 준 아이용 폰"), ("none", "폰 없음", "가상 환자 포함")],
)
_put(
    "person.severity_scale",
    [("adult5", "어른 5단계"), ("child3", "아이 3단계"), ("elder3", "어르신 3단계")],
)
_put("person.motion", [("normal", "보통"), ("less", "덜 움직임")])
_put("person.sex", [("female", "여"), ("male", "남"), ("none", "안 고름")])
_put("device.role", _PHONE_ROLE)
_put("device.platform", [("android", "안드로이드"), ("ios", "아이폰")])
_put("care_link.permission", _PERMISSION)
_put(
    "care_link.face",
    [
        ("bear", "곰"),
        ("rabbit", "토끼"),
        ("chick", "병아리"),
        ("frog", "개구리"),
        ("cat", "고양이"),
        ("puppy", "강아지"),
    ],
)
_put("invite.role", _PHONE_ROLE)
_put("invite.permission", _PERMISSION)
_put(
    "invite.status",
    [
        ("open", "열림"),
        ("used", "사용됨"),
        ("expired", "만료"),
        ("cancelled", "취소"),
        ("accepted", "수락함", "가족 초대 · 보낸 쪽 마지막 확인 기다림(ACK)"),
        ("declined", "거절함", "초대를 받은 쪽이 거절"),
    ],
)
_put(
    "invite.kind",
    [
        ("family", "가족초대", "환자-보호자 연결"),
        ("general", "일반초대", "앱 추천, 줄을 만들지 않음(값 예약)"),
    ],
)
_put(
    "consent.kind",
    [
        ("share", "가족과 나누기"),
        ("sensitive", "민감 정보"),
        ("overseas", "국외 이전"),
        ("legal_rep", "법정대리인", "14세 미만"),
        ("share_guardian", "보호자와 나누기", "초대마다"),
        ("account", "회원 가입", "Google · 카카오 · Apple 계정 연결 동의 ⓪(OP5a)"),
    ],
)
_put(
    "invite.via",
    [
        ("link", "링크 · 코드 · QR"),
        ("account", "Google 주소로 초대", "주 연결 방법(설계 4.4)"),
        ("request", "초대 부탁", "기록 없는 쪽이 요청"),
    ],
)
_put(
    "invite.accepted_provider",
    [
        ("google", "Google 계정"),
        ("kakao", "카카오", "받는 것은 회원 번호뿐(주소 없음)"),
        ("apple", "Apple 계정", "아이폰만. 받는 것은 고유 번호뿐(주소 없음)"),
    ],
)
_put(
    "invite.alert_mode",
    [
        ("missed", "약을 안 먹었을 때만", "기본값 · 약 시각이 지나도 기록이 없을 때"),
        ("every", "매번"),
        ("off", "받지 않음"),
    ],
)
_put("life_time.slot", _SLOT)
_put("busy_window.kind", [("work", "일"), ("school", "학교")])
_put("med_bundle.kind", [("bundle", "봉투 묶음"), ("single", "낱알 약")])
_put("med_bundle.status", [("active", "먹는 중"), ("ended", "끝남")])
_put(
    "medication.source",
    [("photo", "사진 읽기"), ("registry", "약 검색"), ("manual", "직접 적기")],
)
_put("dose_schedule.slot", _SLOT)
_put("med_pause_time.slot", _SLOT)
_put(
    "dose_schedule.meal",
    [("before", "식전"), ("after", "식후"), ("between", "식간"), ("any", "상관없음")],
)
_put(
    "dose_schedule.repeat_kind",
    [
        ("daily", "매일"),
        ("every_n_days", "n일마다"),
        ("weekdays", "요일마다"),
        ("every_n_hours", "n시간마다"),
        ("every_n_weeks", "n주마다"),
        ("cycle_days", "먹고 쉬기 주기"),
        ("month_days", "매달 며칠"),
    ],
)
_put("dose_schedule.alert_mode", [("sound", "소리"), ("quiet", "조용히")])
_put(
    "med_change.kind",
    [
        ("start", "시작"),
        ("end", "끝"),
        ("dose", "양 바뀜"),
        ("new_bundle", "새 봉투"),
        ("time", "시간 바뀜"),
        ("note", "바뀐 내용 더함", "폰이 M11에서 적는 메모"),
    ],
)
_put(
    "dose_occurrence.status",
    [
        ("taken", "먹었어요"),
        ("not_taken", "안 먹었어요"),
        ("postponed", "조금 뒤에"),
        ("no_record", "기록 없음"),
    ],
)
_put("dose_occurrence.entered_via", _ENTERED)
_put("dose_exception.status", [("not_taken", "안 먹음")])
_put("prn_dose.entered_via", _ENTERED[:3])
_put("symptom_record.entered_via", _ENTERED)
_put("no_symptom_day.entered_via", [_ENTERED[0], _ENTERED[1], _ENTERED[3]])
_put("health_log.kind", [("body", "몸"), ("water", "물"), ("sleep", "잠")])
_put("health_log.entered_via", _ENTERED[:3])
_put(
    "chat_room.kind",
    [("yeonami", "여남이 방"), ("family", "환자 · 보호자 방"), ("news", "다나 소식 방", "C12, 아이 폰 없음")],
)
_put(
    "chat_message.sender_kind",
    [("yeonami", "여남이"), ("person", "환자"), ("guardian", "보호자"), ("system", "시스템")],
)
_put(
    "chat_message.kind",
    [
        ("question", "물음"),
        ("card", "카드"),
        ("news", "소식"),
        ("cheer", "응원"),
        ("memo", "메모"),
        ("send_phrase", "보낸 말"),
        ("recorded_line", "기록 한 줄"),
    ],
)
_put(
    "chat_message.state",
    [("open", "답 기다림"), ("answered", "답함"), ("closed_silent", "조용히 닫힘"), ("expired", "기한 지남")],
)
_put(
    "chat_message.answer_type",
    [
        ("dose_occurrence", "복용 기록"),
        ("symptom_record", "아픈 곳 기록"),
        ("prn_dose", "필요할 때 약"),
        ("no_symptom_day", "괜찮은 날"),
    ],
)
_put(
    "chat_message.line_kind",
    [
        (k, name, f"{'켬' if on else '끔'} · {AUDIENCE_KO[aud]} · 문구 '{tpl}'")
        for k, (name, on, aud, tpl) in LINE_KINDS.items()
    ],
)
_put("scenario_def.target", [("person", "환자"), ("guardian", "보호자")])
_put("phrase.kind", [("cheer", "응원"), ("send", "보낼 말"), ("reply", "답")])
_put("phrase.grp", [("heart", "마음"), ("now", "지금 나는"), ("ask", "엄마에게")])
_put("person_setting.child_voice", [("sound", "소리"), ("vibrate", "진동"), ("off", "끔")])
_put(
    "person_setting.text_size",
    [
        ("small", "작게"),
        ("normal", "보통"),
        ("large", "크게"),
        ("xlarge", "아주 크게", "130%"),
        ("xxlarge", "가장 크게", "150%"),
    ],
)
_put(
    "alert_pref.kind",
    [
        ("on_time", "매번", "제시간 알림(MN8)"),
        ("no_record", "약을 안 먹었을 때만", "30분 안에 기록이 없을 때"),
        ("risk_card", "위험 카드"),
        ("daily_summary", "하루 요약"),
        ("visit", "진료 알림"),
        ("end_soon", "약 곧 떨어짐"),
    ],
)
_put("alert_pref.style", [("push", "푸시(소리 알림)"), ("alarm", "알람(전체 화면 · 울림)")])
_put(
    "metric_event.name",
    [
        ("person_added", "사람 더함"),
        ("scenario_answered", "시나리오 답함"),
        ("first_list_opened", "첫 목록 엶"),
        ("banner_view", "배너 봄"),
        ("banner_tap", "배너 누름"),
        ("banner_close", "배너 닫음"),
    ],
)
_put(
    "app_policy.web_mode",
    [("AUTO", "자동", "OTA 받고 안 되면 내장"), ("OTA", "OTA만"), ("BUILTIN", "내장만", "비상 스위치")],
)

for _group, (_name, _used, _rows) in OPS.items():
    GROUP_META[_group] = (_name, _used)
    _put(_group, _rows)

CODE_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]{0,39}$")


def groups() -> list[str]:
    return [f"{t}.{c}" for (t, c) in {**ENUMS, **VIRTUAL}]


def system_values(group: str) -> tuple[str, ...]:
    t, _, c = group.partition(".")
    return tuple(ENUMS.get((t, c), VIRTUAL.get((t, c), ())))


def is_system(group: str, code: str) -> bool:
    return code in system_values(group)


def default_group(group: str) -> tuple[str, str]:
    return GROUP_META.get(group, (group, ""))


def default_value(group: str, code: str) -> tuple[str, str]:
    return VALUE_META.get((group, code), ("", ""))
