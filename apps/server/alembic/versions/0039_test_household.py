"""관리자 웹 A2 대화 스튜디오(계획서 v4.0 SRV-ADM-05 · 결정 D-A3): 시험 가구 표.

- test_household: 시나리오를 '실제로 돌려 볼' 수 있는 가구. 가명 가구(household_alias) 하나에 한 줄, 시험 이름(T-01)만.
  사람 정보 · 기록 내용은 없다. 지정은 scripts/mark_test_household.py, 시험 가구 시드(seed_test_family)는 T-01을 스스로 붙인다.
번호: 같이 도는 A3(가족 · 기기)와 겹치지 않게 0039(착수 때 main 0034 + 5). 앞 묶음이 먼저 병합되면 down_revision을 그 다음으로 잇는다.

Revision ID: 0039
Revises: 0034
"""

import sqlalchemy as sa
from alembic import op

revision = "0039"
down_revision = "0034"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "test_household",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("label", sa.String(10), nullable=False),
        sa.Column("household_id", sa.Uuid(as_uuid=False), sa.ForeignKey("household_alias.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("label", name="uq_test_household_label"),
        sa.UniqueConstraint("household_id", name="uq_test_household_household_id"),
    )


def downgrade() -> None:
    op.drop_table("test_household")
