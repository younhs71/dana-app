"""갭 분석 결정(12/5 23:31): 성별(person.sex) · 전화번호(person.phone · guardian_phone · hospital_phone, E 열) ·
주말 시각(life_time.weekend_at) · 대화방 읽음(room_read, C7 안 읽은 수).

Revision ID: 0010
Revises: 0009
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

_IDS = "string_to_array(coalesce(current_setting('dana.person_ids', true), ''), ',')::uuid[]"
_BYPASS = "coalesce(current_setting('dana.bypass', true), '') = 'on'"


def upgrade() -> None:
    with op.batch_alter_table("person") as b:
        b.add_column(sa.Column("sex", sa.Text(), nullable=True))
        b.add_column(sa.Column("phone", sa.LargeBinary(), nullable=True))
        b.add_column(sa.Column("guardian_phone", sa.LargeBinary(), nullable=True))
        b.add_column(sa.Column("hospital_phone", sa.LargeBinary(), nullable=True))
        b.create_check_constraint("ck_person_sex", "sex IN ('female', 'male', 'none')")
    with op.batch_alter_table("life_time") as b:
        b.add_column(sa.Column("weekend_at", sa.Time(), nullable=True))
    with op.batch_alter_table("person_setting") as b:
        b.add_column(sa.Column("child_free_text", sa.Boolean(), nullable=False, server_default=sa.true()))
    with op.batch_alter_table("care_link") as b:
        b.add_column(sa.Column("guardian_name", sa.LargeBinary(), nullable=True))
    with op.batch_alter_table("prn_rule") as b:
        b.add_column(sa.Column("when_text", sa.LargeBinary(), nullable=True))
    with op.batch_alter_table("visit") as b:
        b.add_column(sa.Column("remind", sa.JSON().with_variant(postgresql.JSONB(), "postgresql"), nullable=True))
    op.create_table(
        "room_read",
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
        sa.Column("reader_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("room_id", "reader_id", name="uq_room_read_room_id_reader_id"),
    )
    op.create_index("ix_room_read_person", "room_read", ["person_id"])

    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE room_read ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE room_read FORCE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY p_room_read ON room_read USING ({_BYPASS} OR person_id = ANY ({_IDS}))")


def downgrade() -> None:
    op.drop_table("room_read")
    with op.batch_alter_table("life_time") as b:
        b.drop_column("weekend_at")
    with op.batch_alter_table("person_setting") as b:
        b.drop_column("child_free_text")
    with op.batch_alter_table("visit") as b:
        b.drop_column("remind")
    with op.batch_alter_table("prn_rule") as b:
        b.drop_column("when_text")
    with op.batch_alter_table("care_link") as b:
        b.drop_column("guardian_name")
    with op.batch_alter_table("person") as b:
        b.drop_constraint("ck_person_sex", type_="check")
        b.drop_column("hospital_phone")
        b.drop_column("guardian_phone")
        b.drop_column("phone")
        b.drop_column("sex")
