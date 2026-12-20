"""오류 신고 진단 기록(R-1220-04, 희성님 12/20): support_device_info.trail.

최근 약 시각 · 일정 · 생활 시간이 바뀐 기록(JSON 글: 언제 · 어느 화면 · 입력 차례 · 이전 값 → 새 값).
시각 · 칸 이름 · 날짜 · 화면 이름만 담는다(약 이름 · 사람 이름 · 메모 없음). 폰 DB(schema.sql)와 APK는 그대로.

Revision ID: 0054
Revises: 0053
"""

import sqlalchemy as sa
from alembic import op

revision = "0054"
down_revision = "0053"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("support_device_info") as b:
        b.add_column(sa.Column("trail", sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("support_device_info") as b:
        b.drop_column("trail")
