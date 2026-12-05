"""X5 알림 스위치(12/6 팀장 '진행'): 10분 전 · 정각 · 다시 묻기 · 몸 상태 묻기(device_setting).

Revision ID: 0011
Revises: 0010
"""

import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None

_COLS = (("pre_alarm", False), ("on_time", True), ("ask_again", True), ("body_ask", True))


def upgrade() -> None:
    with op.batch_alter_table("device_setting") as b:
        for name, on in _COLS:
            b.add_column(sa.Column(name, sa.Boolean(), nullable=False, server_default=sa.true() if on else sa.false()))


def downgrade() -> None:
    with op.batch_alter_table("device_setting") as b:
        for name, _ in _COLS:
            b.drop_column(name)
