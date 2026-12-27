"""오늘의 질문 처음 목록 넣기(COM-3 내보내기, 희성님 12/28 07:46 승인).

줄만 더한다(표 · 칸 그대로). 모임 스위치가 꺼져 있어 사용자에게는 보이지 않고, 같은 글이 있으면 더하지 않는다.
내리기는 여기서 넣은 글 그대로이고 아직 묻지 않은 줄만 지운다.

Revision ID: 0077
Revises: 0076
"""

import uuid
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

from dana.community.first_questions import QUESTIONS

revision = "0077"
down_revision = "0076"
branch_labels = None
depends_on = None

_T = sa.table(
    "cm_question",
    sa.column("id", sa.Uuid(as_uuid=False)),
    sa.column("body", sa.Text),
    sa.column("age_band", sa.String),
    sa.column("ord", sa.SmallInteger),
    sa.column("asked_date", sa.Date),
    sa.column("published", sa.Boolean),
    sa.column("created_at", sa.DateTime(timezone=True)),
    sa.column("updated_at", sa.DateTime(timezone=True)),
)


def upgrade() -> None:
    now = datetime.now(UTC)
    have = {(r.age_band, r.body) for r in op.get_bind().execute(sa.select(_T.c.age_band, _T.c.body))}
    rows = [
        {
            "id": str(uuid.uuid4()),
            "body": text,
            "age_band": band,
            "ord": i,
            "published": True,
            "created_at": now,
            "updated_at": now,
        }
        for band, texts in QUESTIONS.items()
        for i, text in enumerate(texts)
        if (band, text) not in have
    ]
    if rows:
        op.bulk_insert(_T, rows)


def downgrade() -> None:
    for band, texts in QUESTIONS.items():
        mine = (_T.c.age_band == band, _T.c.body.in_(texts), _T.c.asked_date.is_(None))
        op.get_bind().execute(sa.delete(_T).where(*mine))
