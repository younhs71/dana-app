"""몸 상태·물·잠 기록(health_log, B5 C5·S4 FR-HLT-004·005)과 알림 쉬기(med_pause, M10 FR-NTF-010).

value·reason은 앱 단 암호문(E 열). 두 표 모두 사람별 행 수준 보안.

Revision ID: 0007
Revises: 0006
"""

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None

_IDS = "string_to_array(coalesce(current_setting('dana.person_ids', true), ''), ',')::uuid[]"
_BYPASS = "coalesce(current_setting('dana.bypass', true), '') = 'on'"
NEW = ("health_log", "med_pause")


def upgrade() -> None:
    op.create_table(
        "health_log",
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
        sa.Column("local_date", sa.Date(), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("value", sa.LargeBinary(), nullable=False),
        sa.Column("entered_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("entered_via", sa.Text(), nullable=False),
        sa.CheckConstraint("entered_via IN ('self', 'guardian', 'child_phone')", name="ck_health_log_entered_via"),
        sa.CheckConstraint("kind IN ('body', 'water', 'sleep')", name="ck_health_log_kind"),
    )
    op.create_index("ix_health_log_person", "health_log", ["person_id"])
    op.create_index("ix_health_log_person_date", "health_log", ["person_id", "local_date"])
    op.create_table(
        "med_pause",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("updated_device", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("bundle_id", sa.Uuid(as_uuid=False), sa.ForeignKey("med_bundle.id")),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_on", sa.Date(), nullable=False),
        sa.Column("reason", sa.LargeBinary()),
    )
    op.create_index("ix_med_pause_person", "med_pause", ["person_id"])

    if op.get_bind().dialect.name == "postgresql":
        for name in NEW:
            op.execute(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {name} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY p_{name} ON {name} USING ({_BYPASS} OR person_id = ANY ({_IDS}))")


def downgrade() -> None:
    op.drop_table("med_pause")
    op.drop_table("health_log")
