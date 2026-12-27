"""표마다 '지울 때 처리'(FR-PLT-023, 데이터 사전 '지울 때 처리' 칸과 같다).

앱/프로필 초기화 · 오래 안 쓴 기록 지우기가 무엇을 언제 지우는지의 코드 쪽 한 곳. 새 표를 만들면 여기와 데이터 사전에
함께 적는다 — 빠지거나 서로 다르면 tests/test_reset.py가 실패한다.

값은 erase_days(기본 30일) 뒤에 하는 일이다(누른 순간에 하는 일은 erase.erase).
- delete: 그 사람의 줄을 지운다
- blank : 줄은 남기고 사람을 알 수 있는 값을 비운다(다른 사람 기록의 '누가 적음'이 가리키는 줄 · 닫힌 가입 줄)
- keep  : 남긴다. 이름 없이 번호로만 적힌 운영 기록
- none  : 사람 정보가 아니다
"""

DELETE, BLANK, KEEP, NONE = "delete", "blank", "keep", "none"

RULES: dict[str, str] = {
    # A 사람 · 챙김
    "person": BLANK,
    "device": BLANK,
    "care_link": DELETE,
    "invite": DELETE,
    "consent": DELETE,
    "life_time": DELETE,
    "busy_window": DELETE,
    "person_photo": DELETE,
    "person_erase": KEEP,
    "person_idle": DELETE,
    "transfer": KEEP,
    "household_alias": KEEP,
    # B 약 · C 복용
    "med_bundle": DELETE,
    "medication": DELETE,
    "dose_schedule": DELETE,
    "schedule_item": DELETE,
    "prn_rule": DELETE,
    "med_change": DELETE,
    "dose_occurrence": DELETE,
    "dose_exception": DELETE,
    "prn_dose": DELETE,
    "med_pause": DELETE,
    "med_pause_time": DELETE,
    # D 몸 · G 진료
    "symptom_place": DELETE,
    "symptom_record": DELETE,
    "no_symptom_day": DELETE,
    "health_log": DELETE,
    "visit": DELETE,
    "visit_sheet": DELETE,
    "visit_sheet_record": DELETE,
    "visit_sheet_question": DELETE,
    # E 대화 · F 알림 · 설정
    "room_read": DELETE,
    "chat_room": DELETE,
    "chat_message": DELETE,
    "scenario_state": DELETE,
    "phrase": DELETE,
    "alert_pref": DELETE,
    "device_setting": DELETE,
    "person_setting": DELETE,
    # 도움 · 문의
    "support_ticket": DELETE,
    "support_message": DELETE,
    "support_attachment": DELETE,
    "support_device_info": DELETE,
    # 회원
    "account": KEEP,
    "account_identity": BLANK,
    "account_person": KEEP,
    # 시스템 · 운영 기록
    "person_key": DELETE,
    "metric_event": KEEP,
    "notice_read": KEEP,
    "push_log": KEEP,
    "event_trace": KEEP,
    # 같은 병 모임: 초기화한 순간 가리고(erase._close) 30일 뒤 지움(community/erasing.py)
    "cm_profile": DELETE,
    "cm_member": DELETE,
    "cm_request": DELETE,
    "cm_consent": DELETE,
    # 사람 정보가 아님
    "cm_cond_group": NONE,
    "cm_condition": NONE,
    "cm_condition_group": NONE,
    "cm_condition_alias": NONE,
    "cm_board": NONE,
    "cm_board_condition": NONE,
    "cm_group": NONE,
    "cm_room": NONE,
    "cm_word": NONE,
    "place_word": NONE,
    "place_word_condition": NONE,
    "ref_disease": NONE,
    "ref_rare_disease": NONE,
    "cm_condition_code": NONE,
    "cm_name_ask": NONE,
    "scenario_def": NONE,
    "web_bundle": NONE,
    "app_policy": NONE,
    "app_release": NONE,
    "drug_item": NONE,
    "drug_pill": NONE,
    "drug_easy": NONE,
    "drug_usage": NONE,
    "drug_sync": NONE,
    "faq_item": NONE,
    "faq_feedback": NONE,
    "notice": NONE,
    "banner": NONE,
    "policy_doc": NONE,
    "ocr_fix_set": NONE,
    "ocr_fix_item": NONE,
    "ocr_eval_run": NONE,
    "code_meta": NONE,
    "setting_meta": NONE,
    "support_fix": NONE,
    "auto_question": NONE,
    "admin_push_sub": NONE,
    "admin_access_log": NONE,
    "admin_user": NONE,
    "admin_audit": NONE,
    "admin_setting": NONE,
    "job_run": NONE,
    "test_household": NONE,
    "error_tally": NONE,
    "sync_counter": NONE,
}
