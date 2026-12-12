"""B2 DB-02: 새 폰 옮기기(transfer) · 해제 이유(device.revoke_reason, F-03).

Revision ID: 0018
Revises: 0017
"""

import sqlalchemy as sa
from alembic import op

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("device") as b:
        b.add_column(sa.Column("revoke_reason", sa.String(20), nullable=True))
        b.create_check_constraint(
            "ck_device_revoke_reason", "revoke_reason IS NULL OR revoke_reason IN ('admin', 'transfer', 'erase')"
        )
    # 이미 풀린 폰은 지우기(erase)로 풀린 것뿐이었다
    op.execute("UPDATE device SET revoke_reason = 'erase' WHERE revoked_at IS NOT NULL")
    op.create_table(
        "transfer",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("from_device_id", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=True),
        sa.Column("to_device_id", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=True),
        sa.Column("method", sa.String(10), nullable=True),
        sa.Column("token_hash", sa.String(64), nullable=True, unique=True),
        sa.Column("code_hash", sa.String(64), nullable=True),
        sa.Column("status", sa.String(10), nullable=False, server_default="open"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("note", sa.String(80), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("method IS NULL OR method IN ('qr', 'code', 'manual')", name="ck_transfer_method"),
        sa.CheckConstraint("status IN ('open', 'used', 'cancelled', 'expired')", name="ck_transfer_status"),
    )
    op.create_index("ix_transfer_person_id", "transfer", ["person_id"])
    op.create_index("ix_transfer_code_hash", "transfer", ["code_hash"])


def downgrade() -> None:
    op.drop_table("transfer")
    with op.batch_alter_table("device") as b:
        b.drop_constraint("ck_device_revoke_reason", type_="check")
        b.drop_column("revoke_reason")
