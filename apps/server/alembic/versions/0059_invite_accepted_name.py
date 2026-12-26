"""카카오톡 링크 초대: 받은 사람이 적은 이름(명세 v4.54 · 데이터 사전 v4.26).

더하기만(실사용 중 — 기존 표 · 줄 · 칸 값은 바꾸지 않는다, 이관 없음, 폰 DB 영향 없음):
- invite.accepted_name: 링크 · 코드 초대를 수락하며 적은 이름(환자 봉투 키로 암호화).
  보낸 쪽이 마지막 확인(ACK)에서 이 이름을 보고 누른다. 확인 · 거절 · 취소하면 비운다.

내리기(downgrade)는 새 칸이 비어 있을 때만 한다(실사용 데이터 보호).

Revision ID: 0059
Revises: 0058
"""

import sqlalchemy as sa
from alembic import op

revision = "0059"
down_revision = "0058"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("invite") as b:
        b.add_column(sa.Column("accepted_name", sa.LargeBinary(), nullable=True))


def downgrade() -> None:
    sql = "SELECT 1 FROM invite WHERE accepted_name IS NOT NULL LIMIT 1"
    if op.get_bind().execute(sa.text(sql)).first() is not None:
        raise RuntimeError(f"0059 내리기 멈춤: 이미 쓰인 줄이 있음 ({sql})")
    with op.batch_alter_table("invite") as b:
        b.drop_column("accepted_name")
