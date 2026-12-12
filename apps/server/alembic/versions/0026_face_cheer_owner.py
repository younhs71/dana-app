"""희성님 재결정(12/13 07:37) — X7c 내 캐릭터 · 보호자마다 응원 문구(데이터 사전 v4.5).

- care_link.face: 보호자 캐릭터(X7c, 자리표시 6종 bear · rabbit · chick · frog · cat · puppy).
  비면(null) 그 사람을 처음 이은 순서대로 다른 얼굴. 보호자 폰이 자기 관계 줄의 이 칸만 고친다(sync).
- phrase.guardian_id: 응원 문구(cheer)의 주인 보호자. 보호자마다 따로(F6 '아빠 폰의 문구는 따로예요').
  예전 응원 줄(주인 없음)은 마지막으로 고친 보호자(updated_by)의 것으로 채운다.

근거: docs/decisions.md 2026-12-13 재결정 C-1 · C-2.

Revision ID: 0026
Revises: 0025
"""

import sqlalchemy as sa
from alembic import op

revision = "0026"
down_revision = "0025"
branch_labels = None
depends_on = None

FACES = "'bear', 'rabbit', 'chick', 'frog', 'cat', 'puppy'"


def upgrade() -> None:
    with op.batch_alter_table("care_link") as b:
        b.add_column(sa.Column("face", sa.Text(), nullable=True))
        b.create_check_constraint("ck_care_link_face", f"face IN ({FACES})")
    with op.batch_alter_table("phrase") as b:
        b.add_column(sa.Column("guardian_id", sa.Uuid(as_uuid=False), nullable=True))
        b.create_foreign_key("fk_phrase_guardian_id_person", "person", ["guardian_id"], ["id"])
    op.execute("UPDATE phrase SET guardian_id = updated_by WHERE kind = 'cheer' AND guardian_id IS NULL")


def downgrade() -> None:
    with op.batch_alter_table("phrase") as b:
        b.drop_constraint("fk_phrase_guardian_id_person", type_="foreignkey")
        b.drop_column("guardian_id")
    with op.batch_alter_table("care_link") as b:
        b.drop_constraint("ck_care_link_face", type_="check")
        b.drop_column("face")
