"""프로필 사진(B4 v4.69 X7c · 명세 v4.63 · 데이터 사전 v4.28, 희성님 12/26 14:22).

더하기만(실사용 중 — 기존 표 · 줄 · 칸 값은 바꾸지 않는다, 이관 없음, 폰 DB 영향 없음):
- 새 표 person_photo(서버 전용): 사람마다 한 줄, 사진은 그 사람 봉투 키로 암호화한 base64 JPEG(256×256 · 30KB 이하).
  공통 4열(0048).

내리기(downgrade)는 새 표가 비어 있을 때만 한다(실사용 데이터 보호).

Revision ID: 0061
Revises: 0060
"""

import sqlalchemy as sa
from alembic import op

revision = "0061"
down_revision = "0060"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "person_photo",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column(
            "person_id",
            sa.Uuid(as_uuid=False),
            sa.ForeignKey("person.id", name="fk_person_photo_person"),
            nullable=False,
        ),
        sa.Column("image", sa.LargeBinary(), nullable=True),
        sa.Column("bytes_len", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("removed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("created_by", sa.Uuid(as_uuid=False), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), nullable=True),
        sa.UniqueConstraint("person_id", name="uq_person_photo_person_id"),
    )


def downgrade() -> None:
    sql = "SELECT 1 FROM person_photo LIMIT 1"
    if op.get_bind().execute(sa.text(sql)).first() is not None:
        raise RuntimeError(f"0061 내리기 멈춤: 이미 쓰인 줄이 있음 ({sql})")
    op.drop_table("person_photo")
