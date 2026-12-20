"""관리자 ⑪ 코드 · 설정값 한글 메타 · 등록 · 수정 · 숨기기(희성님 12/20 10:55 카드 '앱 값은 잠그고 예약 등록').

- code_meta: 공통 코드 한글 메타(grp '표.칸' · code 값, code '' = 그룹). 관리자가 등록한 '예약' 값도 여기.
  지우지 않고 enabled = false로 숨긴다(예약 값만). 줄이 없으면 서버 기본값(code_meta.py)을 보여 준다.
- setting_meta: 설정값 한글 메타(key = 설정 줄). 서버 숫자 값은 기존 admin_setting에 둔다(invite_link_days 등).
표 추가만(실사용 시험 중 — 기존 표 · 데이터 변경 없음), 서버 전용 · 폰 DB · APK 영향 없음. 새 표는 공통 4열(0048).

Revision ID: 0055
Revises: 0054
"""

import sqlalchemy as sa
from alembic import op

revision = "0055"
down_revision = "0054"
branch_labels = None
depends_on = None


def _four() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("created_by", sa.Uuid(as_uuid=False), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), nullable=True),
    ]


def upgrade() -> None:
    op.create_table(
        "code_meta",
        sa.Column("grp", sa.String(60), primary_key=True),
        sa.Column("code", sa.String(40), primary_key=True),
        sa.Column("name_ko", sa.String(40), nullable=False),
        sa.Column("description", sa.String(200), nullable=False, server_default=""),
        sa.Column("used_in", sa.String(200), nullable=False, server_default=""),
        sa.Column("sort_no", sa.Integer(), nullable=True),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        *_four(),
    )
    op.create_table(
        "setting_meta",
        sa.Column("key", sa.String(40), primary_key=True),
        sa.Column("name_ko", sa.String(40), nullable=False),
        sa.Column("description", sa.String(200), nullable=False, server_default=""),
        sa.Column("used_in", sa.String(200), nullable=False, server_default=""),
        *_four(),
    )


def downgrade() -> None:
    op.drop_table("setting_meta")
    op.drop_table("code_meta")
