"""D-070: 초대 코드 틀린 수를 기기 줄에 둔다(메모리 셈은 컨테이너가 다시 뜨면 사라짐).

Revision ID: 0013
Revises: 0012
"""

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("device") as b:
        b.add_column(sa.Column("code_fail_count", sa.Integer(), nullable=False, server_default="0"))
        b.add_column(sa.Column("code_fail_since", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("device") as b:
        b.drop_column("code_fail_since")
        b.drop_column("code_fail_count")
