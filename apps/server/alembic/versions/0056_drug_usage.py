"""허가 상세 용법용량 표(drug_usage) — 처방 약 읽기 1일 1회 약 복용 시간(12/25 희성님 '허가 상세 받아 용법 칸 추가').

식약처 의약품 제품 허가 상세(DrugPrdtPrmsnInfoService08/getDrugPrdtPrmsnDtlInq08)를 하루 배치(usage 원천)가 채운다.
공개 자료라 행 수준 보안 · 암호화 없음. 표 추가만(실사용 시험 중 — 기존 표 · 데이터 변경 없음), 서버 전용 · 폰 DB · APK 영향 없음.
새 표는 공통 4열(0048).

Revision ID: 0056
Revises: 0055
"""

import sqlalchemy as sa
from alembic import op

revision = "0056"
down_revision = "0055"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "drug_usage",
        sa.Column("item_seq", sa.String(20), primary_key=True),
        sa.Column("item_name", sa.Text(), nullable=False),
        sa.Column("name_key", sa.Text(), nullable=False),
        sa.Column("ud_text", sa.Text(), nullable=True),
        sa.Column("cancel_name", sa.String(20), nullable=True),
        sa.Column("seen_run", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("created_by", sa.Uuid(as_uuid=False), nullable=True),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), nullable=True),
    )
    op.create_index("ix_drug_usage_name_key", "drug_usage", ["name_key"])


def downgrade() -> None:
    op.drop_index("ix_drug_usage_name_key", table_name="drug_usage")
    op.drop_table("drug_usage")
