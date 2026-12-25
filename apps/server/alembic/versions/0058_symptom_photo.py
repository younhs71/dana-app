"""아픈 곳 사진 자리(FR-SYE-006 · NFR-STO-001, 희성님 12/25 '사진 찍기' · 데이터 사전 v4.24).

더하기만: 새 표 symptom_photo(서버 전용, 폰 사본 없음 — 폰 DB 스키마는 그대로라 폰 기록을 비우지 않는다).
사진 바이트는 암호화해 비공개 Blob(dana-photos)에 두고 여기에는 어느 기록의 사진인지만 둔다. 동영상은 서버에 두지 않는다.

내리기는 줄이 없을 때만 한다(실사용 데이터 보호).

Revision ID: 0058
Revises: 0057
"""

import sqlalchemy as sa
from alembic import op

revision = "0058"
down_revision = "0057"
branch_labels = None
depends_on = None

_IDS = "string_to_array(coalesce(current_setting('dana.person_ids', true), ''), ',')::uuid[]"
_BYPASS = "coalesce(current_setting('dana.bypass', true), '') = 'on'"


def upgrade() -> None:
    uid = sa.Uuid(as_uuid=False)
    now = sa.func.now()
    op.create_table(
        "symptom_photo",
        sa.Column("id", uid, primary_key=True),
        sa.Column("person_id", uid, sa.ForeignKey("person.id", name="fk_symptom_photo_person"), nullable=False),
        sa.Column("record_id", uid, sa.ForeignKey("symptom_record.id", name="fk_symptom_photo_record"), nullable=False),
        sa.Column("size", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=now),
        sa.Column("created_by", uid, nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=now),
        sa.Column("updated_by", uid, nullable=True),
        sa.CheckConstraint("size > 0", name="ck_symptom_photo_size"),
    )
    op.create_index("ix_symptom_photo_person_id", "symptom_photo", ["person_id"])
    op.create_index("ix_symptom_photo_record_id", "symptom_photo", ["record_id"])
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE symptom_photo ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE symptom_photo FORCE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY p_symptom_photo ON symptom_photo USING ({_BYPASS} OR person_id = ANY({_IDS}))")


def downgrade() -> None:
    if op.get_bind().execute(sa.text("SELECT 1 FROM symptom_photo LIMIT 1")).first() is not None:
        raise RuntimeError("0058 내리기 멈춤: symptom_photo에 줄이 있음")
    op.drop_table("symptom_photo")
