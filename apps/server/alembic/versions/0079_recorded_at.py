"""아픈 곳을 적은 때(D-1226-73 · 명세 v4.114 · 데이터 사전 v4.52).

더하기만(실사용 중 — 기존 칸 값은 바꾸지 않는다): symptom_record.recorded_at = 폰에서 적은 때(폰 시계, 미래면 서버 시각).
created_at은 서버가 받은 때라 인터넷 없이 적은 기록의 다시 여쭤보기(30분 · 1시간)가 늦게 셌다.
기존 줄은 적은 때를 알 수 없어 created_at으로 채운다. 폰 DB에도 생기므로 새 APK부터 폰 알람이 쓴다.

Revision ID: 0079
Revises: 0078
"""

import sqlalchemy as sa
from alembic import op

revision = "0079"
down_revision = "0078"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        # 가족 표의 RLS를 넘어 기존 줄을 채운다(이 마이그레이션 안에서만)
        op.execute("SELECT set_config('dana.bypass', 'on', true)")
    op.add_column("symptom_record", sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=True))
    op.execute("UPDATE symptom_record SET recorded_at = created_at")


def downgrade() -> None:
    op.drop_column("symptom_record", "recorded_at")
