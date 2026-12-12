"""B3 M7 약별 메모 · M11 바뀐 이력(사유 · 그때 양 · 하루 횟수 · 폰이 더하는 note).

희성님 12/13 취침 중 진행 방식(10분 무응답이면 추천안): 데이터 사전 v4.2.

Revision ID: 0021
Revises: 0020
"""

import sqlalchemy as sa
from alembic import op

revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None

KINDS = "'start', 'end', 'dose', 'new_bundle', 'time', 'note'"
OLD_KINDS = "'start', 'end', 'dose', 'new_bundle', 'time'"


def upgrade() -> None:
    with op.batch_alter_table("medication") as b:
        b.add_column(sa.Column("memo", sa.LargeBinary(), nullable=True))
    with op.batch_alter_table("med_change") as b:
        b.add_column(sa.Column("note", sa.LargeBinary(), nullable=True))
        b.add_column(sa.Column("amount", sa.Numeric(6, 2), nullable=True))
        b.add_column(sa.Column("per_day", sa.SmallInteger(), nullable=True))
        b.drop_constraint("ck_med_change_kind", type_="check")
        b.create_check_constraint("ck_med_change_kind", f"kind IN ({KINDS})")


def downgrade() -> None:
    op.execute("DELETE FROM med_change WHERE kind = 'note'")
    with op.batch_alter_table("med_change") as b:
        b.drop_constraint("ck_med_change_kind", type_="check")
        b.create_check_constraint("ck_med_change_kind", f"kind IN ({OLD_KINDS})")
        for c in ("per_day", "amount", "note"):
            b.drop_column(c)
    with op.batch_alter_table("medication") as b:
        b.drop_column("memo")
