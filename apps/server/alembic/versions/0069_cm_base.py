"""같은 병 모임(커뮤니티) 바탕 표 13개(COM-1, 요구사항 v4.31 FR-COM-011~016 · 021 · 데이터 사전 v4.40).

더하기만(실사용 중 — 기존 표 · 줄 · 칸 값은 바꾸지 않는다, 이관 없음). 모두 서버 전용이라 폰 DB · APK 영향 없음:
- 병 목록 cm_cond_group · cm_condition · cm_condition_group · cm_condition_alias
- 모임 cm_board · cm_board_condition · cm_group · cm_room
- 사람 cm_profile · cm_member · cm_request · cm_consent(행 수준 보안)
- 거를 낱말 cm_word
누가 어떤 병인지 잇는 표는 만들지 않는다. 스위치 cm_open이 0인 동안 시험 가구 말고는 쓰지 않는다.

내리기(downgrade)는 새 표가 모두 비어 있을 때만 한다(실사용 데이터 보호).

Revision ID: 0069
Revises: 0068
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0069"
down_revision = "0068"
branch_labels = None
depends_on = None

_IDS = "string_to_array(coalesce(current_setting('dana.person_ids', true), ''), ',')::uuid[]"
_BYPASS = "coalesce(current_setting('dana.bypass', true), '') = 'on'"
_PERSON = ("cm_profile", "cm_member", "cm_request", "cm_consent")
# 만든 순서(내릴 때는 거꾸로)
_NEW = (
    "cm_cond_group",
    "cm_condition",
    "cm_condition_group",
    "cm_condition_alias",
    "cm_board",
    "cm_board_condition",
    "cm_group",
    "cm_room",
    *_PERSON,
    "cm_word",
)


def _id() -> sa.Column:
    return sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True)


def _fk(name: str, target: str, *, nullable: bool = False, pk: bool = False) -> sa.Column:
    return sa.Column(name, sa.Uuid(as_uuid=False), sa.ForeignKey(f"{target}.id"), nullable=nullable, primary_key=pk)


def _text(name: str, size: int, *, nullable: bool = False) -> sa.Column:
    return sa.Column(name, sa.String(size), nullable=nullable)


def _ts(name: str, *, nullable: bool = True) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def _enc(name: str, *, nullable: bool = True) -> sa.Column:
    return sa.Column(name, sa.LargeBinary(), nullable=nullable)


def _ord() -> sa.Column:
    return sa.Column("ord", sa.SmallInteger(), nullable=False, server_default="0")


def _bool(name: str, default: bool) -> sa.Column:
    return sa.Column(name, sa.Boolean(), nullable=False, server_default=sa.true() if default else sa.false())


def _in(table: str, column: str, *values: str) -> sa.CheckConstraint:
    words = ", ".join(f"'{v}'" for v in values)
    return sa.CheckConstraint(f"{column} IN ({words})", name=f"ck_{table}_{column}")


def _table(name: str, *items: sa.schema.SchemaItem) -> None:
    op.create_table(
        name,
        *(c for c in items if isinstance(c, sa.Column)),
        _ts("created_at", nullable=False),
        sa.Column("created_by", sa.Uuid(as_uuid=False), nullable=True),
        _ts("updated_at", nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), nullable=True),
        *(c for c in items if not isinstance(c, sa.Column)),
    )


def upgrade() -> None:
    _table(
        "cm_cond_group",
        _id(),
        _text("band", 10),
        _text("section", 10),
        _text("name", 40),
        _text("hint", 120, nullable=True),
        _text("ask", 10),
        _ord(),
        _bool("published", True),
        _in("cm_cond_group", "band", "kid", "adult", "elder"),
        _in("cm_cond_group", "section", "care", "body"),
        _in("cm_cond_group", "ask", "none", "care", "late"),
        sa.UniqueConstraint("band", "section", "name", name="uq_cm_cond_group_name"),
    )
    _table(
        "cm_condition",
        _id(),
        _text("name", 60),
        _bool("published", True),
        _fk("merged_into", "cm_condition", nullable=True),
        sa.UniqueConstraint("name", name="uq_cm_condition_name"),
    )
    _table(
        "cm_condition_group",
        _fk("condition_id", "cm_condition", pk=True),
        _fk("cond_group_id", "cm_cond_group", pk=True),
        _ord(),
    )
    _table(
        "cm_condition_alias",
        _id(),
        _fk("condition_id", "cm_condition"),
        _text("alias", 60),
        _text("alias_key", 60),
        sa.UniqueConstraint("condition_id", "alias_key", name="uq_cm_condition_alias_key"),
    )
    _table("cm_board", _id(), _text("name", 60), sa.UniqueConstraint("name", name="uq_cm_board_name"))
    _table(
        "cm_board_condition",
        _fk("board_id", "cm_board", pk=True),
        _fk("condition_id", "cm_condition", pk=True),
        _text("care", 10),
        _in("cm_board_condition", "care", "any", "active", "after"),
    )
    _table(
        "cm_group",
        _id(),
        _fk("board_id", "cm_board"),
        _text("kind", 10),
        _text("age_band", 10),
        _text("name", 80),
        _text("status", 10),
        _ts("opened_at"),
        _in("cm_group", "kind", "patient", "family", "peer"),
        _in("cm_group", "age_band", "adult", "teen", "kid"),
        _in("cm_group", "status", "ready", "open", "closed"),
        sa.UniqueConstraint("board_id", "kind", "age_band", name="uq_cm_group_kind"),
    )
    _table(
        "cm_room",
        _id(),
        _fk("group_id", "cm_group"),
        _ord(),
        _text("status", 10),
        sa.Column("active_max", sa.SmallInteger(), nullable=True),
        sa.Column("total_max", sa.SmallInteger(), nullable=True),
        _ts("paused_until"),
        _in("cm_room", "status", "open", "paused", "closed"),
        sa.UniqueConstraint("group_id", "ord", name="uq_cm_room_ord"),
    )
    _table(
        "cm_profile",
        _id(),
        _fk("person_id", "person"),
        _enc("nickname", nullable=False),
        _text("nickname_hash", 64),
        sa.Column("avatar", sa.JSON().with_variant(postgresql.JSONB(), "postgresql"), nullable=False),
        _enc("intro", nullable=False),
        _enc("shown_condition"),
        _enc("shown_stage"),
        _enc("shown_since"),
        _enc("shown_age"),
        _ts("renamed_at"),
        sa.UniqueConstraint("person_id", name="uq_cm_profile_person"),
        sa.UniqueConstraint("nickname_hash", name="uq_cm_profile_nickname"),
    )
    _table(
        "cm_member",
        _id(),
        _fk("group_id", "cm_group"),
        _fk("person_id", "person"),
        _text("role", 10),
        _text("status", 10),
        _fk("room_id", "cm_room", nullable=True),
        _ts("wait_at"),
        _ts("joined_at", nullable=False),
        _ts("last_seen_at"),
        _ts("last_spoke_at"),
        _ts("last_read_at"),
        sa.Column("return_date", sa.Date(), nullable=True),
        _bool("notify", True),
        _in("cm_member", "role", "patient", "family"),
        _in("cm_member", "status", "active", "muted", "removed", "banned", "left"),
        sa.UniqueConstraint("group_id", "person_id", name="uq_cm_member_person"),
    )
    _table(
        "cm_request",
        _id(),
        _fk("person_id", "person"),
        _fk("condition_id", "cm_condition", nullable=True),
        _enc("typed_name"),
        _text("role", 10),
        _text("status", 10),
        _ts("answered_at"),
        _in("cm_request", "role", "patient", "family"),
        _in("cm_request", "status", "waiting", "opened", "withdrawn"),
    )
    _table(
        "cm_consent",
        _id(),
        _fk("person_id", "person"),
        _fk("group_id", "cm_group"),
        _text("text_version", 20),
        _text("action", 10),
        _ts("at", nullable=False),
        _in("cm_consent", "action", "agree", "withdraw"),
    )
    _table(
        "cm_word",
        _id(),
        _text("kind", 10),
        _text("word", 40),
        _text("word_key", 40),
        _in("cm_word", "kind", "block", "care", "urgent"),
        sa.UniqueConstraint("word_key", name="uq_cm_word_key"),
    )
    op.create_index("ix_cm_member_person", "cm_member", ["person_id"])
    op.create_index("ix_cm_member_room", "cm_member", ["room_id"])
    op.create_index("ix_cm_request_person", "cm_request", ["person_id"])
    op.create_index("ix_cm_consent_person", "cm_consent", ["person_id"])
    if op.get_bind().dialect.name == "postgresql":
        for name in _PERSON:
            op.execute(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {name} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY p_{name} ON {name} USING ({_BYPASS} OR person_id = ANY ({_IDS}))")


def downgrade() -> None:
    for name in _NEW:
        if op.get_bind().execute(sa.select(sa.literal(1)).select_from(sa.table(name)).limit(1)).first() is not None:
            raise RuntimeError(f"0069 내리기 멈춤: 이미 쓰인 줄이 있음 ({name})")
    for name in reversed(_NEW):
        op.drop_table(name)
