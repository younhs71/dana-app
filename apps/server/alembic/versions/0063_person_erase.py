"""앱/프로필 초기화 · 오래 안 쓴 기록(명세 v4.82 · FR-PLT-021~023, 희성님 12/26 22:55).

더하기만(실사용 중 — 기존 표 · 줄 · 칸 값은 바꾸지 않는다, 이관 없음, 폰 DB 영향 없음):
- 새 표 person_erase(서버 전용): 지운 사람마다 한 줄. 언제 · 어느 폰 · 방법 · 완전히 지울 때 · 지운 때
- 새 표 person_idle(서버 전용): 오래 안 써서 알리는 중인 환자마다 한 줄(누가 열면 줄을 지움)
- 새 칸 device.last_open_at: 사람이 앱을 연 때(last_seen_at은 푸시로 깨어나도 바뀜). 비어 있으면 last_seen_at을 본다

내리기(downgrade)는 새 표 · 새 칸이 비어 있을 때만 한다(실사용 데이터 보호).

Revision ID: 0063
Revises: 0062
"""

import sqlalchemy as sa
from alembic import op

revision = "0063"
down_revision = "0062"
branch_labels = None
depends_on = None


def _uuid(name: str, *args: object, nullable: bool = True) -> sa.Column:
    return sa.Column(name, sa.Uuid(as_uuid=False), *args, nullable=nullable)


def _ts(name: str, nullable: bool = True) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def _common() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        _uuid("created_by"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        _uuid("updated_by"),
    ]


def upgrade() -> None:
    op.create_table(
        "person_erase",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        _uuid("person_id", sa.ForeignKey("person.id", name="fk_person_erase_person"), nullable=False),
        _uuid("device_id", sa.ForeignKey("device.id", name="fk_person_erase_device")),
        sa.Column("method", sa.String(20), nullable=False),
        _ts("erased_at", nullable=False),
        _ts("purge_after", nullable=False),
        _ts("purged_at"),
        *_common(),
        sa.UniqueConstraint("person_id", name="uq_person_erase_person_id"),
        sa.CheckConstraint("method IN ('self', 'guardian', 'idle')", name="ck_person_erase_method"),
    )
    op.create_index("ix_person_erase_erased_at", "person_erase", ["erased_at"])
    op.create_table(
        "person_idle",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        _uuid("person_id", sa.ForeignKey("person.id", name="fk_person_idle_person"), nullable=False),
        _ts("first_at", nullable=False),
        sa.Column("first_seq", sa.BigInteger(), nullable=False),
        _ts("first_reached_at"),
        _ts("second_at"),
        sa.Column("second_seq", sa.BigInteger(), nullable=True),
        _ts("second_reached_at"),
        _ts("last_ping_at"),
        *_common(),
        sa.UniqueConstraint("person_id", name="uq_person_idle_person_id"),
    )
    op.add_column("device", _ts("last_open_at"))


def downgrade() -> None:
    for sql in (
        "SELECT 1 FROM person_erase LIMIT 1",
        "SELECT 1 FROM person_idle LIMIT 1",
        "SELECT 1 FROM device WHERE last_open_at IS NOT NULL LIMIT 1",
    ):
        if op.get_bind().execute(sa.text(sql)).first() is not None:
            raise RuntimeError(f"0063 내리기 멈춤: 이미 쓰인 줄이 있음 ({sql})")
    op.drop_column("device", "last_open_at")
    op.drop_table("person_idle")
    op.drop_index("ix_person_erase_erased_at", table_name="person_erase")
    op.drop_table("person_erase")
