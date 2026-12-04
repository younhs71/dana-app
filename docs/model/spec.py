"""다나 테이블 정의 원본 (데이터모델정의서 v0.5 · 보안설계서 v0.5 기준).

이 파일 하나에서 테이블정의서(엑셀), 이후 Alembic 마이그레이션과 폰 SQLite 스키마를 만든다.
열 튜플: (이름, 뜻, PG 형식, 필수, 기본값, 제약/키, 보호, 근거)
보호 코드:
  E  = 앱 단 필드 암호화(AES-256-GCM, 봉투 키). DB에는 bytea(암호문)로 저장
  B  = E 열의 같은값 찾기용 블라인드 인덱스(HMAC-SHA256)
  H  = 원문을 저장하지 않는 해시(SHA-256 또는 HMAC)
  T  = 저장소 암호화만(서버 Azure 저장 암호화 · 폰 SQLCipher 파일 암호화)
  -  = 개인정보 아님
"""

COMMON = [
    ("id", "행 UUID(폰에서 생성)", "uuid", True, "", "PK", "-", "표준 7장"),
    ("person_id", "이 행이 누구 일인가", "uuid", True, "", "FK person.id, 인덱스", "T", "표준 7장(D5)"),
    ("version", "고칠 때마다 +1, 다르면 409", "integer", True, "1", "", "-", "아키텍처 6장"),
    ("seq", "서버 전역 증가 번호(내려받기 기준)", "bigint", True, "nextval('sync_seq')", "UNIQUE, 인덱스", "-", "아키텍처 6장"),
    ("created_at", "만든 시각(UTC)", "timestamptz", True, "now()", "", "-", "표준 7장"),
    ("updated_at", "고친 시각(UTC)", "timestamptz", True, "now()", "", "-", "표준 7장"),
    ("updated_by", "마지막으로 고친 사람", "uuid", True, "", "FK person.id", "T", "메모 5장"),
    ("updated_device", "마지막으로 고친 폰", "uuid", True, "", "FK device.id", "T", "메모 5장"),
    ("deleted_at", "소프트 삭제", "timestamptz", False, "null", "", "-", "표준 7장"),
]
# 전역 표(사람 열 없음)는 아래 공통만 쓴다
COMMON_GLOBAL = [c for c in COMMON if c[0] in ("id", "version", "created_at", "updated_at")]

