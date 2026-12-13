"""관리자 웹 A3(계획서 v4.0 DB-ADM-07, 데이터 사전 v4.10): 수동 옮기기 근거 · 2단계 확인 · 사후 검토.

- transfer.ref_ticket: 근거 문의번호(Q-/R-). 개인정보 말고 번호만.
- step1_by · step1_at: 1단계 확인한 관리자(admin_user.id)와 때. step2_by · step2_at: 2단계 승인.
- review_needed · reviewed_by · reviewed_at: 관리자가 1명이라 같은 사람이 10분 뒤 2단계를 했으면 사후 검토 표시(D-A4,
  희성님 12/13 20:28 확정). 두 번째 관리자가 생기면 2단계는 그 사람만.
- status에 'pending'(1단계만 됨, 아직 번호 없음)을 더한다.
번호: main 최신 0034 다음 0035(A2 대화 스튜디오는 0040대).

Revision ID: 0035
Revises: 0034
"""

import sqlalchemy as sa
from alembic import op

revision = "0035"
down_revision = "0034"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("transfer") as b:
        b.add_column(sa.Column("ref_ticket", sa.String(16), nullable=True))
        b.add_column(
            sa.Column(
                "step1_by",
                sa.Uuid(as_uuid=False),
                sa.ForeignKey("admin_user.id", name="fk_transfer_step1_by"),
                nullable=True,
            )
        )
        b.add_column(sa.Column("step1_at", sa.DateTime(timezone=True), nullable=True))
        b.add_column(
            sa.Column(
                "step2_by",
                sa.Uuid(as_uuid=False),
                sa.ForeignKey("admin_user.id", name="fk_transfer_step2_by"),
                nullable=True,
            )
        )
        b.add_column(sa.Column("step2_at", sa.DateTime(timezone=True), nullable=True))
        b.add_column(sa.Column("review_needed", sa.Boolean(), nullable=False, server_default=sa.false()))
        b.add_column(
            sa.Column(
                "reviewed_by",
                sa.Uuid(as_uuid=False),
                sa.ForeignKey("admin_user.id", name="fk_transfer_reviewed_by"),
                nullable=True,
            )
        )
        b.add_column(sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True))
        b.drop_constraint("ck_transfer_status", type_="check")
        b.create_check_constraint("ck_transfer_status", "status IN ('pending', 'open', 'used', 'cancelled', 'expired')")


def downgrade() -> None:
    op.execute("UPDATE transfer SET status = 'cancelled' WHERE status = 'pending'")
    with op.batch_alter_table("transfer") as b:
        b.drop_constraint("ck_transfer_status", type_="check")
        b.create_check_constraint("ck_transfer_status", "status IN ('open', 'used', 'cancelled', 'expired')")
        for col in (
            "reviewed_at",
            "reviewed_by",
            "review_needed",
            "step2_at",
            "step2_by",
            "step1_at",
            "step1_by",
            "ref_ticket",
        ):
            b.drop_column(col)
