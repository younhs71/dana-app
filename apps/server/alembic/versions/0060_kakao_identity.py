"""카카오로 가입(요구사항 FR-PLT-020 · 명세 v4.56 · 데이터 사전 v4.27).

더하기만(실사용 중 — 기존 표 · 줄 · 칸 값은 바꾸지 않는다, 이관 없음, 폰 DB 영향 없음):
- account_identity.provider에 kakao 값(CHECK 다시 만듦).
- invite.accepted_provider: 초대를 수락할 때 확인한 계정의 제공자(google · kakao). 비면 google(0058 때 줄).

내리기(downgrade)는 kakao 줄이 없을 때만 한다(실사용 데이터 보호).

Revision ID: 0060
Revises: 0059
"""

import sqlalchemy as sa
from alembic import op

revision = "0060"
down_revision = "0059"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("account_identity") as b:
        b.drop_constraint("ck_account_identity_provider", type_="check")
        b.create_check_constraint("ck_account_identity_provider", "provider IN ('google', 'kakao')")
    with op.batch_alter_table("invite") as b:
        b.add_column(sa.Column("accepted_provider", sa.Text(), nullable=True))
        b.create_check_constraint(
            "ck_invite_accepted_provider", "accepted_provider IS NULL OR accepted_provider IN ('google', 'kakao')"
        )


def downgrade() -> None:
    for sql in (
        "SELECT 1 FROM account_identity WHERE provider = 'kakao' LIMIT 1",
        "SELECT 1 FROM invite WHERE accepted_provider = 'kakao' LIMIT 1",
    ):
        if op.get_bind().execute(sa.text(sql)).first() is not None:
            raise RuntimeError(f"0060 내리기 멈춤: 이미 쓰인 줄이 있음 ({sql})")
    with op.batch_alter_table("invite") as b:
        b.drop_constraint("ck_invite_accepted_provider", type_="check")
        b.drop_column("accepted_provider")
    with op.batch_alter_table("account_identity") as b:
        b.drop_constraint("ck_account_identity_provider", type_="check")
        b.create_check_constraint("ck_account_identity_provider", "provider IN ('google')")
