"""도움·문의 운영자 웹(FR-COM-008): 접속 기록(admin_access_log) · 하루 한 번 묶음 메일을 보낸 때(app_policy.support_digest_at).

Revision ID: 0017
Revises: 0016
"""

import sqlalchemy as sa
from alembic import op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("app_policy") as b:
        b.add_column(sa.Column("support_digest_at", sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        "admin_access_log",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("action", sa.String(30), nullable=False),
        sa.Column("target", sa.String(40), nullable=True),
        sa.Column("ip_hash", sa.String(16), nullable=True),
    )
    op.create_index("ix_admin_access_log_at", "admin_access_log", ["at"])


def downgrade() -> None:
    op.drop_table("admin_access_log")
    with op.batch_alter_table("app_policy") as b:
        b.drop_column("support_digest_at")
