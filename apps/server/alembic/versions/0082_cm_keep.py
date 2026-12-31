"""탈퇴해도 모임의 말과 글은 모임 이름 그대로 남기기(FR-COM-026 · 데이터 사전 v4.54).

더하기만(기존 줄의 값은 바꾸지 않는다): cm_profile.left_at = 회원탈퇴(초기화)한 때, cm_profile.cut = 계정과 끊었는지.
새 동의 판(cm-1.1)부터라, 전에 탈퇴해 가려진 말은 그대로 가려져 있다가 전처럼 지워진다.

Revision ID: 0082
Revises: 0081
"""

import sqlalchemy as sa
from alembic import op

revision = "0082"
down_revision = "0081"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("cm_profile", sa.Column("left_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("cm_profile", sa.Column("cut", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    op.drop_column("cm_profile", "cut")
    op.drop_column("cm_profile", "left_at")
