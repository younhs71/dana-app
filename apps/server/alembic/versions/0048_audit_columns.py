"""공통 4열(감사 열 점검 v4.0 · 데이터 사전 v4.15 2.3절, 희성님 12/19 승인).

- 고칠 수 있는 모든 표에 created_at · created_by · updated_at · updated_by(시각 timestamptz, 사람 uuid).
  사람 = 가족 데이터 표는 person.id(FK), 서버 전용 표는 요청의 행위자(폰 요청 person.id · 관리자 요청 admin_user.id,
  서버 작업은 비움)라 FK를 걸지 않는다. 값은 서버가 채운다(폰 값을 믿지 않음, R17).
- 가족 데이터 표(동기화 28표)의 created_by는 서버에만 둔다 → 폰 DB(schema.sql) · APK 영향 없음.
- 더하기만 하는 로그 표는 시각 + 행위자 열 하나: admin_access_log에 admin_id만 더한다(나머지는 이미 있음).
- chat_message.sent_at: 보낸 때(폰 시계). 저장 때는 created_at.
- 칸별 변경 이력 표는 MVP2.
기존 줄 채우기: created_by = version 1이면 updated_by(아직 고친 적 없음), 나머지는 비움.

Revision ID: 0048
Revises: 0047
"""

import sqlalchemy as sa
from alembic import op

revision = "0048"
down_revision = "0047"
branch_labels = None
depends_on = None

# 동기화 가족 데이터 표(person 제외 — person은 처음부터 created_by가 있다)
FAMILY = (
    "care_link",
    "invite",
    "consent",
    "life_time",
    "busy_window",
    "med_bundle",
    "medication",
    "dose_schedule",
    "schedule_item",
    "prn_rule",
    "med_change",
    "dose_occurrence",
    "dose_exception",
    "prn_dose",
    "symptom_place",
    "symptom_record",
    "no_symptom_day",
    "health_log",
    "med_pause",
    "room_read",
    "chat_room",
    "chat_message",
    "scenario_state",
    "phrase",
    "alert_pref",
    "person_setting",
    "visit",
    "visit_sheet",
)

# 서버 전용 · 전역 표에 더할 열(점검 표 2절의 빈칸)
SERVER = {
    "device": ("updated_at", "created_by", "updated_by"),
    "device_setting": ("created_by", "updated_by"),
    "scenario_def": ("created_by", "updated_by"),
    "person_key": ("updated_at", "created_by", "updated_by"),
    "web_bundle": ("updated_at", "created_by", "updated_by"),
    "app_policy": ("created_at", "updated_at", "created_by", "updated_by"),
    "drug_item": ("created_at", "created_by", "updated_by"),
    "drug_pill": ("created_at", "created_by", "updated_by"),
    "drug_easy": ("created_at", "created_by", "updated_by"),
    "drug_sync": ("created_at", "updated_at", "created_by", "updated_by"),
    "support_ticket": ("created_by", "updated_by"),
    "support_message": ("created_by",),
    "faq_item": ("created_at", "created_by", "updated_by"),
    "admin_user": ("updated_at", "created_by", "updated_by"),
    "admin_setting": ("created_at", "created_by"),
    "household_alias": ("updated_at", "created_by", "updated_by"),
    "test_household": ("updated_at", "created_by", "updated_by"),
    "transfer": ("updated_at", "created_by", "updated_by"),
    "notice": ("created_at", "created_by", "updated_by"),
    "banner": ("created_at", "updated_at", "created_by", "updated_by"),
    "policy_doc": ("updated_at", "created_by", "updated_by"),
    "ocr_fix_set": ("updated_at", "updated_by"),
    "ocr_fix_item": ("created_at", "updated_at", "created_by", "updated_by"),
    "ocr_eval_run": ("updated_at", "created_by", "updated_by"),
    "app_release": ("updated_at", "created_by", "updated_by"),
}