# (표 이름, 한글 이름, 묶음, 설명, 공통 종류[full/global/none], 폰에 둠[Y/N/R=읽기전용 사본], 열들)
TABLES = [
    ("person", "사람", "A 사람·챙김", "환자·보호자 모두. 폰 없이도 있다. person_id = id", "full", "Y", [
        ("display_name", "부르는 이름(실명 칸 없음)", "bytea", True, "", "", "E", "OP1, OGN"),
        ("birth_year", "태어난 해(척도·화면 단계용)", "smallint", False, "null", "CHECK 1900~2100", "T", "OP2"),
        ("relation", "관계 self/child/parent/spouse/other", "text", True, "", "CHECK 5값", "T", "OP3"),
        ("phone_kind", "폰 종류 own/child/none", "text", True, "'none'", "CHECK", "-", "OP4"),
        ("severity_scale", "세기 말 세트 adult5/child3/elder3", "text", True, "", "CHECK", "-", "B5-2"),
        ("large_text", "크게 보기", "boolean", True, "false", "", "-", "X6"),
        ("theme", "화면 테마", "text", True, "'apricot'", "", "-", "B5 2.5"),
        ("motion", "움직임 normal/less", "text", True, "'normal'", "CHECK", "-", "B5 2.5"),
        ("time_zone", "IANA 시간대", "text", True, "'Asia/Seoul'", "", "-", "메모 4장"),
        ("created_by", "만든 사람", "uuid", True, "", "FK person.id", "T", "GM4"),
    ]),
    ("device", "폰", "A 사람·챙김", "설치된 앱 하나. 사람과 다르다(D1)", "global", "N", [
        ("token_hash", "기기 토큰 SHA-256(원문 저장 안 함)", "bytea", True, "", "UNIQUE", "H", "아키텍처 6장"),
        ("person_id", "이 폰을 쓰는 사람(초대 전 null)", "uuid", False, "null", "FK person.id", "T", "OF1"),
        ("role", "guardian_phone/patient_phone", "text", False, "null", "CHECK", "-", "FR-SHR-008"),
        ("app_version", "X-Dana-App 마지막 값", "text", False, "null", "", "-", "PR #1"),
        ("push_token", "FCM 푸시 토큰", "bytea", False, "null", "", "E", "GM8"),
        ("last_seen_at", "마지막 접속(10분 단위)", "timestamptz", True, "now()", "", "-", "PR #1"),
    ]),
    ("care_link", "챙김 관계", "A 사람·챙김", "보호자 → 사람, 본인 포함, N:M", "full", "Y", [
        ("guardian_id", "보호자 person.id", "uuid", True, "", "FK person.id; UNIQUE(guardian_id, person_id) 살아있는 행", "T", "Q-38"),
        ("permission", "manage/view", "text", True, "'manage'", "CHECK", "-", "GM4"),
        ("sort_order", "보호자 홈 카드 순서", "smallint", True, "0", "", "-", "GM1"),
    ]),
    ("invite", "초대", "A 사람·챙김", "역할을 담은 링크·코드. 서버에만", "full", "N", [
        ("role", "guardian_phone/patient_phone", "text", True, "", "CHECK", "-", "FR-SHR-008"),
        ("permission", "보호자 폰일 때 줄 권한", "text", False, "'view'", "CHECK", "-", "GM4"),
        ("link_hash", "링크 토큰 HMAC", "bytea", True, "", "UNIQUE", "H", "OGL"),
        ("link_expires_at", "링크 만료(7일)", "timestamptz", True, "now()+7d", "", "-", "OGL"),
        ("code_hash", "6자리 코드 HMAC", "bytea", False, "null", "인덱스", "H", "OG2"),
        ("code_expires_at", "코드 만료(10분)", "timestamptz", False, "null", "", "-", "OG2"),
        ("status", "open/used/expired/cancelled", "text", True, "'open'", "CHECK", "-", "SC13"),
        ("used_device", "받은 폰", "uuid", False, "null", "FK device.id", "T", "K1"),
        ("used_at", "받은 시각", "timestamptz", False, "null", "", "-", "K1"),
        ("opened_at", "처음 연 때", "timestamptz", False, "null", "", "-", "메모 6장"),
    ]),
    ("consent", "동의", "A 사람·챙김", "덧붙이기만(고치지 않음)", "full", "Y", [
        ("given_by", "동의한 사람(법정대리인 포함)", "uuid", True, "", "FK person.id", "T", "OP5a"),
        ("kind", "share/sensitive/overseas/legal_rep", "text", True, "", "CHECK", "-", "OP5"),
        ("granted", "true 동의 · false 철회", "boolean", True, "", "", "-", "OP5"),
        ("method", "확인 수단", "text", True, "", "", "-", "OP5"),
        ("text_version", "보여 준 문구 판", "text", True, "", "", "-", "메모 2장"),
        ("at", "시각", "timestamptz", True, "", "", "-", "OP4"),
    ]),
    ("life_time", "생활 시간", "A 사람·챙김", "사람마다 4칸", "full", "Y", [
        ("slot", "morning/lunch/dinner/bedtime", "text", True, "", "CHECK; UNIQUE(person_id, slot)", "-", "MR1"),
        ("at_time", "시각(그 사람 시간대)", "time", True, "08:00/12:30/19:00/22:00", "", "T", "FR-MED-014"),
    ]),
    ("busy_window", "일·학교 시간", "A 사람·챙김", "이 시간의 회차는 조용한 알림", "full", "Y", [
        ("kind", "work/school", "text", True, "", "CHECK", "T", "MR1"),
        ("weekdays", "요일 비트(월=1…일=64)", "smallint", True, "31", "CHECK 1~127", "T", "MR1"),
        ("start_time", "시작", "time", True, "", "", "T", "MR1"),
        ("end_time", "끝", "time", True, "", "CHECK end>start", "T", "MR1"),
    ]),
    ("med_bundle", "약 묶음", "B 약", "먹는 단위. 개별 약은 single", "full", "Y", [
        ("kind", "bundle/single", "text", True, "", "CHECK", "-", "MA3"),
        ("name", "이름(받은 날+진료과)", "bytea", True, "", "", "E", "MA4"),
        ("received_on", "받은 날", "date", False, "null", "CHECK ≤ 오늘", "T", "MA2"),
        ("hospital", "병원 이름", "bytea", False, "null", "", "E", "MA2"),
        ("pharmacy", "약국 이름", "bytea", False, "null", "", "E", "MA2"),
        ("pharmacy_phone", "약봉투 약국 번호", "bytea", False, "null", "", "E", "MP3"),
        ("photo_key", "Blob 위치 키(사람·묶음 UUID만)", "text", False, "null", "", "T", "아키텍처 6장"),
        ("from_photo", "사진에서 읽음", "boolean", True, "false", "", "-", "MA2a"),
        ("status", "active/ended", "text", True, "'active'", "CHECK", "-", "ME1"),
    ]),
    ("medication", "약", "B 약", "묶음 안의 약", "full", "Y", [
        ("bundle_id", "묶음", "uuid", True, "", "FK med_bundle.id", "-", "FR-MED-008"),
        ("name", "약 이름", "bytea", True, "", "", "E", "MA2"),
        ("name_idx", "약 이름 블라인드 인덱스(중복 확인)", "bytea", True, "", "인덱스(person_id, name_idx)", "B", "FR-MED-007"),
        ("source", "photo/registry/manual", "text", True, "", "CHECK", "-", "MD1–MD3"),
        ("registry_code", "허가 목록 코드", "bytea", False, "null", "", "E", "FR-MED-015"),
        ("registry_idx", "허가 코드 블라인드 인덱스", "bytea", False, "null", "인덱스", "B", "FR-MED-007"),
        ("amount", "한 번 양", "numeric(6,2)", True, "1", "CHECK > 0", "T", "MA2"),
        ("unit", "정/포/mL…", "text", True, "'정'", "", "T", "MA2"),
        ("shape", "색·모양·각인", "bytea", False, "null", "", "E", "MD2"),
        ("is_prn", "필요할 때 약", "boolean", True, "false", "", "T", "MP1"),
        ("prescribed_on", "처방일", "date", False, "null", "CHECK ≤ 오늘", "T", "MA6"),
        ("days_supply", "며칠분", "smallint", False, "null", "CHECK > 0", "T", "MA6"),
        ("ends_on", "끝나는 날(계산 저장)", "date", False, "null", "", "T", "FR-MED-016"),
        ("remaining", "남은 정(null=모름)", "integer", False, "null", "CHECK ≥ 0", "T", "MA6"),
        ("remind_before_end", "끝나기 전 알림", "boolean", True, "true", "", "-", "ME1"),
    ]),
    ("dose_schedule", "일정(때)", "B 약", "생활 시간 칸 또는 직접 시각", "full", "Y", [
        ("bundle_id", "묶음", "uuid", True, "", "FK med_bundle.id", "-", "MA4"),
        ("slot", "생활 시간 칸(따라감)", "text", False, "null", "CHECK slot XOR fixed_time", "T", "MA5"),
        ("fixed_time", "직접 시각(그대로)", "time", False, "null", "", "T", "MA5"),
        ("meal", "before/after/any", "text", True, "'any'", "CHECK", "T", "MA4"),
        ("alert_mode", "sound/quiet", "text", True, "'sound'", "CHECK", "-", "MA7"),
        ("starts_on", "적용 시작", "date", True, "오늘", "", "T", "FR-MED-009"),
        ("ends_on", "적용 끝", "date", False, "null", "", "T", "FR-MED-009"),
    ]),
    ("schedule_item", "때마다 약", "B 약", "일정에 들어간 약 칩", "full", "Y", [
        ("schedule_id", "일정", "uuid", True, "", "FK dose_schedule.id; UNIQUE(schedule_id, medication_id)", "-", "MA4"),
        ("medication_id", "약", "uuid", True, "", "FK medication.id", "-", "MA4"),
        ("amount", "이 때의 양", "numeric(6,2)", False, "null", "", "T", "MA4"),
    ]),
    ("prn_rule", "필요할 때 약 규칙", "B 약", "안내용, 막지 않음", "full", "Y", [
        ("medication_id", "약", "uuid", True, "", "FK medication.id UNIQUE", "-", "MP1"),
        ("how", "먹는 방식", "bytea", False, "null", "", "E", "MP2"),
        ("max_per_day", "하루 몇 번(안내)", "smallint", False, "null", "", "T", "MP3"),
        ("interval_hint_min", "간격(안내)", "smallint", False, "null", "", "T", "MP4"),
        ("received_count", "받은 양(정)", "integer", False, "null", "", "T", "MP2"),
    ]),
    ("med_change", "약 바뀐 날", "B 약", "서버가 자동으로 남김", "full", "Y", [
        ("on_date", "그날", "date", True, "", "", "T", "R2"),
        ("kind", "start/end/dose/new_bundle", "text", True, "", "CHECK", "T", "SC08"),
        ("bundle_id", "묶음", "uuid", False, "null", "FK", "-", "SC04"),
        ("medication_id", "약", "uuid", False, "null", "FK", "-", "SC04"),
    ]),
    ("dose_occurrence", "복용 회차·결과", "C 복용", "id = uuid5(일정, 날). 일이 생길 때 행 생성(D2)", "full", "Y", [
        ("schedule_id", "일정", "uuid", True, "", "FK; UNIQUE(schedule_id, local_date)", "-", "C1"),
        ("bundle_id", "묶음", "uuid", True, "", "FK", "-", "C1"),
        ("local_date", "그 사람의 날", "date", True, "", "인덱스(person_id, local_date)", "T", "C1"),
        ("planned_at", "예정 시각", "timestamptz", True, "", "", "T", "C1"),
        ("moved_at", "미룬 시각", "timestamptz", False, "null", "", "T", "C9"),
        ("status", "taken/not_taken/postponed/no_record", "text", True, "", "CHECK 4값", "T", "FR-LOG-002"),
        ("taken_at", "먹은 시각", "timestamptz", False, "null", "CHECK ≤ now()+1분; taken이면 NOT NULL", "T", "C10"),
        ("late_entry", "나중에 적음(2시간 초과)", "boolean", True, "false", "", "-", "C10"),
        ("entered_by", "누가", "uuid", True, "", "FK person.id", "T", "F3b"),
        ("entered_via", "self/guardian/child_phone/night_close", "text", True, "", "CHECK", "-", "메모 5장"),
        ("quiet_forced", "일·학교 시간이라 조용히", "boolean", True, "false", "", "-", "메모 3장"),
    ]),
    ("dose_exception", "묶음 안 약별 예외", "C 복용", "기록 고치기(R3)", "full", "Y", [
        ("occurrence_id", "회차", "uuid", True, "", "FK; UNIQUE(occurrence_id, medication_id)", "-", "R3"),
        ("medication_id", "약", "uuid", True, "", "FK", "-", "R3"),
        ("status", "not_taken", "text", True, "'not_taken'", "CHECK", "T", "FR-LOG-006"),
    ]),
    ("prn_dose", "필요할 때 약 먹은 기록", "C 복용", "회차 없음", "full", "Y", [
        ("medication_id", "약", "uuid", True, "", "FK", "-", "MP3"),
        ("taken_at", "먹은 시각", "timestamptz", True, "", "CHECK ≤ now()+1분", "T", "MP3"),
        ("entered_by", "누가", "uuid", True, "", "FK person.id", "T", ""),
        ("entered_via", "self/guardian/child_phone", "text", True, "", "CHECK", "-", ""),
        ("recheck_answer", "1시간 뒤 답", "text", False, "null", "", "T", "SC02"),
    ]),
    ("symptom_place", "아픈 곳 목록", "D 몸", "처음 중요 0개", "full", "Y", [
        ("name", "곳 이름", "bytea", True, "", "", "E", "S9"),
        ("visible", "보이기", "boolean", True, "true", "", "-", "S9"),
        ("sort_order", "순서", "smallint", True, "0", "", "-", "S9"),
        ("important", "중요 증상", "boolean", True, "false", "", "T", "구앱 P-5"),
        ("sick_card", "아플 때 카드 글", "bytea", False, "null", "", "E", "FR-SYE-008"),
        ("default_duration_min", "기본 지속(분)", "smallint", False, "null", "", "-", "S3"),
        ("guide", "안내 글", "bytea", False, "null", "", "E", "S9"),
    ]),
    ("symptom_record", "몸 기록", "D 몸", "세기 1~5 + 고른 말, 곳 이름은 기록 당시", "full", "Y", [
        ("place_id", "곳", "uuid", True, "", "FK ON DELETE RESTRICT", "-", "S1"),
        ("place_name", "기록 당시 곳 이름", "bytea", True, "", "", "E", "FR-SYT-003"),
        ("severity", "세기 1~5", "smallint", True, "", "CHECK 1~5", "T", "B5-2"),
        ("severity_word", "고른 말 코드", "text", True, "", "CHECK 척도별 값", "T", "B5-2"),
        ("started_at", "시작", "timestamptz", True, "", "CHECK ≤ now()+1분", "T", "S1"),
        ("timer_started_at", "시간 재기 시작", "timestamptz", False, "null", "", "T", "S3"),
        ("duration_min", "지속(분)", "integer", False, "null", "CHECK ≥ 0", "T", ""),
        ("duration_unknown", "지속 모름", "boolean", True, "false", "", "-", "B5-1"),
        ("local_date", "그 사람의 날", "date", True, "", "인덱스(person_id, local_date)", "T", ""),
        ("memo", "메모", "bytea", False, "null", "", "E", "K7"),
        ("entered_by", "누가", "uuid", True, "", "FK person.id", "T", ""),
        ("entered_via", "self/guardian/child_phone/night_close", "text", True, "", "CHECK", "-", ""),
    ]),
    ("no_symptom_day", "아픈 곳 없었던 날", "D 몸", "같은 날 기록이 있으면 무시", "full", "Y", [
        ("local_date", "날", "date", True, "", "UNIQUE(person_id, local_date)", "T", "S8"),
        ("entered_by", "누가", "uuid", True, "", "FK person.id", "T", ""),
        ("entered_via", "self/guardian/night_close", "text", True, "", "CHECK", "-", ""),
    ]),
    ("chat_room", "대화방", "E 대화", "사람마다 여남이 방·가족 방", "full", "Y", [
        ("kind", "yeonami/family", "text", True, "", "CHECK; UNIQUE(person_id, kind)", "-", "C*, F3"),
    ]),
    ("chat_message", "말풍선", "E 대화", "물음 하나 → 기록 하나(D3)", "full", "Y", [
        ("room_id", "방", "uuid", True, "", "FK chat_room.id; 인덱스(room_id, created_at)", "-", ""),
        ("sender_kind", "yeonami/person/guardian/system", "text", True, "", "CHECK", "-", "메모 6장"),
        ("sender_id", "보낸 사람", "uuid", False, "null", "FK person.id", "T", ""),
        ("kind", "question/card/news/cheer/memo/send_phrase/recorded_line", "text", True, "", "CHECK", "-", "C*"),
        ("scenario_code", "시나리오 번호", "text", False, "null", "FK scenario_def.code", "-", "SC1"),
        ("subject_key", "무엇에 대한 물음(dose:{id} 등, UUID·날짜만)", "text", False, "null", "인덱스(person_id, subject_key) WHERE state='open'", "T", "D3"),
        ("body", "문구 판 키 + 값", "bytea", True, "", "", "E", ""),
        ("state", "open/answered/closed_silent/expired", "text", False, "null", "CHECK", "-", "C4"),
        ("expires_at", "열림 끝", "timestamptz", False, "null", "", "-", "C4"),
        ("answer_type", "답이 된 표 이름", "text", False, "null", "CHECK", "-", "답=기록"),
        ("answer_id", "답이 된 행 id", "uuid", False, "null", "", "-", "답=기록"),
        ("quiet", "조용한 시간이라 소리 없음", "boolean", True, "false", "", "-", ""),
    ]),
    ("scenario_def", "시나리오 정의", "E 대화", "전역, 서버 관리(D4)", "global", "R", [
        ("code", "SC01…SC13", "text", True, "", "UNIQUE", "-", "SC1"),
        ("priority", "1~5", "smallint", True, "", "CHECK 1~5", "-", "메모 6장"),
        ("target", "person/guardian", "text", True, "", "CHECK", "-", ""),
        ("text_version", "문구 판", "text", True, "", "", "-", "D4"),
        ("text", "문구", "text", True, "", "", "-", "D4"),
        ("buttons", "버튼(jsonb)", "jsonb", True, "'[]'", "", "-", "D4"),
        ("enabled", "전체 켜짐(원격 끄기)", "boolean", True, "true", "", "-", "D4"),
        ("bypass_quiet", "조용한 시간 예외", "boolean", True, "false", "", "-", ""),
    ]),
    ("scenario_state", "시나리오 사람별 상태", "E 대화", "켜짐·같은 일 한 번만", "full", "Y", [
        ("scenario_code", "시나리오", "text", True, "", "FK; UNIQUE(person_id, scenario_code)", "-", ""),
        ("enabled", "이 사람에게 켬", "boolean", True, "true", "", "-", "SC1"),
        ("last_key", "마지막 일 키(UUID·날짜만)", "text", False, "null", "", "T", "메모 6장"),
        ("last_sent_at", "마지막 보낸 때", "timestamptz", False, "null", "", "-", "메모 6장"),
    ]),
    ("phrase", "응원·보낼 말", "E 대화", "보호자가 고친 문구", "full", "Y", [
        ("kind", "cheer/send", "text", True, "", "CHECK", "-", "F6, K4p"),
        ("text", "문구", "bytea", True, "", "", "E", "F6"),
        ("sort_order", "순서", "smallint", True, "0", "", "-", ""),
    ]),
    ("alert_pref", "알림 받기(사람별)", "F 알림", "그 사람 일을 어느 보호자가 받나", "full", "Y", [
        ("receiver_id", "받는 보호자", "uuid", True, "", "FK; UNIQUE(receiver_id, person_id, kind)", "T", "GM8"),
        ("kind", "no_record/risk_card/daily_summary/visit/end_soon", "text", True, "", "CHECK", "-", "S7"),
        ("enabled", "켬", "boolean", True, "true(daily_summary false)", "", "-", "B5 2.5"),
        ("delay_min", "기록 없음 간격 15/30/60", "smallint", False, "30", "CHECK", "-", "F5"),
        ("at_time", "하루 요약 시각", "time", False, "20:00", "", "-", ""),
    ]),
    ("device_setting", "폰 설정", "F 알림", "폰마다 하나(person_id 대신 device_id)", "global", "Y", [
        ("device_id", "폰", "uuid", True, "", "FK device.id UNIQUE", "T", "X5"),
        ("quiet_start", "조용한 시간 시작", "time", True, "22:00", "", "-", ""),
        ("quiet_end", "조용한 시간 끝", "time", True, "07:00", "", "-", ""),
        ("sound", "소리", "boolean", True, "true", "", "-", ""),
        ("fullscreen_alarm", "전체화면 알람", "boolean", True, "false", "", "-", "FR-NTF-003"),
        ("night_close_on", "밤 정리", "boolean", True, "true(아이 폰 false)", "", "-", "S8a"),
        ("night_close_at", "밤 정리 시각", "time", True, "22:00", "", "-", "S8a"),
    ]),
    ("person_setting", "사람 설정", "F 알림", "사람마다 하나", "full", "Y", [
        ("recheck_interval_min", "아이 다시 묻기 간격", "smallint", True, "30", "", "-", "B5-1"),
        ("snooze_options", "미루기 버튼(jsonb)", "jsonb", True, "[10,20,30,60,'meal','custom']", "", "-", "C9"),
        ("child_show_settings", "아이 폰 설정 보이기", "boolean", True, "false", "", "-", "K10"),
        ("child_lock_alarm", "아이 폰 잠금 화면 알람", "boolean", True, "false", "", "-", "K2L"),
    ]),
    ("visit", "진료", "G 진료", "진료 일정", "full", "Y", [
        ("starts_at", "진료 시각", "timestamptz", True, "", "", "T", "X2"),
        ("hospital", "병원", "bytea", False, "null", "", "E", "X2"),
        ("dept", "진료과", "bytea", False, "null", "", "E", "X2"),
        ("purpose", "목적", "bytea", False, "null", "", "E", "X2"),
        ("memo", "메모", "bytea", False, "null", "", "E", "FR-VIS-006"),
    ]),
    ("visit_sheet", "보여 줄 한 장", "G 진료", "기간·넣은 아픈 곳", "full", "Y", [
        ("visit_id", "진료", "uuid", False, "null", "FK visit.id", "-", "X8"),
        ("from_date", "기간 시작", "date", True, "", "", "T", "X9"),
        ("to_date", "기간 끝", "date", True, "", "CHECK ≥ from_date", "T", "X9"),
        ("place_ids", "넣은 아픈 곳", "uuid[]", True, "'{}'", "", "T", "X9"),
        ("helpful", "도움 됐나요", "boolean", False, "null", "", "-", "FR-PLT-003"),
    ]),
    ("person_key", "사람별 데이터 키", "시스템", "E 열 암호화용 DEK(감싼 것). 서버만, 앱 계정은 읽기만", "none", "N", [
        ("person_id", "사람", "uuid", True, "", "PK, FK person.id", "-", "보안설계서 4장"),
        ("wrapped_dek", "Key Vault KEK로 감싼 데이터 키", "bytea", True, "", "", "H", "보안설계서 4장"),
        ("hmac_key_wrapped", "블라인드 인덱스용 키(감싼 것)", "bytea", True, "", "", "H", "보안설계서 4장"),
        ("kek_version", "KEK 판(키 교체 추적)", "text", True, "", "", "-", "보안설계서 4장"),
        ("created_at", "만든 때", "timestamptz", True, "now()", "", "-", ""),
        ("rotated_at", "바꾼 때", "timestamptz", False, "null", "", "-", ""),
    ]),
    ("metric_event", "지표 이벤트", "H 지표", "사람·이름 없음", "none", "N", [
        ("id", "행 UUID", "uuid", True, "", "PK", "-", ""),
        ("name", "person_added/scenario_answered/first_list_opened", "text", True, "", "CHECK", "-", "B5-9"),
        ("at", "시각(시 단위 내림)", "timestamptz", True, "", "", "-", ""),
        ("device_hash", "기기 HMAC(매월 키 바꿈)", "bytea", True, "", "", "H", ""),
        ("props", "허용 키만(관계·시나리오 번호·답 종류)", "jsonb", True, "'{}'", "", "-", "7장"),
    ]),
    ("web_bundle", "화면 묶음", "시스템", "최소 배포 구조(PR #1, 있음)", "none", "N", [
        ("version", "판", "integer", True, "", "PK", "-", "PR #1"),
        ("sha256", "해시", "text", True, "", "", "-", ""),
        ("min_bridge", "최소 브리지", "integer", True, "", "", "-", ""),
        ("signature", "Ed25519 서명", "text", True, "", "", "-", ""),
        ("size", "크기", "integer", True, "", "", "-", ""),
        ("created_at", "등록", "timestamptz", True, "now()", "", "-", ""),
    ]),
    ("app_policy", "앱 정책", "시스템", "id=1 한 줄(있음)", "none", "N", [
        ("id", "1", "smallint", True, "1", "PK CHECK id=1", "-", "PR #1"),
        ("min_native", "최소 네이티브 판", "integer", True, "1", "", "-", ""),
        ("web_mode", "OTA/BUILTIN", "text", True, "'OTA'", "CHECK", "-", ""),
    ]),
]

