"""시간 묶음 알림 쉬기(B4 v4.94 M10 · 명세 v4.89 · 데이터 사전 v4.35, 희성님 12/27 승인).

더하기만(실사용 중 — 기존 표 · 줄 · 칸 값은 바꾸지 않는다, 이관 없음):
- 새 표 med_pause_time: 아침 · 저녁 같은 시간 칸(slot) 또는 직접 시각(fixed_time) 하나를 정한 기간 쉼.
  med_pause에 칸을 더하지 않은 까닭: 옛 앱은 bundle_id가 빈 줄을 '모든 약 쉬기'로 읽어 다른 때 알람까지 끈다.
  새 표는 옛 앱이 모르는 표라 건너뛰고, 알람은 그대로 울린다(안전한 쪽).

내리기(downgrade)는 새 표가 비어 있을 때만 한다(실사용 데이터 보호).

Revision ID: 0065
Revises: 0062
"""

import sqlalchemy as sa
from alembic import op

revision = "0065"
down_revision = "0062"
branch_labels = None
depends_on = None

_IDS = "string_to_array(coalesce(current_setting('dana.person_ids', true), ''), ',')::uuid[]"
_BYPASS = "coalesce(current_setting('dana.bypass', true), '') = 'on'"


def upgrade() -> None:
    op.create_table(
        "med_pause_time",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("slot", sa.Text()),
        sa.Column("fixed_time", sa.Time()),
        sa.Column("starts_date", sa.Date(), nullable=False),
        sa.Column("ends_date", sa.Date(), nullable=False),
        sa.Column("reason", sa.LargeBinary()),
        sa.Column("created_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id")),
        sa.CheckConstraint(
            "slot IN ('before_breakfast', 'morning', 'lunch', 'dinner', 'bedtime')", name="ck_med_pause_time_slot"
        ),
        sa.CheckConstraint("(slot IS NULL) <> (fixed_time IS NULL)", name="ck_med_pause_time_cell"),
    )
    op.create_index("ix_med_pause_time_person", "med_pause_time", ["person_id"])
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE med_pause_time ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE med_pause_time FORCE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY p_med_pause_time ON med_pause_time USING ({_BYPASS} OR person_id = ANY ({_IDS}))")


def downgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        op.execute("SELECT set_config('dana.bypass', 'on', true)")
    sql = "SELECT 1 FROM med_pause_time LIMIT 1"
    if op.get_bind().execute(sa.text(sql)).first() is not None:
        raise RuntimeError(f"0065 내리기 멈춤: 이미 쓰인 줄이 있음 ({sql})")
    op.drop_table("med_pause_time")
