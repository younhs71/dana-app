"""병 이름 넣기(COM-2 가, 요구사항 v4.35 FR-COM-011 · 028 · 데이터 사전 v4.44).

더하기만(실사용 중 — 기존 표 · 줄 · 칸 값은 바꾸지 않는다, 이관 없음). 모두 서버 전용이라 폰 DB · APK 영향 없음:
- 새 표: ref_disease · ref_rare_disease(공공 파일 그대로) · cm_condition_code(병 이름과 코드 잇기) ·
  cm_name_ask(넣어 달라고 보낸 이름 — 누가 보냈는지는 칸이 없다)
- 새 칸: cm_condition.grade · usage · official_url, cm_condition_alias.kind(있는 줄은 처음 값)

내리기(downgrade)는 새 표가 모두 비어 있을 때만 한다(실사용 데이터 보호).

Revision ID: 0071
Revises: 0070
"""

import sqlalchemy as sa
from alembic import op

revision = "0071"
down_revision = "0070"
branch_labels = None
depends_on = None

_NEW = ("ref_disease", "ref_rare_disease", "cm_condition_code", "cm_name_ask")


def _four() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_by", sa.Uuid(as_uuid=False), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), nullable=True),
    ]


def _fk(name: str, target: str, *, nullable: bool = False, pk: bool = False) -> sa.Column:
    return sa.Column(name, sa.Uuid(as_uuid=False), sa.ForeignKey(f"{target}.id"), nullable=nullable, primary_key=pk)


def upgrade() -> None:
    op.create_table(
        "ref_disease",
        sa.Column("code", sa.String(20), primary_key=True),
        sa.Column("name", sa.String(300), nullable=False),
        sa.Column("special_code", sa.String(20), nullable=True),
        sa.Column("source_date", sa.Date(), nullable=False),
        *_four(),
    )
    op.create_table(
        "ref_rare_disease",
        sa.Column("code", sa.String(20), primary_key=True),
        sa.Column("name", sa.String(300), nullable=False),
        sa.Column("name_en", sa.String(300), nullable=True),
        sa.Column("disease_code", sa.String(20), nullable=True),
        sa.Column("special_code", sa.String(20), nullable=True),
        sa.Column("source_date", sa.Date(), nullable=False),
        *_four(),
    )
    op.create_table(
        "cm_condition_code",
        _fk("condition_id", "cm_condition", pk=True),
        sa.Column("source", sa.String(10), primary_key=True),
        sa.Column("code", sa.String(20), primary_key=True),
        *_four(),
        sa.CheckConstraint("source IN ('disease', 'rare')", name="ck_cm_condition_code_source"),
    )
    op.create_table(
        "cm_name_ask",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("name_key", sa.String(60), nullable=False),
        _fk("cond_group_id", "cm_cond_group", nullable=True),
        sa.Column("hits", sa.Integer(), nullable=False),
        _fk("condition_id", "cm_condition", nullable=True),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        *_four(),
    )
    # 묶음을 안 고른 줄은 NULL이라 유일 색인을 둘로 나눈다
    has, none = sa.text("cond_group_id IS NOT NULL"), sa.text("cond_group_id IS NULL")
    op.create_index(
        "ux_cm_name_ask_key_group",
        "cm_name_ask",
        ["name_key", "cond_group_id"],
        unique=True,
        postgresql_where=has,
        sqlite_where=has,
    )
    op.create_index(
        "ux_cm_name_ask_key", "cm_name_ask", ["name_key"], unique=True, postgresql_where=none, sqlite_where=none
    )
    op.add_column("cm_condition", sa.Column("grade", sa.SmallInteger(), nullable=True))
    op.add_column("cm_condition", sa.Column("usage", sa.String(10), nullable=False, server_default="pick"))
    op.add_column("cm_condition", sa.Column("official_url", sa.String(300), nullable=True))
    op.add_column("cm_condition_alias", sa.Column("kind", sa.String(10), nullable=False, server_default="same"))
    if op.get_bind().dialect.name == "postgresql":
        op.create_check_constraint("ck_cm_condition_grade", "cm_condition", "grade IN (1, 2, 3)")
        op.create_check_constraint("ck_cm_condition_usage", "cm_condition", "usage IN ('pick', 'search')")
        op.create_check_constraint("ck_cm_condition_alias_kind", "cm_condition_alias", "kind IN ('same', 'broad')")


def downgrade() -> None:
    for name in _NEW:
        if op.get_bind().execute(sa.select(sa.literal(1)).select_from(sa.table(name)).limit(1)).first() is not None:
            raise RuntimeError(f"0071 내리기 멈춤: 이미 쓰인 줄이 있음 ({name})")
    if op.get_bind().dialect.name == "postgresql":
        op.drop_constraint("ck_cm_condition_alias_kind", "cm_condition_alias", type_="check")
        op.drop_constraint("ck_cm_condition_usage", "cm_condition", type_="check")
        op.drop_constraint("ck_cm_condition_grade", "cm_condition", type_="check")
    op.drop_column("cm_condition_alias", "kind")
    for name in ("official_url", "usage", "grade"):
        op.drop_column("cm_condition", name)
    for name in reversed(_NEW):
        op.drop_table(name)
