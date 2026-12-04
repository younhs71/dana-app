"""schema.py가 만든 표를 그대로 굳힌 Alembic 마이그레이션 코드를 찍는다.

마이그레이션은 한 번 나가면 바뀌면 안 되므로 앱 코드를 import하지 않는 순수 op.* 코드로 남긴다.
쓰는 법: python scripts/gen_migration.py > alembic/versions/0002_core_model.py  (그 뒤 사람이 읽고 고친다)
"""

import sqlalchemy as sa

from dana import models, schema  # noqa: F401  (models: device 표를 metadata에 올림)


def type_code(t: sa.types.TypeEngine) -> str:
    if isinstance(t, sa.Uuid):
        return "sa.Uuid(as_uuid=False)"
    if isinstance(t, sa.JSON):
        return "JSON"
    if isinstance(t, sa.Numeric):
        return f"sa.Numeric({t.precision}, {t.scale})"
    if isinstance(t, sa.DateTime):
        return "sa.DateTime(timezone=True)"
    return f"sa.{type(t).__name__}()"


def column_code(c: sa.Column) -> str:
    args = [repr(c.name), type_code(c.type)]
    for fk in c.foreign_keys:
        args.append(f"sa.ForeignKey({fk.target_fullname!r})")
    if c.primary_key:
        args.append("primary_key=True")
    if not c.nullable and not c.primary_key:
        args.append("nullable=False")
    if c.unique:
        args.append("unique=True")
    return f"        sa.Column({', '.join(args)}),"


def table_code(t: sa.Table) -> list[str]:
    out = ["    op.create_table(", f"        {t.name!r},"]
    out += [column_code(c) for c in t.columns]
    for con in sorted(t.constraints, key=lambda x: x.name or ""):
        if isinstance(con, sa.CheckConstraint):
            out.append(f"        sa.CheckConstraint({str(con.sqltext)!r}, name={con.name!r}),")
        elif isinstance(con, sa.UniqueConstraint) and con.name:
            cols = ", ".join(repr(c.name) for c in con.columns)
            out.append(f"        sa.UniqueConstraint({cols}, name={con.name!r}),")
    out.append("    )")
    for ix in sorted(t.indexes, key=lambda x: x.name or ""):
        cols = ", ".join(repr(c.name) for c in ix.columns)
        out.append(f"    op.create_index({ix.name!r}, {t.name!r}, [{cols}])")
    return out


def main() -> None:
    tables = [t for t in schema.Base.metadata.sorted_tables if t.name in schema.TABLES or t.name == "sync_counter"]
    print('"""핵심 업무 표(데이터모델정의서 v0.52 · 테이블정의서 v0.5). scripts/gen_migration.py로 만든 뒤 굳힘."""')
    print()
    print("from alembic import op")
    print("import sqlalchemy as sa")
    print("from sqlalchemy.dialects.postgresql import JSONB")
    print()
    print('revision = "0002"')
    print('down_revision = "0001"')
    print("branch_labels = None")
    print("depends_on = None")
    print()
    print('JSON = sa.JSON().with_variant(JSONB(), "postgresql")')
    print()
    print()
    print("def upgrade() -> None:")
    for t in tables:
        print("\n".join(table_code(t)))
    print("    op.bulk_insert(sa.table('sync_counter', sa.column('id'), sa.column('value')), [{'id': 1, 'value': 0}])")
    print()
    print()
    print("def downgrade() -> None:")
    for t in reversed(tables):
        print(f"    op.drop_table({t.name!r})")


if __name__ == "__main__":
    main()
