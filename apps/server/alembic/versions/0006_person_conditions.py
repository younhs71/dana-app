"""사람의 병 이름·처음 진단받은 해(B5 OP7·OP8, 12/5 팀장: 서버에 암호화해 저장).

값은 앱 단 암호문(bytea, 보안설계서 4장 E 열). 내용은 [{"name": "...", "year": 2025}] JSON 글자.

Revision ID: 0006
Revises: 0005
"""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("person") as b:
        b.add_column(sa.Column("conditions", sa.LargeBinary(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("person") as b:
        b.drop_column("conditions")
