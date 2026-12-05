"""시나리오 SC16 필요할 때 약 2주 돌아보기(B5 MP5, FR-MED-010). 0005와 같은 방식.

함께 일어난 것만 보여 주고 원인은 판단하지 않는다. 문구에 약 이름·아픈 곳 이름을 넣지 않는다.

Revision ID: 0008
Revises: 0007
"""

import uuid
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None

CODE = "SC16"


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
                "priority": 5,  # 돌아보기
                "target": "person",
                "text_version": "dana-0.1",
                "text": "지난 2주에 필요할 때 약을 먹은 날 {days}번 중 {hit}번, 같은 날 아픈 곳 기록이 있어요. 함께 일어난 것만 보여 드려요. 원인인지는 의사·약사가 판단해요",
                "buttons": ["진료 한 장에 넣기", "괜찮아요"],
                "enabled": True,
                "bypass_quiet": False,
            }
        ],
    )
    bind.execute(counter.update().where(counter.c.id == 1).values(value=base + 1))


def downgrade() -> None:
    op.execute(f"DELETE FROM scenario_def WHERE code = '{CODE}'")  # noqa: S608 — 고정 코드
