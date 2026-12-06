"""검수 t1808 ①: 중요 증상은 세기 없이 바로 시간 재기(S3) — 세기 · 고른 말을 비워 둘 수 있게(모름).

Revision ID: 0014
Revises: 0013
"""

import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("symptom_record") as b:
        b.alter_column("severity", existing_type=sa.SmallInteger(), nullable=True)
        b.alter_column("severity_word", existing_type=sa.Text(), nullable=True)


def downgrade() -> None:
    with op.batch_alter_table("symptom_record") as b:
        b.alter_column("severity_word", existing_type=sa.Text(), nullable=False)
        b.alter_column("severity", existing_type=sa.SmallInteger(), nullable=False)
