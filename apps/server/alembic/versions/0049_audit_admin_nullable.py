"""admin_audit.admin_id 비울 수 있게(CI 자동 공개 같은 사람 없는 조치, 희성님 12/19 승인).

Revision ID: 0049
Revises: 0048
"""

import sqlalchemy as sa
from alembic import op

revision = "0049"
down_revision = "0048"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("admin_audit") as b:
        b.alter_column("admin_id", existing_type=sa.Uuid(as_uuid=False), nullable=True)


def downgrade() -> None:
    with op.batch_alter_table("admin_audit") as b:
        b.alter_column("admin_id", existing_type=sa.Uuid(as_uuid=False), nullable=False)