# 새 시각 열의 기존 줄 값: 있는 시각 열에서 가져온다(없으면 지금)
_FROM = {
    ("device", "updated_at"): "created_at",
    ("person_key", "updated_at"): "coalesce(rotated_at, created_at)",
    ("web_bundle", "updated_at"): "coalesce(withdrawn_at, created_at)",
    ("drug_item", "created_at"): "updated_at",
    ("drug_pill", "created_at"): "updated_at",
    ("drug_easy", "created_at"): "updated_at",
    ("drug_sync", "created_at"): "coalesce(started_at, CURRENT_TIMESTAMP)",
    ("drug_sync", "updated_at"): "coalesce(finished_at, last_error_at, started_at, CURRENT_TIMESTAMP)",
    ("faq_item", "created_at"): "updated_at",
    ("admin_user", "updated_at"): "coalesce(last_seen_at, created_at)",
    ("admin_setting", "created_at"): "updated_at",
    ("household_alias", "updated_at"): "created_at",
    ("test_household", "updated_at"): "created_at",
    ("transfer", "updated_at"): "coalesce(used_at, created_at)",
    ("notice", "created_at"): "updated_at",
    ("banner", "created_at"): "starts_at",
    ("banner", "updated_at"): "starts_at",
    ("policy_doc", "updated_at"): "created_at",
    ("ocr_fix_set", "updated_at"): "coalesce(retest_at, live_at, test_at, created_at)",
    ("ocr_eval_run", "updated_at"): "created_at",
    ("app_release", "updated_at"): "coalesce(withdrawn_at, published_at, created_at)",
}
# 새 사람 열의 기존 줄 값
_BY = {
    ("admin_setting", "created_by"): "updated_by",
    ("ocr_fix_set", "updated_by"): "created_by",
    ("ocr_eval_run", "created_by"): "uploaded_by",
    ("ocr_eval_run", "updated_by"): "uploaded_by",
    ("device_setting", "created_by"): "(SELECT d.person_id FROM device d WHERE d.id = device_setting.device_id)",
    ("device_setting", "updated_by"): "(SELECT d.person_id FROM device d WHERE d.id = device_setting.device_id)",
}


def _uuid_col(table: str, name: str, fk: str | None = None) -> sa.Column:
    args = [sa.ForeignKey(fk, name=f"fk_{table}_{name}")] if fk else []
    return sa.Column(name, sa.Uuid(as_uuid=False), *args, nullable=True)


def upgrade() -> None:
    pg = op.get_bind().dialect.name == "postgresql"
    if pg:
        # 관리자 감사 · 가족 표의 RLS를 넘어 기존 줄을 채운다(이 마이그레이션 안에서만)
        op.execute("SELECT set_config('dana.bypass', 'on', true)")

    for t in FAMILY:
        with op.batch_alter_table(t) as b:
            b.add_column(_uuid_col(t, "created_by", "person.id"))
        op.execute(f"UPDATE {t} SET created_by = updated_by WHERE version = 1")  # noqa: S608 — 고정 표 이름

    with op.batch_alter_table("chat_message") as b:
        b.add_column(sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True))
    op.execute("UPDATE chat_message SET sent_at = created_at")
    with op.batch_alter_table("chat_message") as b:
        b.alter_column("sent_at", nullable=False, server_default=sa.text("CURRENT_TIMESTAMP"))

    for t, cols in SERVER.items():
        with op.batch_alter_table(t) as b:
            for c in cols:
                if c.endswith("_at"):
                    b.add_column(sa.Column(c, sa.DateTime(timezone=True), nullable=True))
                else:
                    b.add_column(_uuid_col(t, c))
        for c in cols:
            src = _FROM.get((t, c), "CURRENT_TIMESTAMP") if c.endswith("_at") else _BY.get((t, c))
            if src:
                op.execute(f"UPDATE {t} SET {c} = {src}")  # noqa: S608 — 고정 표 · 열 이름
        at_cols = [c for c in cols if c.endswith("_at")]
        if at_cols:
            with op.batch_alter_table(t) as b:
                for c in at_cols:
                    b.alter_column(c, nullable=False, server_default=sa.text("CURRENT_TIMESTAMP"))

    # 로그 표: 시각(at) + 행위자 하나. 접속 기록에 들어온 관리자
    with op.batch_alter_table("admin_access_log") as b:
        b.add_column(_uuid_col("admin_access_log", "admin_id", "admin_user.id"))

    if pg:
        op.execute("SELECT set_config('dana.bypass', '', true)")


def downgrade() -> None:
    with op.batch_alter_table("admin_access_log") as b:
        b.drop_column("admin_id")
    for t, cols in reversed(list(SERVER.items())):
        with op.batch_alter_table(t) as b:
            for c in reversed(cols):
                b.drop_column(c)
    with op.batch_alter_table("chat_message") as b:
        b.drop_column("sent_at")
    for t in reversed(FAMILY):
        with op.batch_alter_table(t) as b:
            b.drop_column("created_by")
