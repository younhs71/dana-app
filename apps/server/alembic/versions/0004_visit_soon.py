"""시나리오 SC14 진료 일주일 전(B5 X8 '알림: 일주일 전 카드'). 0003과 같은 방식으로 한 줄 더한다.

Revision ID: 0004
Revises: 0003
"""

import uuid
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

CODE = "SC14"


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
                "priority": 4,  # 준비·진료
                "target": "person",
                "text_version": "dana-0.1",
                "text": "{when} 진료가 있어요. 보여 줄 한 장을 미리 볼까요?",
                "buttons": ["볼게요", "나중에"],
                "enabled": True,
                "bypass_quiet": False,
            }
        ],
    )
    bind.execute(counter.update().where(counter.c.id == 1).values(value=base + 1))


def downgrade() -> None:
    op.execute(f"DELETE FROM scenario_def WHERE code = '{CODE}'")  # noqa: S608 — 고정 코드
