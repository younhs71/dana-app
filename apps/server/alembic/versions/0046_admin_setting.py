"""관리자 웹 A6(계획서 v4.0 A6 · 결정 12/13 19:29 '크레딧 잔액 입력은 A6 설정 화면에서'): 운영 값 표.

- admin_setting: 관리자 웹에서 바꾸는 운영 값 한 줄(키 · 값 · 바꾼 관리자 · 때). 지금은 cost_credit('금액@기준일') 하나.
  서버 설정값 DANA_COST_CREDIT는 이 표에 값이 없을 때만 예비로 쓴다. 바꿀 때마다 admin_audit에도 남는다.
- error_tally는 칸 변경 없음: code에 HTTP 상태(500)뿐 아니라 업무 오류 코드(FAM0004 등 4xx)도 들어간다(⑫ 7일 건수).
번호: 같이 도는 A5(0041)와 겹치지 않게 0046(착수 때 main 0040 + 6). 앞 묶음이 먼저 병합되면 down_revision을 그 다음으로 잇는다.

Revision ID: 0046
Revises: 0040
"""

import sqlalchemy as sa
from alembic import op

revision = "0046"
down_revision = "0040"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "admin_setting",
        sa.Column("key", sa.String(40), primary_key=True),
        sa.Column("value", sa.Text(), nullable=False),
        sa.Column(
            "updated_by",
            sa.Uuid(as_uuid=False),
            sa.ForeignKey("admin_user.id", name="fk_admin_setting_updated_by"),
            nullable=True,
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("admin_setting")
