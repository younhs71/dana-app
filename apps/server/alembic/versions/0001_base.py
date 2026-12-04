"""최소 배포 구조: 기기, 화면 묶음, 앱 정책

Revision ID: 0001
Revises:
"""

import sqlalchemy as sa

from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "device",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("token_hash", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True)),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
        sa.Column("app_version", sa.String(40)),
    )
    op.create_index("ix_device_token_hash", "device", ["token_hash"], unique=True)
    op.create_table(
        "web_bundle",
        sa.Column("version", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("min_bridge", sa.Integer, nullable=False),
        sa.Column("signature", sa.Text, nullable=False),
        sa.Column("size", sa.Integer, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "app_policy",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("min_native", sa.Integer, nullable=False),
        sa.Column("web_mode", sa.String(10), nullable=False),
    )
    op.bulk_insert(
        sa.table("app_policy", sa.column("id"), sa.column("min_native"), sa.column("web_mode")),
        [{"id": 1, "min_native": 1, "web_mode": "AUTO"}],
    )


def downgrade() -> None:
    op.drop_table("app_policy")
    op.drop_table("web_bundle")
    op.drop_index("ix_device_token_hash", "device")
    op.drop_table("device")
