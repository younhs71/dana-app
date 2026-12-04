"""핵심 업무 표(데이터모델정의서 v0.52 · 테이블정의서 v0.5). scripts/gen_migration.py로 만든 뒤 굳힘."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

JSON = sa.JSON().with_variant(JSONB(), "postgresql")
RLS_TABLES = (
    "person",
    "person_key",
    "alert_pref",
    "busy_window",
    "care_link",
    "chat_room",
    "consent",
    "device_setting",
    "invite",
    "life_time",
    "med_bundle",
    "no_symptom_day",
    "person_setting",
    "phrase",
    "scenario_state",
    "symptom_place",
    "visit",
    "chat_message",
    "dose_schedule",
    "medication",
    "symptom_record",
    "visit_sheet",
    "dose_occurrence",
    "med_change",
    "prn_dose",
    "prn_rule",
    "schedule_item",
    "dose_exception",
)


def upgrade() -> None:
    pg = op.get_bind().dialect.name == "postgresql"
    if pg:
        # 0001의 device.id는 문자열이었다. 업무 표의 FK와 형식을 맞춘다
        op.execute("ALTER TABLE device ALTER COLUMN id TYPE uuid USING id::uuid")
    op.create_table(
        "metric_event",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("device_hash", sa.LargeBinary(), nullable=False),
        sa.Column("props", JSON, nullable=False),
        sa.CheckConstraint(
            "name IN ('person_added', 'scenario_answered', 'first_list_opened')", name="ck_metric_event_name"
        ),
    )
    op.create_table(
        "person",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("display_name", sa.LargeBinary(), nullable=False),
        sa.Column("birth_year", sa.SmallInteger()),
        sa.Column("relation", sa.Text(), nullable=False),
        sa.Column("phone_kind", sa.Text(), nullable=False),
        sa.Column("severity_scale", sa.Text(), nullable=False),
        sa.Column("large_text", sa.Boolean(), nullable=False),
        sa.Column("theme", sa.Text(), nullable=False),
        sa.Column("motion", sa.Text(), nullable=False),
        sa.Column("time_zone", sa.Text(), nullable=False),
        sa.Column("created_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.CheckConstraint("motion IN ('normal', 'less')", name="ck_person_motion"),
        sa.CheckConstraint("phone_kind IN ('own', 'child', 'none')", name="ck_person_phone_kind"),
        sa.CheckConstraint("relation IN ('self', 'child', 'parent', 'spouse', 'other')", name="ck_person_relation"),
        sa.CheckConstraint("severity_scale IN ('adult5', 'child3', 'elder3')", name="ck_person_severity_scale"),
    )
    op.create_table(
        "person_key",
        sa.Column("person_id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("wrapped_dek", sa.LargeBinary(), nullable=False),
        sa.Column("hmac_key_wrapped", sa.LargeBinary(), nullable=False),
        sa.Column("kek_version", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("rotated_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_person_key_person", "person_key", ["person_id"])
    op.create_table(
        "scenario_def",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("code", sa.Text(), nullable=False, unique=True),
        sa.Column("priority", sa.SmallInteger(), nullable=False),
        sa.Column("target", sa.Text(), nullable=False),
        sa.Column("text_version", sa.Text(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("buttons", JSON, nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("bypass_quiet", sa.Boolean(), nullable=False),
        sa.CheckConstraint("target IN ('person', 'guardian')", name="ck_scenario_def_target"),
    )
    op.create_table(
        "sync_counter",
        sa.Column("id", sa.SmallInteger(), primary_key=True),
        sa.Column("value", sa.BigInteger(), nullable=False),
    )
    op.create_table(
        "alert_pref",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("receiver_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("delay_min", sa.SmallInteger()),
        sa.Column("at_time", sa.Time()),
        sa.CheckConstraint(
            "kind IN ('no_record', 'risk_card', 'daily_summary', 'visit', 'end_soon')", name="ck_alert_pref_kind"
        ),
        sa.UniqueConstraint("receiver_id", "person_id", "kind", name="uq_alert_pref_receiver_id_person_id_kind"),
    )
    op.create_index("ix_alert_pref_person", "alert_pref", ["person_id"])
    op.create_table(
        "busy_window",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("weekdays", sa.SmallInteger(), nullable=False),
        sa.Column("start_time", sa.Time(), nullable=False),
        sa.Column("end_time", sa.Time(), nullable=False),
        sa.CheckConstraint("kind IN ('work', 'school')", name="ck_busy_window_kind"),
    )
    op.create_index("ix_busy_window_person", "busy_window", ["person_id"])
    op.create_table(
        "care_link",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("guardian_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("permission", sa.Text(), nullable=False),
        sa.Column("sort_order", sa.SmallInteger(), nullable=False),
        sa.CheckConstraint("permission IN ('manage', 'view')", name="ck_care_link_permission"),
        sa.UniqueConstraint("guardian_id", "person_id", name="uq_care_link_guardian_id_person_id"),
    )
    op.create_index("ix_care_link_person", "care_link", ["person_id"])
    op.create_table(
        "chat_room",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.CheckConstraint("kind IN ('yeonami', 'family')", name="ck_chat_room_kind"),
        sa.UniqueConstraint("person_id", "kind", name="uq_chat_room_person_id_kind"),
    )
    op.create_index("ix_chat_room_person", "chat_room", ["person_id"])
    op.create_table(
        "consent",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("given_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("granted", sa.Boolean(), nullable=False),
        sa.Column("method", sa.Text(), nullable=False),
        sa.Column("text_version", sa.Text(), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("kind IN ('share', 'sensitive', 'overseas', 'legal_rep')", name="ck_consent_kind"),
    )
    op.create_index("ix_consent_person", "consent", ["person_id"])
    op.create_table(
        "device_setting",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("device_id", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False, unique=True),
        sa.Column("quiet_start", sa.Time(), nullable=False),
        sa.Column("quiet_end", sa.Time(), nullable=False),
        sa.Column("sound", sa.Boolean(), nullable=False),
        sa.Column("fullscreen_alarm", sa.Boolean(), nullable=False),
        sa.Column("night_close_on", sa.Boolean(), nullable=False),
        sa.Column("night_close_at", sa.Time(), nullable=False),
    )
    op.create_table(
        "invite",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column("permission", sa.Text()),
        sa.Column("link_hash", sa.LargeBinary(), nullable=False, unique=True),
        sa.Column("link_expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("code_hash", sa.LargeBinary()),
        sa.Column("code_expires_at", sa.DateTime(timezone=True)),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("used_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id")),
        sa.Column("used_at", sa.DateTime(timezone=True)),
        sa.Column("opened_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("permission IN ('manage', 'view')", name="ck_invite_permission"),
        sa.CheckConstraint("role IN ('guardian_phone', 'patient_phone')", name="ck_invite_role"),
        sa.CheckConstraint("status IN ('open', 'used', 'expired', 'cancelled')", name="ck_invite_status"),
    )
    op.create_index("ix_invite_person", "invite", ["person_id"])
    op.create_table(
        "life_time",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("slot", sa.Text(), nullable=False),
        sa.Column("at_time", sa.Time(), nullable=False),
        sa.CheckConstraint("slot IN ('morning', 'lunch', 'dinner', 'bedtime')", name="ck_life_time_slot"),
        sa.UniqueConstraint("person_id", "slot", name="uq_life_time_person_id_slot"),
    )
    op.create_index("ix_life_time_person", "life_time", ["person_id"])
    op.create_table(
        "med_bundle",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("name", sa.LargeBinary(), nullable=False),
        sa.Column("received_on", sa.Date()),
        sa.Column("hospital", sa.LargeBinary()),
        sa.Column("pharmacy", sa.LargeBinary()),
        sa.Column("pharmacy_phone", sa.LargeBinary()),
        sa.Column("photo_key", sa.Text()),
        sa.Column("from_photo", sa.Boolean(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.CheckConstraint("kind IN ('bundle', 'single')", name="ck_med_bundle_kind"),
        sa.CheckConstraint("status IN ('active', 'ended')", name="ck_med_bundle_status"),
    )
    op.create_index("ix_med_bundle_person", "med_bundle", ["person_id"])
    op.create_table(
        "no_symptom_day",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("local_date", sa.Date(), nullable=False),
        sa.Column("entered_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("entered_via", sa.Text(), nullable=False),
        sa.CheckConstraint("entered_via IN ('self', 'guardian', 'night_close')", name="ck_no_symptom_day_entered_via"),
        sa.UniqueConstraint("person_id", "local_date", name="uq_no_symptom_day_person_id_local_date"),
    )
    op.create_index("ix_no_symptom_day_person", "no_symptom_day", ["person_id"])
    op.create_index("ix_no_symptom_day_person_date", "no_symptom_day", ["person_id", "local_date"])
    op.create_table(
        "person_setting",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("recheck_interval_min", sa.SmallInteger(), nullable=False),
        sa.Column("snooze_options", JSON, nullable=False),
        sa.Column("child_show_settings", sa.Boolean(), nullable=False),
        sa.Column("child_lock_alarm", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_person_setting_person", "person_setting", ["person_id"])
    op.create_table(
        "phrase",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("text", sa.LargeBinary(), nullable=False),
        sa.Column("sort_order", sa.SmallInteger(), nullable=False),
        sa.CheckConstraint("kind IN ('cheer', 'send')", name="ck_phrase_kind"),
    )
    op.create_index("ix_phrase_person", "phrase", ["person_id"])
    op.create_table(
        "scenario_state",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("scenario_code", sa.Text(), sa.ForeignKey("scenario_def.code"), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("last_key", sa.Text()),
        sa.Column("last_sent_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("person_id", "scenario_code", name="uq_scenario_state_person_id_scenario_code"),
    )
    op.create_index("ix_scenario_state_person", "scenario_state", ["person_id"])
    op.create_table(
        "symptom_place",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("name", sa.LargeBinary(), nullable=False),
        sa.Column("visible", sa.Boolean(), nullable=False),
        sa.Column("sort_order", sa.SmallInteger(), nullable=False),
        sa.Column("important", sa.Boolean(), nullable=False),
        sa.Column("sick_card", sa.LargeBinary()),
        sa.Column("default_duration_min", sa.SmallInteger()),
        sa.Column("guide", sa.LargeBinary()),
    )
    op.create_index("ix_symptom_place_person", "symptom_place", ["person_id"])
    op.create_table(
        "visit",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("hospital", sa.LargeBinary()),
        sa.Column("dept", sa.LargeBinary()),
        sa.Column("purpose", sa.LargeBinary()),
        sa.Column("memo", sa.LargeBinary()),
    )
    op.create_index("ix_visit_person", "visit", ["person_id"])
    op.create_table(
        "chat_message",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("room_id", sa.Uuid(as_uuid=False), sa.ForeignKey("chat_room.id"), nullable=False),
        sa.Column("sender_kind", sa.Text(), nullable=False),
        sa.Column("sender_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id")),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("scenario_code", sa.Text(), sa.ForeignKey("scenario_def.code")),
        sa.Column("subject_key", sa.Text()),
        sa.Column("body", sa.LargeBinary(), nullable=False),
        sa.Column("state", sa.Text()),
        sa.Column("expires_at", sa.DateTime(timezone=True)),
        sa.Column("answer_type", sa.Text()),
        sa.Column("answer_id", sa.Uuid(as_uuid=False)),
        sa.Column("quiet", sa.Boolean(), nullable=False),
        sa.CheckConstraint(
            "answer_type IN ('dose_occurrence', 'symptom_record', 'prn_dose', 'no_symptom_day')",
            name="ck_chat_message_answer_type",
        ),
        sa.CheckConstraint(
            "kind IN ('question', 'card', 'news', 'cheer', 'memo', 'send_phrase', 'recorded_line')",
            name="ck_chat_message_kind",
        ),
        sa.CheckConstraint(
            "sender_kind IN ('yeonami', 'person', 'guardian', 'system')", name="ck_chat_message_sender_kind"
        ),
        sa.CheckConstraint("state IN ('open', 'answered', 'closed_silent', 'expired')", name="ck_chat_message_state"),
    )
    op.create_index("ix_chat_message_person", "chat_message", ["person_id"])
    op.create_table(
        "dose_schedule",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("bundle_id", sa.Uuid(as_uuid=False), sa.ForeignKey("med_bundle.id"), nullable=False),
        sa.Column("slot", sa.Text()),
        sa.Column("fixed_time", sa.Time()),
        sa.Column("meal", sa.Text(), nullable=False),
        sa.Column("alert_mode", sa.Text(), nullable=False),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_on", sa.Date()),
        sa.CheckConstraint("alert_mode IN ('sound', 'quiet')", name="ck_dose_schedule_alert_mode"),
        sa.CheckConstraint("meal IN ('before', 'after', 'any')", name="ck_dose_schedule_meal"),
        sa.CheckConstraint("slot IN ('morning', 'lunch', 'dinner', 'bedtime')", name="ck_dose_schedule_slot"),
    )
    op.create_index("ix_dose_schedule_person", "dose_schedule", ["person_id"])
    op.create_table(
        "medication",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("bundle_id", sa.Uuid(as_uuid=False), sa.ForeignKey("med_bundle.id"), nullable=False),
        sa.Column("name", sa.LargeBinary(), nullable=False),
        sa.Column("name_idx", sa.LargeBinary(), nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("registry_code", sa.LargeBinary()),
        sa.Column("registry_idx", sa.LargeBinary()),
        sa.Column("amount", sa.Numeric(6, 2), nullable=False),
        sa.Column("unit", sa.Text(), nullable=False),
        sa.Column("shape", sa.LargeBinary()),
        sa.Column("is_prn", sa.Boolean(), nullable=False),
        sa.Column("prescribed_on", sa.Date()),
        sa.Column("days_supply", sa.SmallInteger()),
        sa.Column("ends_on", sa.Date()),
        sa.Column("remaining", sa.Integer()),
        sa.Column("remind_before_end", sa.Boolean(), nullable=False),
        sa.CheckConstraint("source IN ('photo', 'registry', 'manual')", name="ck_medication_source"),
    )
    op.create_index("ix_medication_person", "medication", ["person_id"])
    op.create_table(
        "symptom_record",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("place_id", sa.Uuid(as_uuid=False), sa.ForeignKey("symptom_place.id"), nullable=False),
        sa.Column("place_name", sa.LargeBinary(), nullable=False),
        sa.Column("severity", sa.SmallInteger(), nullable=False),
        sa.Column("severity_word", sa.Text(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("timer_started_at", sa.DateTime(timezone=True)),
        sa.Column("duration_min", sa.Integer()),
        sa.Column("duration_unknown", sa.Boolean(), nullable=False),
        sa.Column("local_date", sa.Date(), nullable=False),
        sa.Column("memo", sa.LargeBinary()),
        sa.Column("entered_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("entered_via", sa.Text(), nullable=False),
        sa.CheckConstraint(
            "entered_via IN ('self', 'guardian', 'child_phone', 'night_close')", name="ck_symptom_record_entered_via"
        ),
    )
    op.create_index("ix_symptom_record_person", "symptom_record", ["person_id"])
    op.create_index("ix_symptom_record_person_date", "symptom_record", ["person_id", "local_date"])
    op.create_table(
        "visit_sheet",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("visit_id", sa.Uuid(as_uuid=False), sa.ForeignKey("visit.id")),
        sa.Column("from_date", sa.Date(), nullable=False),
        sa.Column("to_date", sa.Date(), nullable=False),
        sa.Column("place_ids", JSON, nullable=False),
        sa.Column("helpful", sa.Boolean()),
    )
    op.create_index("ix_visit_sheet_person", "visit_sheet", ["person_id"])
    op.create_table(
        "dose_occurrence",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("schedule_id", sa.Uuid(as_uuid=False), sa.ForeignKey("dose_schedule.id"), nullable=False),
        sa.Column("bundle_id", sa.Uuid(as_uuid=False), sa.ForeignKey("med_bundle.id"), nullable=False),
        sa.Column("local_date", sa.Date(), nullable=False),
        sa.Column("planned_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("moved_at", sa.DateTime(timezone=True)),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("taken_at", sa.DateTime(timezone=True)),
        sa.Column("late_entry", sa.Boolean(), nullable=False),
        sa.Column("entered_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("entered_via", sa.Text(), nullable=False),
        sa.Column("quiet_forced", sa.Boolean(), nullable=False),
        sa.CheckConstraint(
            "entered_via IN ('self', 'guardian', 'child_phone', 'night_close')", name="ck_dose_occurrence_entered_via"
        ),
        sa.CheckConstraint(
            "status IN ('taken', 'not_taken', 'postponed', 'no_record')", name="ck_dose_occurrence_status"
        ),
        sa.UniqueConstraint("schedule_id", "local_date", name="uq_dose_occurrence_schedule_id_local_date"),
    )
    op.create_index("ix_dose_occurrence_person", "dose_occurrence", ["person_id"])
    op.create_index("ix_dose_occurrence_person_date", "dose_occurrence", ["person_id", "local_date"])
    op.create_table(
        "med_change",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("on_date", sa.Date(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("bundle_id", sa.Uuid(as_uuid=False), sa.ForeignKey("med_bundle.id")),
        sa.Column("medication_id", sa.Uuid(as_uuid=False), sa.ForeignKey("medication.id")),
        sa.CheckConstraint("kind IN ('start', 'end', 'dose', 'new_bundle')", name="ck_med_change_kind"),
    )
    op.create_index("ix_med_change_person", "med_change", ["person_id"])
    op.create_table(
        "prn_dose",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("medication_id", sa.Uuid(as_uuid=False), sa.ForeignKey("medication.id"), nullable=False),
        sa.Column("taken_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("entered_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("entered_via", sa.Text(), nullable=False),
        sa.Column("recheck_answer", sa.Text()),
        sa.CheckConstraint("entered_via IN ('self', 'guardian', 'child_phone')", name="ck_prn_dose_entered_via"),
    )
    op.create_index("ix_prn_dose_person", "prn_dose", ["person_id"])
    op.create_table(
        "prn_rule",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("medication_id", sa.Uuid(as_uuid=False), sa.ForeignKey("medication.id"), nullable=False, unique=True),
        sa.Column("how", sa.LargeBinary()),
        sa.Column("max_per_day", sa.SmallInteger()),
        sa.Column("interval_hint_min", sa.SmallInteger()),
        sa.Column("received_count", sa.Integer()),
    )
    op.create_index("ix_prn_rule_person", "prn_rule", ["person_id"])
    op.create_table(
        "schedule_item",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("schedule_id", sa.Uuid(as_uuid=False), sa.ForeignKey("dose_schedule.id"), nullable=False),
        sa.Column("medication_id", sa.Uuid(as_uuid=False), sa.ForeignKey("medication.id"), nullable=False),
        sa.Column("amount", sa.Numeric(6, 2)),
        sa.UniqueConstraint("schedule_id", "medication_id", name="uq_schedule_item_schedule_id_medication_id"),
    )
    op.create_index("ix_schedule_item_person", "schedule_item", ["person_id"])
    op.create_table(
        "dose_exception",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("occurrence_id", sa.Uuid(as_uuid=False), sa.ForeignKey("dose_occurrence.id"), nullable=False),
        sa.Column("medication_id", sa.Uuid(as_uuid=False), sa.ForeignKey("medication.id"), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.CheckConstraint("status IN ('not_taken')", name="ck_dose_exception_status"),
        sa.UniqueConstraint("occurrence_id", "medication_id", name="uq_dose_exception_occurrence_id_medication_id"),
    )
    op.create_index("ix_dose_exception_person", "dose_exception", ["person_id"])
    op.bulk_insert(sa.table("sync_counter", sa.column("id"), sa.column("value")), [{"id": 1, "value": 0}])
    # 사람과 폰을 잇는다(데이터모델 D1). person이 생긴 뒤라야 FK를 걸 수 있다
    with op.batch_alter_table("device") as b:
        b.add_column(sa.Column("person_id", sa.Uuid(as_uuid=False), nullable=True))
        b.add_column(sa.Column("role", sa.String(20), nullable=True))
        b.add_column(sa.Column("push_token", sa.LargeBinary(), nullable=True))
        b.create_foreign_key("fk_device_person", "person", ["person_id"], ["id"])
        b.create_check_constraint("ck_device_role", "role IN ('guardian_phone', 'patient_phone')")
    if pg:
        _row_level_security()


# 행 수준 보안(보안설계서 7장, S3). 앱이 요청마다 dana.person_ids(챙기는 사람 UUID, 쉼표)와 dana.me를 넣는다.
# 서버 배치·초대 찾기는 dana.bypass=on. 표 주인(앱 계정)에게도 적용되게 FORCE.
_IDS = "string_to_array(coalesce(current_setting('dana.person_ids', true), ''), ',')::uuid[]"
_ME = "nullif(current_setting('dana.me', true), '')::uuid"
_BYPASS = "coalesce(current_setting('dana.bypass', true), '') = 'on'"
_RLS = {
    "person": f"id = ANY ({_IDS})",
    "care_link": f"person_id = ANY ({_IDS}) OR guardian_id = {_ME}",
    "device_setting": "device_id = nullif(current_setting('dana.device', true), '')::uuid",
}


def _row_level_security() -> None:
    for name in RLS_TABLES:
        cond = _RLS.get(name, f"person_id = ANY ({_IDS})")
        op.execute(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {name} FORCE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY p_{name} ON {name} USING ({_BYPASS} OR {cond})")


def downgrade() -> None:
    with op.batch_alter_table("device") as b:
        b.drop_constraint("ck_device_role", type_="check")
        b.drop_constraint("fk_device_person", type_="foreignkey")
        b.drop_column("push_token")
        b.drop_column("role")
        b.drop_column("person_id")
    op.drop_table("dose_exception")
    op.drop_table("schedule_item")
    op.drop_table("prn_rule")
    op.drop_table("prn_dose")
    op.drop_table("med_change")
    op.drop_table("dose_occurrence")
    op.drop_table("visit_sheet")
    op.drop_table("symptom_record")
    op.drop_table("medication")
    op.drop_table("dose_schedule")
    op.drop_table("chat_message")
    op.drop_table("visit")
    op.drop_table("symptom_place")
    op.drop_table("scenario_state")
    op.drop_table("phrase")
    op.drop_table("person_setting")
    op.drop_table("no_symptom_day")
    op.drop_table("med_bundle")
    op.drop_table("life_time")
    op.drop_table("invite")
    op.drop_table("device_setting")
    op.drop_table("consent")
    op.drop_table("chat_room")
    op.drop_table("care_link")
    op.drop_table("busy_window")
    op.drop_table("alert_pref")
    op.drop_table("sync_counter")
    op.drop_table("scenario_def")
    op.drop_table("person_key")
    op.drop_table("person")
    op.drop_table("metric_event")
