"""I-019: 약 바뀐 이력(med_change)에 '시각 바뀜'(time).

Revision ID: 0012
Revises: 0011
"""

from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("med_change") as b:
        b.drop_constraint("ck_med_change_kind", type_="check")
        b.create_check_constraint("ck_med_change_kind", "kind IN ('start', 'end', 'dose', 'new_bundle', 'time')")


def downgrade() -> None:
    op.execute("DELETE FROM med_change WHERE kind = 'time'")
    with op.batch_alter_table("med_change") as b:
        b.drop_constraint("ck_med_change_kind", type_="check")
        b.create_check_constraint("ck_med_change_kind", "kind IN ('start', 'end', 'dose', 'new_bundle')")
