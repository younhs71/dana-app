"""모임 알림과 자동 점검 보고(COM-6, 요구사항 v4.35 FR-COM-022 · 023, 데이터 사전 v4.51).

더하기만 한다: 새 표 2. 지금 있는 줄은 고치지 않는다.

- cm_push: 보낼(보낸) 모임 알림 한 줄. 종류와 가리키는 번호만 있고 말 · 이름 · 모임 이름은 없다.
- cm_check: 자동 점검 보고. 이름과 말 원문 없이 간추린 글과 살펴볼 말 번호만. 자동 점검은 닫아 둔다(cm_autocheck 0).

downgrade는 새 표에 아무 줄도 없을 때만 지운다.

Revision ID: 0078
Revises: 0077
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0078"
down_revision: str | None = "0077"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TS = sa.DateTime(timezone=True)
_UID = sa.Uuid(as_uuid=False)
_NEW = ("cm_push", "cm_check")
_KINDS = ("talk", "reply", "comment", "open", "seat", "held", "lived", "peer")
_BYPASS = "coalesce(current_setting('dana.bypass', true), '') = 'on'"
_IDS = "string_to_array(coalesce(current_setting('dana.person_ids', true), ''), ',')::uuid[]"


def _audit() -> list[sa.Column]:
    return [
        sa.Column("created_at", _TS, nullable=False),
        sa.Column("created_by", _UID, nullable=True),
        sa.Column("updated_at", _TS, nullable=False),
        sa.Column("updated_by", _UID, nullable=True),
    ]


def upgrade() -> None:
    op.create_table(
        "cm_push",
        sa.Column("id", _UID, primary_key=True),
        sa.Column("person_id", _UID, sa.ForeignKey("person.id"), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("group_id", _UID, sa.ForeignKey("cm_group.id"), nullable=False),
        sa.Column("ref_id", _UID, nullable=True),
        sa.Column("due_at", _TS, nullable=False),
        sa.Column("sent_at", _TS, nullable=True),
        *_audit(),
        sa.CheckConstraint(f"kind IN ({', '.join(repr(k) for k in _KINDS)})", name="ck_cm_push_kind"),
    )
    op.create_index("ix_cm_push_person", "cm_push", ["person_id", "kind", "sent_at"])
    # 보호자마다 청소년 한 사람에 한 번만
    op.create_index(
        "uq_cm_push_peer",
        "cm_push",
        ["person_id", "ref_id"],
        unique=True,
        postgresql_where=sa.text("kind = 'peer'"),
        sqlite_where=sa.text("kind = 'peer'"),
    )
    op.create_table(
        "cm_check",
        sa.Column("id", _UID, primary_key=True),
        sa.Column("room_id", _UID, sa.ForeignKey("cm_room.id"), nullable=False),
        sa.Column("from_at", _TS, nullable=False),
        sa.Column("to_at", _TS, nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("worry", sa.JSON(), nullable=False),
        sa.Column("handled_at", _TS, nullable=True),
        *_audit(),
    )
    op.create_index("ix_cm_check_room", "cm_check", ["room_id", "to_at"])
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE cm_push ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE cm_push FORCE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY p_cm_push ON cm_push USING ({_BYPASS} OR person_id = ANY ({_IDS}))")


def downgrade() -> None:
    bind = op.get_bind()
    for name in _NEW:
        if bind.execute(sa.select(sa.literal(1)).select_from(sa.table(name)).limit(1)).first() is not None:
            raise RuntimeError(f"0078 내리기 멈춤: 이미 쓰인 줄이 있음 ({name})")
    for name in reversed(_NEW):
        op.drop_table(name)
