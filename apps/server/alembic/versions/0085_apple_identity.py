"""Apple로 가입(API-IOS-03 · 명세 v4.137 · 데이터 사전 v4.57).

더하기만: account_identity.provider · invite.accepted_provider가 받는 값에 apple을 더한다(CHECK 다시 만듦).
있는 줄과 값은 바꾸지 않는다. 내리기는 apple 줄이 없을 때만 한다.

Revision ID: 0085
Revises: 0084
"""

import sqlalchemy as sa
from alembic import op

revision = "0085"
down_revision = "0084"
branch_labels = None
depends_on = None


def _allow(values: str) -> None:
    with op.batch_alter_table("account_identity") as b:
        b.drop_constraint("ck_account_identity_provider", type_="check")
        b.create_check_constraint("ck_account_identity_provider", f"provider IN ({values})")
    with op.batch_alter_table("invite") as b:
        b.drop_constraint("ck_invite_accepted_provider", type_="check")
        b.create_check_constraint(
            "ck_invite_accepted_provider", f"accepted_provider IS NULL OR accepted_provider IN ({values})"
        )


def upgrade() -> None:
    _allow("'google', 'kakao', 'apple'")


def downgrade() -> None:
    for sql in (
        "SELECT 1 FROM account_identity WHERE provider = 'apple' LIMIT 1",
        "SELECT 1 FROM invite WHERE accepted_provider = 'apple' LIMIT 1",
    ):
        if op.get_bind().execute(sa.text(sql)).first() is not None:
            raise RuntimeError(f"0085 내리기 멈춤: 이미 쓰인 줄이 있음 ({sql})")
    _allow("'google', 'kakao'")
