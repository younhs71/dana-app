-- schema-hash: ea4f9a765134
-- 다나 폰 DB 스키마. apps/server/scripts/gen_phone_schema.py가 만든다. 손으로 고치지 않는다.
-- 원본: apps/server/dana/schema_spec.py (테이블정의서 '폰_컬럼정의' 시트와 같다)

CREATE TABLE IF NOT EXISTS person (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  display_name TEXT NOT NULL,
  birth_year INTEGER,
  relation TEXT NOT NULL,
  phone_kind TEXT NOT NULL,
  severity_scale TEXT NOT NULL,
  large_text INTEGER NOT NULL,
  theme TEXT NOT NULL,
  motion TEXT NOT NULL,
  time_zone TEXT NOT NULL,
  created_by TEXT NOT NULL,
  conditions TEXT,
  sex TEXT,
  phone TEXT,
  guardian_phone TEXT,
  hospital_phone TEXT
);

CREATE TABLE IF NOT EXISTS care_link (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  guardian_id TEXT NOT NULL,
  permission TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  guardian_name TEXT,
  face TEXT
);
CREATE INDEX IF NOT EXISTS ix_care_link_person ON care_link (person_id);

CREATE TABLE IF NOT EXISTS consent (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  given_by TEXT NOT NULL,
  kind TEXT NOT NULL,
  granted INTEGER NOT NULL,
  method TEXT NOT NULL,
  text_version TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_consent_person ON consent (person_id);

CREATE TABLE IF NOT EXISTS life_time (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  slot TEXT NOT NULL,
  at_time TEXT NOT NULL,
  weekend_time TEXT
);
CREATE INDEX IF NOT EXISTS ix_life_time_person ON life_time (person_id);

CREATE TABLE IF NOT EXISTS busy_window (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  kind TEXT NOT NULL,
  weekdays INTEGER NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_busy_window_person ON busy_window (person_id);

CREATE TABLE IF NOT EXISTS med_bundle (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  received_date TEXT,
  hospital TEXT,
  pharmacy TEXT,
  pharmacy_phone TEXT,
  photo_key TEXT,
  from_photo INTEGER NOT NULL,
  status TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_med_bundle_person ON med_bundle (person_id);

CREATE TABLE IF NOT EXISTS medication (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  bundle_id TEXT NOT NULL,
  name TEXT NOT NULL,
  source TEXT NOT NULL,
  registry_code TEXT,
  amount REAL NOT NULL,
  unit TEXT NOT NULL,
  shape TEXT,
  is_prn INTEGER NOT NULL,
  prescribed_date TEXT,
  days_supply INTEGER,
  ends_date TEXT,
  remaining INTEGER,
  remind_before_end INTEGER NOT NULL,
  memo TEXT
);
CREATE INDEX IF NOT EXISTS ix_medication_person ON medication (person_id);

CREATE TABLE IF NOT EXISTS dose_schedule (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  bundle_id TEXT NOT NULL,
  slot TEXT,
  fixed_time TEXT,
  meal TEXT NOT NULL,
  alert_mode TEXT NOT NULL,
  starts_date TEXT NOT NULL,
  ends_date TEXT,
  repeat_kind TEXT NOT NULL,
  repeat_n INTEGER,
  repeat_weekdays INTEGER,
  repeat_day_from INTEGER,
  repeat_day_to INTEGER
);
CREATE INDEX IF NOT EXISTS ix_dose_schedule_person ON dose_schedule (person_id);

CREATE TABLE IF NOT EXISTS schedule_item (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  schedule_id TEXT NOT NULL,
  medication_id TEXT NOT NULL,
  amount REAL,
  starts_date TEXT,
  ends_date TEXT
);
CREATE INDEX IF NOT EXISTS ix_schedule_item_person ON schedule_item (person_id);

CREATE TABLE IF NOT EXISTS prn_rule (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  medication_id TEXT NOT NULL,
  when_text TEXT,
  how TEXT,
  max_per_day INTEGER,
  interval_hint_min INTEGER,
  received_count INTEGER
);
CREATE INDEX IF NOT EXISTS ix_prn_rule_person ON prn_rule (person_id);

CREATE TABLE IF NOT EXISTS med_change (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  on_date TEXT NOT NULL,
  kind TEXT NOT NULL,
  bundle_id TEXT,
  medication_id TEXT,
  note TEXT,
  amount REAL,
  per_day INTEGER
);
CREATE INDEX IF NOT EXISTS ix_med_change_person ON med_change (person_id);

CREATE TABLE IF NOT EXISTS dose_occurrence (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  schedule_id TEXT NOT NULL,
  bundle_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  planned_at INTEGER NOT NULL,
  moved_at INTEGER,
  status TEXT NOT NULL,
  taken_at INTEGER,
  late_entry INTEGER NOT NULL,
  entered_by TEXT NOT NULL,
  entered_via TEXT NOT NULL,
  quiet_forced INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_dose_occurrence_person ON dose_occurrence (person_id);
CREATE INDEX IF NOT EXISTS ix_dose_occurrence_person_date ON dose_occurrence (person_id, local_date);

CREATE TABLE IF NOT EXISTS dose_exception (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  occurrence_id TEXT NOT NULL,
  medication_id TEXT NOT NULL,
  status TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_dose_exception_person ON dose_exception (person_id);

CREATE TABLE IF NOT EXISTS prn_dose (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  medication_id TEXT NOT NULL,
  taken_at INTEGER NOT NULL,
  entered_by TEXT NOT NULL,
  entered_via TEXT NOT NULL,
  recheck_answer TEXT
);
CREATE INDEX IF NOT EXISTS ix_prn_dose_person ON prn_dose (person_id);

CREATE TABLE IF NOT EXISTS symptom_place (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  name TEXT NOT NULL,
  visible INTEGER NOT NULL,
  sort_order INTEGER NOT NULL,
  important INTEGER NOT NULL,
  sick_card TEXT,
  default_duration_min INTEGER,
  guide TEXT
);
CREATE INDEX IF NOT EXISTS ix_symptom_place_person ON symptom_place (person_id);

CREATE TABLE IF NOT EXISTS symptom_record (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  place_id TEXT NOT NULL,
  place_name TEXT NOT NULL,
  severity INTEGER,
  severity_word TEXT,
  started_at INTEGER NOT NULL,
  timer_started_at INTEGER,
  duration_min INTEGER,
  duration_unknown INTEGER NOT NULL,
  local_date TEXT NOT NULL,
  memo TEXT,
  entered_by TEXT NOT NULL,
  entered_via TEXT NOT NULL,
  recorded_at INTEGER
);
CREATE INDEX IF NOT EXISTS ix_symptom_record_person ON symptom_record (person_id);
CREATE INDEX IF NOT EXISTS ix_symptom_record_person_date ON symptom_record (person_id, local_date);

CREATE TABLE IF NOT EXISTS no_symptom_day (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  local_date TEXT NOT NULL,
  entered_by TEXT NOT NULL,
  entered_via TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_no_symptom_day_person ON no_symptom_day (person_id);
CREATE INDEX IF NOT EXISTS ix_no_symptom_day_person_date ON no_symptom_day (person_id, local_date);

CREATE TABLE IF NOT EXISTS health_log (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  kind TEXT NOT NULL,
  local_date TEXT NOT NULL,
  at INTEGER NOT NULL,
  value TEXT NOT NULL,
  entered_by TEXT NOT NULL,
  entered_via TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_health_log_person ON health_log (person_id);
CREATE INDEX IF NOT EXISTS ix_health_log_person_date ON health_log (person_id, local_date);

CREATE TABLE IF NOT EXISTS med_pause (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  bundle_id TEXT,
  starts_date TEXT NOT NULL,
  ends_date TEXT NOT NULL,
  reason TEXT
);
CREATE INDEX IF NOT EXISTS ix_med_pause_person ON med_pause (person_id);

CREATE TABLE IF NOT EXISTS med_pause_time (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  slot TEXT,
  fixed_time TEXT,
  starts_date TEXT NOT NULL,
  ends_date TEXT NOT NULL,
  reason TEXT
);
CREATE INDEX IF NOT EXISTS ix_med_pause_time_person ON med_pause_time (person_id);

CREATE TABLE IF NOT EXISTS room_read (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  room_id TEXT NOT NULL,
  reader_id TEXT NOT NULL,
  read_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_room_read_person ON room_read (person_id);
CREATE INDEX IF NOT EXISTS ix_room_read_room_time ON room_read (room_id, created_at);

CREATE TABLE IF NOT EXISTS chat_room (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  kind TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_chat_room_person ON chat_room (person_id);

CREATE TABLE IF NOT EXISTS chat_message (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  room_id TEXT NOT NULL,
  sender_kind TEXT NOT NULL,
  sender_id TEXT,
  kind TEXT NOT NULL,
  scenario_code TEXT,
  subject_key TEXT,
  body TEXT NOT NULL,
  state TEXT,
  expires_at INTEGER,
  answer_type TEXT,
  answer_id TEXT,
  quiet INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_chat_message_person ON chat_message (person_id);
CREATE INDEX IF NOT EXISTS ix_chat_message_room_time ON chat_message (room_id, created_at);

CREATE TABLE IF NOT EXISTS scenario_def (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  code TEXT NOT NULL,
  priority INTEGER NOT NULL,
  target TEXT NOT NULL,
  text_version TEXT NOT NULL,
  text TEXT NOT NULL,
  buttons TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  bypass_quiet INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS scenario_state (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  scenario_code TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  last_key TEXT,
  last_sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS ix_scenario_state_person ON scenario_state (person_id);

CREATE TABLE IF NOT EXISTS phrase (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  grp TEXT,
  guardian_id TEXT
);
CREATE INDEX IF NOT EXISTS ix_phrase_person ON phrase (person_id);

CREATE TABLE IF NOT EXISTS alert_pref (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  receiver_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  delay_min INTEGER,
  at_time TEXT
);
CREATE INDEX IF NOT EXISTS ix_alert_pref_person ON alert_pref (person_id);

CREATE TABLE IF NOT EXISTS device_setting (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  device_id TEXT NOT NULL,
  quiet_start TEXT NOT NULL,
  quiet_end TEXT NOT NULL,
  sound INTEGER NOT NULL,
  fullscreen_alarm INTEGER NOT NULL,
  night_close_on INTEGER NOT NULL,
  night_close_time TEXT NOT NULL,
  pre_alarm INTEGER NOT NULL,
  on_time INTEGER NOT NULL,
  ask_again INTEGER NOT NULL,
  body_ask INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS person_setting (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  recheck_interval_min INTEGER NOT NULL,
  snooze_options TEXT NOT NULL,
  child_show_settings INTEGER NOT NULL,
  child_lock_alarm INTEGER NOT NULL,
  child_free_text INTEGER NOT NULL,
  child_voice TEXT NOT NULL,
  fullscreen_alarm INTEGER,
  body_ask INTEGER,
  text_size TEXT
);
CREATE INDEX IF NOT EXISTS ix_person_setting_person ON person_setting (person_id);

CREATE TABLE IF NOT EXISTS visit (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  starts_at INTEGER NOT NULL,
  hospital TEXT,
  dept TEXT,
  purpose TEXT,
  memo TEXT,
  remind TEXT
);
CREATE INDEX IF NOT EXISTS ix_visit_person ON visit (person_id);

CREATE TABLE IF NOT EXISTS visit_sheet (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  visit_id TEXT,
  from_date TEXT NOT NULL,
  to_date TEXT NOT NULL,
  place_ids TEXT NOT NULL,
  helpful INTEGER
);
CREATE INDEX IF NOT EXISTS ix_visit_sheet_person ON visit_sheet (person_id);

CREATE TABLE IF NOT EXISTS visit_sheet_record (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  record_id TEXT NOT NULL,
  added_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_visit_sheet_record_person ON visit_sheet_record (person_id);

CREATE TABLE IF NOT EXISTS visit_sheet_question (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_device TEXT NOT NULL,
  deleted_at INTEGER,
  body TEXT NOT NULL,
  added_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_visit_sheet_question_person ON visit_sheet_question (person_id);

CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY,
  table_name TEXT NOT NULL,
  row_id TEXT NOT NULL,
  op TEXT NOT NULL,
  base_version INTEGER,
  payload TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  next_try_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_outbox_row_id ON outbox (row_id);
CREATE INDEX IF NOT EXISTS ix_outbox_next_try_at ON outbox (next_try_at);

CREATE TABLE IF NOT EXISTS sync_cursor (
  scope TEXT PRIMARY KEY,
  last_seq INTEGER NOT NULL DEFAULT 0,
  synced_at INTEGER
);

CREATE TABLE IF NOT EXISTS alarm_slot (
  occurrence_id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  fire_at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  quiet INTEGER NOT NULL DEFAULT 0,
  os_request_code INTEGER NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS ix_alarm_slot_fire_at ON alarm_slot (fire_at);

CREATE TABLE IF NOT EXISTS local_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
