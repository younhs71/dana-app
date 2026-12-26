"""O03r '이전 폰' 줄에 보일 폰 기종(D-1226-26 · B4 v4.35 O03r · 명세 6126행).

더하기만(실사용 중 — 기존 줄 · 칸 값은 바꾸지 않는다, 이관 없음, 폰 DB 영향 없음):
- device.phone_model: 앱이 이미 보내는 User-Agent의 기종 코드('SM-S901N'). 사람이 지은 폰 이름은 받지 않는다.
  비어 있으면(이 판 배포 뒤 접속한 적 없는 폰) 화면은 줄을 숨긴다.

Revision ID: 0062
Revises: 0061
"""

import sqlalchemy as sa
from alembic import op

revision = "0062"
down_revision = "0061"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("device", sa.Column("phone_model", sa.String(40), nullable=True))


def downgrade() -> None:
    # 폰이 다음에 접속하면 다시 채워지는 값이라 지워도 잃는 기록이 없다
    op.drop_column("device", "phone_model")
