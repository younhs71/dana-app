"""경험 나눔과 운영팀 글(COM-4, 요구사항 v4.35 FR-COM-017 · 018 · 019, 데이터 사전 v4.49).

더하기만 한다: 새 표 6, support_ticket.cm_group_id. 지금 있는 줄은 고치지 않는다.

- cm_post · cm_comment: 글은 쓴 사람 열쇠로 암호화한다. 지우면 글 칸을 비우고 30일 뒤 줄을 지운다.
- cm_notice · cm_digest_item: 운영팀이 쓴 글이라 암호로 두지 않는다.
- 꼬리표(큰 묶음 · 환자/가족 · 켠 사람만 병 이름과 치료 상황)는 올릴 때의 값을 글에 적어 둔다.

downgrade는 새 표에 아무 줄도 없을 때만 지운다.

Revision ID: 0075
Revises: 0074
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0075"
down_revision: str | None = "0074"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TS = sa.DateTime(timezone=True)
_UID = sa.Uuid(as_uuid=False)
_NEW = ("cm_post", "cm_post_mark", "cm_comment", "cm_notice", "cm_digest_item", "cm_digest_post")
_PERSON = ("cm_post", "cm_post_mark", "cm_comment")
_BYPASS = "coalesce(current_setting('dana.bypass', true), '') = 'on'"
_IDS = "string_to_array(coalesce(current_setting('dana.person_ids', true), ''), ',')::uuid[]"
_TOPICS = ("med", "side", "visit", "life", "work", "care", "money", "mind")


def _id() -> sa.Column:
    return sa.Column("id", _UID, primary_key=True)


def _fk(name: str, target: str, *, nullable: bool = False, pk: bool = False) -> sa.Column:
    return sa.Column(name, _UID, sa.ForeignKey(f"{target}.id"), nullable=nullable, primary_key=pk)


def _text(name: str, size: int, *, nullable: bool = False) -> sa.Column:
    return sa.Column(name, sa.String(size), nullable=nullable)


def _blob(name: str) -> sa.Column:
    return sa.Column(name, sa.LargeBinary(), nullable=True)


def _when(name: str) -> sa.Column:
    return sa.Column(name, _TS, nullable=True)


def _in(table: str, column: str, *values: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(f"{column} IN ({', '.join(repr(v) for v in values)})", name=f"ck_{table}_{column}")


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
        "cm_post",
        _id(),
        _fk("board_id", "cm_board"),
        _fk("group_id", "cm_group"),
        _fk("person_id", "person"),
        _text("topic", 10),
        _text("role", 10),
        _text("audience", 10),
        _blob("title"),
        _blob("situation"),
        _blob("tried"),
        _blob("outcome"),
        _blob("again"),
        _blob("shown_condition"),
        _blob("shown_stage"),
        sa.Column("picked_ord", sa.SmallInteger(), nullable=True),
        _when("folded_at"),
        _when("deleted_at"),
        _in("cm_post", "topic", *_TOPICS),
        _in("cm_post", "role", "patient", "family"),
        _in("cm_post", "audience", "all", "patient"),
    )
    _table(
        "cm_post_mark",
        _fk("post_id", "cm_post", pk=True),
        _fk("person_id", "person", pk=True),
        sa.Column("code", sa.String(10), primary_key=True),
        _in("cm_post_mark", "code", "helped", "tried"),
    )
    _table(
        "cm_comment",
        _id(),
        _fk("post_id", "cm_post"),
        _fk("parent_id", "cm_comment", nullable=True),
        _fk("person_id", "person"),
        _blob("body"),
        _when("folded_at"),
        _when("deleted_at"),
    )
    _table(
        "cm_notice",
        _id(),
        _text("scope", 10),
        sa.Column("scope_id", _UID, nullable=True),
        _text("place", 10),
        _text("topic", 10, nullable=True),
        _text("title", 80),
        sa.Column("body", sa.Text(), nullable=False),
        _text("source", 80, nullable=True),
        sa.Column("checked_date", sa.Date(), nullable=True),
        _text("link_url", 500, nullable=True),
        sa.Column("pinned", sa.Boolean(), nullable=False),
        _when("published_at"),
        _when("withdrawn_at"),
        _in("cm_notice", "scope", "group", "board", "all"),
        _in("cm_notice", "place", "room", "share", "digest", "guide", "rule"),
        _in("cm_notice", "topic", *_TOPICS),
    )
    _table(
        "cm_digest_item",
        _id(),
        _fk("notice_id", "cm_notice"),
        sa.Column("ord", sa.SmallInteger(), nullable=False),
        _text("title", 80),
        sa.Column("body", sa.Text(), nullable=False),
    )
    _table("cm_digest_post", _fk("item_id", "cm_digest_item", pk=True), _fk("post_id", "cm_post", pk=True))
    op.create_index("ix_cm_post_board", "cm_post", ["board_id", "created_at"])
    op.create_index("ix_cm_post_person", "cm_post", ["person_id"])
    op.create_index("ix_cm_comment_post", "cm_comment", ["post_id", "created_at"])
    op.create_index("ix_cm_comment_person", "cm_comment", ["person_id"])
    op.create_index("ix_cm_notice_place", "cm_notice", ["place", "published_at"])
    with op.batch_alter_table("support_ticket") as t:
        t.add_column(sa.Column("cm_group_id", _UID, nullable=True))
        t.create_foreign_key("fk_support_ticket_cm_group_id", "cm_group", ["cm_group_id"], ["id"])
    if op.get_bind().dialect.name == "postgresql":
        for name in _PERSON:
            op.execute(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {name} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY p_{name} ON {name} USING ({_BYPASS} OR person_id = ANY ({_IDS}))")


def downgrade() -> None:
    bind = op.get_bind()
    for name in _NEW:
        if bind.execute(sa.select(sa.literal(1)).select_from(sa.table(name)).limit(1)).first() is not None:
            raise RuntimeError(f"0075 내리기 멈춤: 이미 쓰인 줄이 있음 ({name})")
    with op.batch_alter_table("support_ticket") as t:
        t.drop_constraint("fk_support_ticket_cm_group_id", type_="foreignkey")
        t.drop_column("cm_group_id")
    for name in reversed(_NEW):
        op.drop_table(name)
