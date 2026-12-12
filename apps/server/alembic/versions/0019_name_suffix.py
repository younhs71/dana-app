"""B3 DB-05: 이름 맞추기 9칸(데이터 사전 접미사 규칙 — 시각 _time · 날짜 _date, 희성님 12/12 확정).

Revision ID: 0019
Revises: 0018
"""

from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None

# (표, 지금 이름, 새 이름)
RENAMES = [
    ("life_time", "weekend_at", "weekend_time"),
    ("med_bundle", "received_on", "received_date"),
    ("medication", "prescribed_on", "prescribed_date"),
    ("medication", "ends_on", "ends_date"),
    ("dose_schedule", "starts_on", "starts_date"),
    ("dose_schedule", "ends_on", "ends_date"),
    ("med_pause", "starts_on", "starts_date"),
    ("med_pause", "ends_on", "ends_date"),
    ("device_setting", "night_close_at", "night_close_time"),
]


def upgrade() -> None:
    for table, old, new in RENAMES:
        with op.batch_alter_table(table) as b:
            b.alter_column(old, new_column_name=new)


def downgrade() -> None:
    for table, old, new in reversed(RENAMES):
        with op.batch_alter_table(table) as b:
            b.alter_column(new, new_column_name=old)
