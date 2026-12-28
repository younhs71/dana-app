"""신고 · 내보내기 추천 · 검토 · 신호 · 단계 바꾸기(COM-5, 요구사항 v4.35 FR-COM-020 · 022 · 029, 데이터 사전 v4.50).

더하기만 한다: 새 표 6. 지금 있는 줄은 고치지 않는다.

- cm_case: 한 사람(또는 모임)에 대한 신고와 추천이 모이는 한 건. 문제가 된 말의 사본과 '내 이야기'는 그 사람 열쇠로 암호화한다.
- cm_ban: 계정에서 만든 되돌릴 수 없는 값만. 이름도 사람 번호도 없다.
- cm_signal: 사람 · 방 · 날마다 숫자만. 말 본문은 없다.

downgrade는 새 표에 아무 줄도 없을 때만 지운다.

Revision ID: 0076
Revises: 0075
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0076"
down_revision: str | None = "0075"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TS = sa.DateTime(timezone=True)
_UID = sa.Uuid(as_uuid=False)
_NEW = ("cm_stage_change", "cm_case", "cm_report", "cm_vote", "cm_ban", "cm_signal")
# 표마다 그 줄의 주인
_PERSON = {"cm_case": "about_id", "cm_report": "person_id", "cm_vote": "voter_id", "cm_signal": "person_id"}
_BYPASS = "coalesce(current_setting('dana.bypass', true), '') = 'on'"
_IDS = "string_to_array(coalesce(current_setting('dana.person_ids', true), ''), ',')::uuid[]"
_REASONS = ("sell", "stop_med", "force_cure", "privacy", "money", "abuse", "flood", "etc")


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
        "cm_stage_change",
        _id(),
        sa.Column("from_stage", sa.SmallInteger(), nullable=False),
        sa.Column("to_stage", sa.SmallInteger(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("apply_at", _TS, nullable=False),
        _when("applied_at"),
        _when("cancelled_at"),
    )
    _table(
        "cm_case",
        _id(),
        _fk("group_id", "cm_group"),
        _fk("about_id", "person", nullable=True),
        _text("status", 10),
        _when("muted_at"),
        _when("reminded_at"),
        _blob("own_story"),
        _when("told_at"),
        _text("result", 10, nullable=True),
        _text("result_reason", 10, nullable=True),
        _when("decided_at"),
        sa.Column("decided_by", _UID, nullable=True),
        _blob("snapshot"),
        _in("cm_case", "status", "open", "closed"),
        _in("cm_case", "result", "none", "hide", "remove", "ban"),
        _in("cm_case", "result_reason", *_REASONS),
    )
    _table(
        "cm_report",
        _id(),
        _fk("person_id", "person"),
        _text("target_kind", 10),
        sa.Column("target_id", _UID, nullable=False),
        _fk("about_id", "person", nullable=True),
        _text("reason", 10),
        _fk("case_id", "cm_case", nullable=True),
        sa.UniqueConstraint("person_id", "target_kind", "target_id", name="uq_cm_report_target"),
        _in("cm_report", "target_kind", "message", "post", "comment", "person", "group"),
        _in("cm_report", "reason", *_REASONS),
    )
    _table(
        "cm_vote",
        _id(),
        _fk("group_id", "cm_group"),
        _fk("voter_id", "person"),
        _fk("about_id", "person"),
        _text("reason", 10),
        _fk("case_id", "cm_case", nullable=True),
        sa.UniqueConstraint("group_id", "voter_id", "about_id", name="uq_cm_vote_one"),
        _in("cm_vote", "reason", *_REASONS),
    )
    _table(
        "cm_ban",
        _id(),
        sa.Column("account_hash", sa.String(64), nullable=False, unique=True),
        _text("case_reason", 10),
        sa.Column("expires_at", _TS, nullable=False),
        _in("cm_ban", "case_reason", "sell", "fraud", "drug", "child"),
    )
    _table(
        "cm_signal",
        _id(),
        _fk("person_id", "person", nullable=True),
        _fk("room_id", "cm_room", nullable=True),
        sa.Column("local_date", sa.Date(), nullable=False),
        _text("kind", 20),
        sa.Column("hits", sa.Integer(), nullable=False),
        _when("seen_at"),
        _in("cm_signal", "kind", "blocked", "repeat", "burst", "reported", "voted_together", "urgent"),
    )
    # 한 사람 한 건: 같은 모임에서 열려 있는 검토는 하나
    op.create_index(
        "uq_cm_case_open",
        "cm_case",
        ["group_id", "about_id"],
        unique=True,
        postgresql_where=sa.text("status = 'open' AND about_id IS NOT NULL"),
        sqlite_where=sa.text("status = 'open' AND about_id IS NOT NULL"),
    )
    op.create_index("ix_cm_report_case", "cm_report", ["case_id"])
    op.create_index("ix_cm_vote_case", "cm_vote", ["case_id"])
    op.create_index("ix_cm_signal_day", "cm_signal", ["local_date", "room_id"])
    if op.get_bind().dialect.name == "postgresql":
        for name, owner in _PERSON.items():
            op.execute(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {name} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY p_{name} ON {name} USING ({_BYPASS} OR {owner} = ANY ({_IDS}))")


def downgrade() -> None:
    bind = op.get_bind()
    for name in _NEW:
        if bind.execute(sa.select(sa.literal(1)).select_from(sa.table(name)).limit(1)).first() is not None:
            raise RuntimeError(f"0076 내리기 멈춤: 이미 쓰인 줄이 있음 ({name})")
    for name in reversed(_NEW):
        op.drop_table(name)
