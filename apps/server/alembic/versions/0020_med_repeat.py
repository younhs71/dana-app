"""B3 데이터 사전 v4.1(희성님 12/13 카드): 아침 식전 칸 · 특수 주기 · 식간 · 제시간 알림 받기.

Revision ID: 0020
Revises: 0019
"""

import sqlalchemy as sa
from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None

SLOTS = "'before_breakfast', 'morning', 'lunch', 'dinner', 'bedtime'"
OLD_SLOTS = "'morning', 'lunch', 'dinner', 'bedtime'"
REPEAT = "'daily', 'every_n_days', 'weekdays', 'every_n_hours', 'every_n_weeks', 'cycle_days', 'month_days'"
KINDS = "'on_time', 'no_record', 'risk_card', 'daily_summary', 'visit', 'end_soon'"
OLD_KINDS = "'no_record', 'risk_card', 'daily_summary', 'visit', 'end_soon'"


def upgrade() -> None:
    with op.batch_alter_table("life_time") as b:
        b.drop_constraint("ck_life_time_slot", type_="check")
        b.create_check_constraint("ck_life_time_slot", f"slot IN ({SLOTS})")
    with op.batch_alter_table("dose_schedule") as b:
        b.drop_constraint("ck_dose_schedule_slot", type_="check")
        b.create_check_constraint("ck_dose_schedule_slot", f"slot IN ({SLOTS})")
        b.drop_constraint("ck_dose_schedule_meal", type_="check")
        b.create_check_constraint("ck_dose_schedule_meal", "meal IN ('before', 'after', 'between', 'any')")
        b.add_column(sa.Column("repeat_kind", sa.Text(), nullable=False, server_default="daily"))
        b.add_column(sa.Column("repeat_n", sa.SmallInteger(), nullable=True))
        b.add_column(sa.Column("repeat_weekdays", sa.SmallInteger(), nullable=True))
        b.add_column(sa.Column("repeat_day_from", sa.SmallInteger(), nullable=True))
        b.add_column(sa.Column("repeat_day_to", sa.SmallInteger(), nullable=True))
        b.create_check_constraint("ck_dose_schedule_repeat_kind", f"repeat_kind IN ({REPEAT})")
    with op.batch_alter_table("alert_pref") as b:
        b.drop_constraint("ck_alert_pref_kind", type_="check")
        b.create_check_constraint("ck_alert_pref_kind", f"kind IN ({KINDS})")


def downgrade() -> None:
    op.execute("DELETE FROM alert_pref WHERE kind = 'on_time'")
    with op.batch_alter_table("alert_pref") as b:
        b.drop_constraint("ck_alert_pref_kind", type_="check")
        b.create_check_constraint("ck_alert_pref_kind", f"kind IN ({OLD_KINDS})")
    op.execute("UPDATE dose_schedule SET meal = 'any' WHERE meal = 'between'")
    op.execute("DELETE FROM dose_schedule WHERE slot = 'before_breakfast'")
    op.execute("DELETE FROM life_time WHERE slot = 'before_breakfast'")
    with op.batch_alter_table("dose_schedule") as b:
        b.drop_constraint("ck_dose_schedule_repeat_kind", type_="check")
        for c in ("repeat_day_to", "repeat_day_from", "repeat_weekdays", "repeat_n", "repeat_kind"):
            b.drop_column(c)
        b.drop_constraint("ck_dose_schedule_meal", type_="check")
        b.create_check_constraint("ck_dose_schedule_meal", "meal IN ('before', 'after', 'any')")
        b.drop_constraint("ck_dose_schedule_slot", type_="check")
        b.create_check_constraint("ck_dose_schedule_slot", f"slot IN ({OLD_SLOTS})")
    with op.batch_alter_table("life_time") as b:
        b.drop_constraint("ck_life_time_slot", type_="check")
        b.create_check_constraint("ck_life_time_slot", f"slot IN ({OLD_SLOTS})")
