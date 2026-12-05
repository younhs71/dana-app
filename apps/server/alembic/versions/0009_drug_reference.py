"""약 목록(공공데이터 · 식약처) 참고 표: 제품 허가(drug_item) · 낱알식별(drug_pill) · e약은요(drug_easy) · 배치 진행(drug_sync).

사람 기록이 아니라 공개 자료라 행 수준 보안·암호화 없음. 폰으로 동기화하지 않고 서버 배치가 하루 한 번 채운다.
사용자 요청은 이 표에서만 답한다(팀장 12/5: 일일 배치 → DB 응답 원칙).

Revision ID: 0009
Revises: 0008
"""

import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "drug_item",
        sa.Column("item_seq", sa.String(), primary_key=True),
        sa.Column("item_name", sa.Text(), nullable=False),
        sa.Column("name_key", sa.Text(), nullable=False),
        sa.Column("chosung", sa.Text(), nullable=False),
        sa.Column("entp_name", sa.Text()),
        sa.Column("etc_otc", sa.String()),
        sa.Column("edi_code", sa.Text()),
        sa.Column("image_url", sa.Text()),
        sa.Column("canceled", sa.Boolean(), nullable=False),
        sa.Column("seen_run", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_drug_item_chosung", "drug_item", ["chosung"])
    op.create_index("ix_drug_item_name_key", "drug_item", ["name_key"])
    op.create_table(
        "drug_pill",
        sa.Column("item_seq", sa.String(), primary_key=True),
        sa.Column("item_name", sa.Text(), nullable=False),
        sa.Column("entp_name", sa.Text()),
        sa.Column("image_url", sa.Text()),
        sa.Column("print_front", sa.Text()),
        sa.Column("print_back", sa.Text()),
        sa.Column("print_key", sa.Text(), nullable=False),
        sa.Column("shape", sa.String()),
        sa.Column("color1", sa.String()),
        sa.Column("color2", sa.String()),
        sa.Column("line_front", sa.String()),
        sa.Column("line_back", sa.String()),
        sa.Column("form_name", sa.String()),
        sa.Column("seen_run", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "drug_easy",
        sa.Column("item_seq", sa.String(), primary_key=True),
        sa.Column("item_name", sa.Text(), nullable=False),
        sa.Column("efcy", sa.Text()),
        sa.Column("use_method", sa.Text()),
        sa.Column("atpn_warn", sa.Text()),
        sa.Column("atpn", sa.Text()),
        sa.Column("intrc", sa.Text()),
        sa.Column("se", sa.Text()),
        sa.Column("deposit", sa.Text()),
        sa.Column("image_url", sa.Text()),
        sa.Column("seen_run", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "drug_sync",
        sa.Column("source", sa.String(), primary_key=True),
        sa.Column("run", sa.Integer(), nullable=False),
        sa.Column("page", sa.Integer(), nullable=False),
        sa.Column("total", sa.Integer()),
        sa.Column("rows", sa.Integer(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True)),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        sa.Column("last_error", sa.Text()),
        sa.Column("last_error_at", sa.DateTime(timezone=True)),
    )


def downgrade() -> None:
    for name in ("drug_sync", "drug_easy", "drug_pill", "drug_item"):
        op.drop_table(name)
