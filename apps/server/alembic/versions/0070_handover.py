"""이전 폰 정리(WDR-1, 개발 계획서 v4.1 · 데이터 사전 v4.41 · FR-PLT-027).

더하기만(실사용 중 — 기존 표 · 줄 · 칸 값은 바꾸지 않는다, 이관 없음, 폰 DB 영향 없음):
- device.handover_done_at: 이어받아 풀린 폰이 안 보낸 기록을 마지막으로 다 올린 때(한 번 채워지면 더 받지 않음)
- event_trace.phone_model: 가입 · 불러오기 · 탈퇴 때의 폰 기종 코드

내리기(downgrade)는 handover_done_at이 비어 있을 때만 한다(다시 올릴 수 있게 되는 것을 막음).

Revision ID: 0070
Revises: 0069
"""

import sqlalchemy as sa
from alembic import op

revision = "0070"
down_revision = "0069"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("device", sa.Column("handover_done_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("event_trace", sa.Column("phone_model", sa.String(40), nullable=True))


def downgrade() -> None:
    done = sa.text("SELECT 1 FROM device WHERE handover_done_at IS NOT NULL LIMIT 1")
    if op.get_bind().execute(done).first() is not None:
        raise RuntimeError("0070 내리기 멈춤: 이미 마지막 올리기를 마친 폰이 있음")
    op.drop_column("event_trace", "phone_model")
    op.drop_column("device", "handover_done_at")
