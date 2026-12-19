"""환자-보호자 쌍(방 구조 · 보호자 역할 설계 v4.1 0장, 희성님 12/19 21:30 확정).

- R-02(보호자 1명은 환자 1명)는 서버 검사(access.PAIR_RULE)로 지킨다. DB 부분 UNIQUE는 두지 않는다 —
  확산 단계(여러 환자 맡기)에서 마이그레이션 없이 풀고, 숨긴 GM 화면 · 서버 코드를 시험으로 계속 지키려고.
- R-03: invite.guardian_name — 초대에 담은 관계(엄마 등). 받은 보호자 관계의 처음 값(OGL · OGM).
- R-03: 환자 폰도 이어진 보호자의 사람 줄(이름)을 읽는다 — PostgreSQL 행 보안 person 정책을 넓힌다.

Revision ID: 0051
Revises: 0050
"""

import sqlalchemy as sa
from alembic import op

revision = "0051"
down_revision = "0050"
branch_labels = None
depends_on = None

_IDS = "string_to_array(coalesce(current_setting('dana.person_ids', true), ''), ',')::uuid[]"
_BYPASS = "coalesce(current_setting('dana.bypass', true), '') = 'on'"


def upgrade() -> None:
    bind = op.get_bind()
    pg = bind.dialect.name == "postgresql"
    with op.batch_alter_table("invite") as b:
        b.add_column(sa.Column("guardian_name", sa.Text(), nullable=True))

    if pg:
        op.execute("DROP POLICY IF EXISTS p_person ON person")
        guardians = f"SELECT guardian_id FROM care_link WHERE person_id = ANY ({_IDS}) AND deleted_at IS NULL"  # noqa: S608
        op.execute(f"CREATE POLICY p_person ON person USING ({_BYPASS} OR id = ANY ({_IDS}) OR id IN ({guardians}))")


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP POLICY IF EXISTS p_person ON person")
        op.execute(f"CREATE POLICY p_person ON person USING ({_BYPASS} OR id = ANY ({_IDS}))")
    with op.batch_alter_table("invite") as b:
        b.drop_column("guardian_name")