# 폰(SQLite/SQLCipher)에만 있는 표: (이름, 한글, 설명, 열[(이름, 뜻, SQLite 형식, 필수, 기본값, 제약)])
CLIENT_ONLY = [
    ("outbox", "보낼 줄", "서버가 받았다고 답하면 바로 지움", [
        ("id", "줄 id", "TEXT", True, "", "PK"),
        ("table_name", "표 이름", "TEXT", True, "", ""),
        ("row_id", "행 id", "TEXT", True, "", "인덱스"),
        ("op", "insert/update/delete", "TEXT", True, "", "CHECK"),
        ("base_version", "보낼 때 기준 version", "INTEGER", False, "", ""),
        ("payload", "보낼 값(JSON)", "TEXT", True, "", ""),
        ("tries", "시도 수", "INTEGER", True, "0", ""),
        ("next_try_at", "다음 시도(epoch ms)", "INTEGER", True, "0", "인덱스"),
        ("created_at", "만든 때(epoch ms)", "INTEGER", True, "", ""),
    ]),
    ("sync_cursor", "받기 위치", "마지막으로 받은 seq", [
        ("scope", "범위(all)", "TEXT", True, "'all'", "PK"),
        ("last_seq", "마지막 seq", "INTEGER", True, "0", ""),
        ("synced_at", "받은 때(epoch ms)", "INTEGER", False, "", ""),
    ]),
    ("alarm_slot", "알람 예약", "앞으로 2일치만, 지나면 지움", [
        ("occurrence_id", "회차 id(uuid5 계산값)", "TEXT", True, "", "PK"),
        ("person_id", "사람", "TEXT", True, "", ""),
        ("fire_at", "울릴 시각(epoch ms)", "INTEGER", True, "", "인덱스"),
        ("kind", "dose/night_close/recheck/visit", "TEXT", True, "", "CHECK"),
        ("quiet", "조용한 알림", "INTEGER", True, "0", "0/1"),
        ("os_request_code", "AlarmManager 요청 코드", "INTEGER", True, "", "UNIQUE"),
    ]),
    ("local_meta", "폰 상태", "키-값(동의 전 보관 표시, 스키마 판 등). 비밀값 금지", [
        ("key", "키", "TEXT", True, "", "PK"),
        ("value", "값", "TEXT", True, "", ""),
    ]),
]

# PG → SQLite 형식
SQLITE_TYPE = {
    "uuid": "TEXT", "text": "TEXT", "bytea": "TEXT", "jsonb": "TEXT", "uuid[]": "TEXT",
    "integer": "INTEGER", "smallint": "INTEGER", "bigint": "INTEGER", "boolean": "INTEGER",
    "timestamptz": "INTEGER", "date": "TEXT", "time": "TEXT", "numeric(6,2)": "REAL",
}
SQLITE_NOTE = {
    "bytea": "평문 저장(DB 파일 전체가 SQLCipher 암호화). 서버와 주고받을 때만 평문 JSON(TLS)",
    "timestamptz": "epoch ms(UTC)", "boolean": "0/1", "date": "YYYY-MM-DD", "time": "HH:MM",
    "uuid[]": "JSON 배열", "jsonb": "JSON 글",
}
