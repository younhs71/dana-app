"""시나리오 SC15 약 끝나는 날 안내(B5 ME1·MA6: 3일 전·하루 전·당일). 0004와 같은 방식.

Revision ID: 0005
Revises: 0004
"""

import uuid
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

CODE = "SC15"


def upgrade() -> None:
    now = datetime.now(UTC)
    t = sa.table(
        "scenario_def",
        sa.column("id", sa.Uuid(as_uuid=False)),
        sa.column("version", sa.Integer),
        sa.column("seq", sa.BigInteger),
        sa.column("created_at", sa.DateTime(timezone=True)),
        sa.column("updated_at", sa.DateTime(timezone=True)),
        sa.column("code", sa.Text),
        sa.column("priority", sa.SmallInteger),
        sa.column("target", sa.Text),
        sa.column("text_version", sa.Text),
        sa.column("text", sa.Text),
        sa.column("buttons", sa.JSON),
        sa.column("enabled", sa.Boolean),
        sa.column("bypass_quiet", sa.Boolean),
    )
    bind = op.get_bind()
    counter = sa.table("sync_counter", sa.column("id"), sa.column("value"))
    base = bind.execute(sa.select(counter.c.value).where(counter.c.id == 1)).scalar_one()
    op.bulk_insert(
        t,
        [
            {
                "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"dana/scenario/{CODE}")),
                "version": 1,
                "seq": base + 1,
                "created_at": now,
                "updated_at": now,
                "code": CODE,
                "priority": 4,  # 준비
                "target": "person",
                "text_version": "dana-0.1",
                "text": "{name} 약이 {when} 끝나요. 다음 약은 어떻게 할까요?",
                "buttons": ["새 약 넣기", "그만 먹어요", "알았어요"],
                "enabled": True,
                "bypass_quiet": False,
            }
        ],
    )
    bind.execute(counter.update().where(counter.c.id == 1).values(value=base + 1))


def downgrade() -> None:
    op.execute(f"DELETE FROM scenario_def WHERE code = '{CODE}'")  # noqa: S608 — 고정 코드
