"""오류 접수 방(명세 v4.122, 데이터 사전 v4.55): 글마다 폰 정보 · 붙인 문서.

- support_message: app_ver · web_ver · model · os(글을 보낸 때의 폰. 이미 있는 글은 빈 값).
- support_attachment: message_id(어느 글에 붙었나) · name(문서 이름, 암호화) · purged_at(보관 기간이 지나 지운 때),
  mime을 100자로 넓힘(워드 · 엑셀 종류 이름이 김).
더하기만 한다. 이미 있는 줄은 바꾸지 않고, message_id가 빈 옛 사진은 전처럼 문의와 함께 1년 뒤에 지운다.
폰 DB와 APK는 그대로.

Revision ID: 0083
Revises: 0082
"""

import sqlalchemy as sa
from alembic import op

revision = "0083"
down_revision = "0082"
branch_labels = None
depends_on = None

_PHONE = (("app_ver", 40), ("web_ver", 40), ("model", 60), ("os", 40))


def upgrade() -> None:
    with op.batch_alter_table("support_message") as b:
        for name, size in _PHONE:
            b.add_column(sa.Column(name, sa.String(size), nullable=True))
    with op.batch_alter_table("support_attachment") as b:
        b.alter_column("mime", existing_type=sa.String(20), type_=sa.String(100), existing_nullable=False)
        b.add_column(sa.Column("message_id", sa.Uuid(as_uuid=False), nullable=True))
        b.add_column(sa.Column("name", sa.LargeBinary(), nullable=True))
        b.add_column(sa.Column("purged_at", sa.DateTime(timezone=True), nullable=True))
        b.create_foreign_key("fk_support_attachment_message_id", "support_message", ["message_id"], ["id"])


def downgrade() -> None:
    # mime은 100자인 채로 둔다: 문서 종류가 든 줄이 있으면 20자로 줄일 수 없다
    with op.batch_alter_table("support_attachment") as b:
        b.drop_constraint("fk_support_attachment_message_id", type_="foreignkey")
        for name in ("purged_at", "name", "message_id"):
            b.drop_column(name)
    with op.batch_alter_table("support_message") as b:
        for name, _ in reversed(_PHONE):
            b.drop_column(name)
