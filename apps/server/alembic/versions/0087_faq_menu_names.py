"""자주 묻는 질문 답 2개의 메뉴 이름을 새 더보기(명세 v4.151)에 맞춤.

'더보기 › 가족 · 연결' → '더보기 › 가족(보호자) 연결'. 0086이 넣은 그대로인 줄(판 1, 초안 없음)만 고치고
판을 올린다. 관리자 웹에서 이미 손댄 글은 두고, 스키마는 바꾸지 않는다. 내리기는 글을 남긴다.

Revision ID: 0087
Revises: 0086
"""

from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision = "0087"
down_revision = "0086"
branch_labels = None
depends_on = None

OLD = "더보기 › 가족 · 연결 › "
NEW = "더보기 › 가족(보호자) 연결 › "


def upgrade() -> None:
    sql = sa.text(
        "UPDATE faq_item SET answer = REPLACE(answer, :old, :new), version = 2, updated_at = :now "
        "WHERE id IN ('base-family-invite', 'base-child-link') AND version = 1 AND draft_answer IS NULL"
    ).bindparams(sa.bindparam("now", type_=sa.DateTime(timezone=True)))
    op.execute(sql.bindparams(old=OLD, new=NEW, now=datetime.now(UTC)))


def downgrade() -> None:
    pass
