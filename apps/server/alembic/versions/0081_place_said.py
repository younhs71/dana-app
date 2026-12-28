"""아픈 곳 말의 '비슷한 말'에 말하는 대로 적은 말 더하기(D-1226-83: '저려'로 손 저림을 못 찾던 것).

place_word.find_words 뒤에 없는 말만 붙인다. 표 · 칸 · 다른 값은 그대로이고 사용자 자료는 보지 않는다.
관리자 웹에서 고친 말도 남기고, 새 서버는 0072가 이미 넣어 바뀔 것이 없다.
내리기는 더한 말을 그대로 둔다(찾기에만 쓰는 말이라 남아도 해가 없고, 그 뒤 운영자가 고친 것과 가릴 수 없다).

Revision ID: 0081
Revises: 0080
"""

from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from dana.place_first import SAID

revision = "0081"
down_revision = "0080"
branch_labels = None
depends_on = None

_T = sa.table(
    "place_word",
    sa.column("code", sa.String),
    sa.column("find_words", sa.JSON().with_variant(postgresql.JSONB(), "postgresql")),
    sa.column("updated_at", sa.DateTime(timezone=True)),
)


def upgrade() -> None:
    db = op.get_bind()
    now = datetime.now(UTC)
    for r in db.execute(sa.select(_T.c.code, _T.c.find_words)).all():
        have = list(r.find_words or [])
        more = [w for w in SAID.get(r.code, ()) if w not in have]
        if more:
            db.execute(sa.update(_T).where(_T.c.code == r.code).values(find_words=[*have, *more], updated_at=now))


def downgrade() -> None:
    pass
