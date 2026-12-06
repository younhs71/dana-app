"""I-024: ④ 공유 동의를 초대(보호자 폰)마다 따로 받는다 — consent.kind에 share_guardian.

Revision ID: 0015
Revises: 0014
"""

from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("consent") as b:
        b.drop_constraint("ck_consent_kind", type_="check")
        b.create_check_constraint(
            "ck_consent_kind", "kind IN ('share', 'sensitive', 'overseas', 'legal_rep', 'share_guardian')"
        )


def downgrade() -> None:
    op.execute("DELETE FROM consent WHERE kind = 'share_guardian'")
    with op.batch_alter_table("consent") as b:
        b.drop_constraint("ck_consent_kind", type_="check")
        b.create_check_constraint("ck_consent_kind", "kind IN ('share', 'sensitive', 'overseas', 'legal_rep')")
