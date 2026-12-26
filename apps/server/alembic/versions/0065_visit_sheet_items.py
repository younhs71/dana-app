"""진료 한 장 ③ 눈여겨볼 기록 · ④ 의사에게 물어볼 것(명세 v4.88 · 요구사항 FR-VIS-007 · 데이터 사전 v4.34).

더하기만(실사용 중 — 기존 표 · 줄 · 칸 값은 바꾸지 않는다, 이관 없음):
- 새 표 visit_sheet_record: 한 장에 넣은 몸 기록(기록은 그대로, 가리키기만)
- 새 표 visit_sheet_question: 의사에게 물어볼 것 한 줄(글은 사람 열쇠로 암호화)
둘 다 가족 데이터 표(동기화 · 행 수준 보안 · 공통 열)이고 폰 DB에도 생긴다 → 새 APK부터 쓴다.

내리기(downgrade)는 새 표가 비어 있을 때만 한다(실사용 데이터 보호).

Revision ID: 0065
Revises: 0063
"""

import sqlalchemy as sa
from alembic import op

revision = "0065"
down_revision = "0063"
branch_labels = None
depends_on = None

_IDS = "string_to_array(coalesce(current_setting('dana.person_ids', true), ''), ',')::uuid[]"
_BYPASS = "coalesce(current_setting('dana.bypass', true), '') = 'on'"
_NEW = ("visit_sheet_record", "visit_sheet_question")


def _uuid(name: str, *args: object, nullable: bool = False) -> sa.Column:
    return sa.Column(name, sa.Uuid(as_uuid=False), *args, nullable=nullable)


def _ts(name: str, nullable: bool = False) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def _family(name: str, *cols: sa.Column) -> None:
    """동기화 가족 표 공통 열(0002) + 서버에만 두는 created_by(0048)"""
    op.create_table(
        name,
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        _uuid("person_id", sa.ForeignKey("person.id")),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("seq", sa.BigInteger(), nullable=False, unique=True),
        _ts("created_at"),
        _ts("updated_at"),
        _uuid("updated_by", sa.ForeignKey("person.id")),
        _uuid("updated_device", sa.ForeignKey("device.id")),
        _ts("deleted_at", nullable=True),
        *cols,
        _uuid("created_by", sa.ForeignKey("person.id"), nullable=True),
    )
    op.create_index(f"ix_{name}_person", name, ["person_id"])


def upgrade() -> None:
    _family("visit_sheet_record", _uuid("record_id", sa.ForeignKey("symptom_record.id")), _ts("added_at"))
    _family("visit_sheet_question", sa.Column("body", sa.LargeBinary(), nullable=False), _ts("added_at"))
    if op.get_bind().dialect.name == "postgresql":
        for name in _NEW:
            op.execute(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {name} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY p_{name} ON {name} USING ({_BYPASS} OR person_id = ANY ({_IDS}))")


def downgrade() -> None:
    for name in _NEW:
        if op.get_bind().execute(sa.select(sa.literal(1)).select_from(sa.table(name)).limit(1)).first() is not None:
            raise RuntimeError(f"0065 내리기 멈춤: 이미 쓰인 줄이 있음 ({name})")
    for name in reversed(_NEW):
        op.drop_table(name)
