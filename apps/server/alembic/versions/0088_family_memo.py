"""환자 방 가족 메모(요구사항 v4.42 FR-SHR-025, 명세 v4.160, 데이터 사전 v4.59).

더하기만 한다: 새 표 4. 지금 있는 표와 줄은 고치지 않는다(폰 DB 사본 없음).
네 표의 person_id는 모두 방 주인인 환자다. 글은 환자 열쇠로 암호화해, 쓴 가족이 탈퇴해도 환자 방에 남는다.

downgrade는 새 표에 아무 줄도 없을 때만 지운다.

Revision ID: 0088
Revises: 0087
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0088"
down_revision: str | None = "0087"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TS = sa.DateTime(timezone=True)
_UID = sa.Uuid(as_uuid=False)
_NEW = ("family_memo", "family_memo_comment", "family_memo_like", "family_memo_read")
_BYPASS = "coalesce(current_setting('dana.bypass', true), '') = 'on'"
_IDS = "string_to_array(coalesce(current_setting('dana.person_ids', true), ''), ',')::uuid[]"


def _fk(name: str, target: str, *, nullable: bool = False, pk: bool = False) -> sa.Column:
    return sa.Column(name, _UID, sa.ForeignKey(f"{target}.id"), nullable=nullable, primary_key=pk)


def _table(name: str, *cols: sa.schema.SchemaItem) -> None:
    op.create_table(
        name,
        *cols,
        sa.Column("created_at", _TS, nullable=False),
        sa.Column("created_by", _UID, nullable=True),
        sa.Column("updated_at", _TS, nullable=False),
        sa.Column("updated_by", _UID, nullable=True),
    )


def upgrade() -> None:
    _table(
        "family_memo",
        sa.Column("id", _UID, primary_key=True),
        _fk("person_id", "person"),
        _fk("writer_id", "person"),
        sa.Column("topic", sa.String(10), nullable=False),
        sa.Column("title", sa.LargeBinary(), nullable=True),
        sa.Column("body", sa.LargeBinary(), nullable=True),
        sa.Column("edited_at", _TS, nullable=True),
        sa.Column("deleted_at", _TS, nullable=True),
        sa.CheckConstraint("topic IN ('visit', 'food', 'side', 'life', 'etc')", name="ck_family_memo_topic"),
    )
    _table(
        "family_memo_comment",
        sa.Column("id", _UID, primary_key=True),
        _fk("memo_id", "family_memo"),
        _fk("person_id", "person"),
        _fk("writer_id", "person"),
        _fk("parent_id", "family_memo_comment", nullable=True),
        sa.Column("body", sa.LargeBinary(), nullable=True),
        sa.Column("deleted_at", _TS, nullable=True),
    )
    _table(
        "family_memo_like",
        _fk("comment_id", "family_memo_comment", pk=True),
        _fk("reader_id", "person", pk=True),
        _fk("person_id", "person"),
    )
    _table(
        "family_memo_read",
        _fk("person_id", "person", pk=True),
        _fk("reader_id", "person", pk=True),
        sa.Column("read_at", _TS, nullable=False),
    )
    op.create_index("ix_family_memo_person", "family_memo", ["person_id", "created_at"])
    op.create_index("ix_family_memo_comment_memo", "family_memo_comment", ["memo_id", "created_at"])
    op.create_index("ix_family_memo_comment_person", "family_memo_comment", ["person_id"])
    op.create_index("ix_family_memo_like_person", "family_memo_like", ["person_id"])
    if op.get_bind().dialect.name == "postgresql":
        for name in _NEW:
            op.execute(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {name} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY p_{name} ON {name} USING ({_BYPASS} OR person_id = ANY ({_IDS}))")


def downgrade() -> None:
    bind = op.get_bind()
    for name in _NEW:
        if bind.execute(sa.select(sa.literal(1)).select_from(sa.table(name)).limit(1)).first() is not None:
            raise RuntimeError(f"0088 내리기 멈춤: 이미 쓰인 줄이 있음 ({name})")
    for name in reversed(_NEW):
        op.drop_table(name)
