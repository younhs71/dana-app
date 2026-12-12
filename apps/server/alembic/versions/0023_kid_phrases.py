"""B5 아이 폰 말 묶음 · 답장 문구 · 여남이 목소리(데이터 사전 v4.3, F-05).

- phrase.grp: 보낼 말(send) 묶음 heart(마음) · now(지금 나는) · ask(엄마에게). K10 · K4p, 묶음마다 4개까지.
- phrase.kind 'reply': 아이가 응원을 받으면 누르는 답장(F6b · K8, 4개까지). 보낼 말(send)과 따로 둔다.
- person_setting.child_voice: 여남이 목소리 sound(소리로) · vibrate(진동만) · off(소리 없이). F5 · K10.

희성님 12/13 취침 중 진행 방식(10분 무응답이면 추천안): docs/decisions.md '[클로이 추천안 · 희성님 확인 전]'.

Revision ID: 0023
Revises: 0022
"""

import sqlalchemy as sa
from alembic import op

revision = "0023"
down_revision = "0022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("phrase") as b:
        b.add_column(sa.Column("grp", sa.Text(), nullable=True))
        b.drop_constraint("ck_phrase_kind", type_="check")
        b.create_check_constraint("ck_phrase_kind", "kind IN ('cheer', 'send', 'reply')")
        b.create_check_constraint("ck_phrase_grp", "grp IN ('heart', 'now', 'ask')")
    with op.batch_alter_table("person_setting") as b:
        b.add_column(sa.Column("child_voice", sa.Text(), nullable=False, server_default="sound"))
        b.create_check_constraint("ck_person_setting_child_voice", "child_voice IN ('sound', 'vibrate', 'off')")


def downgrade() -> None:
    with op.batch_alter_table("person_setting") as b:
        b.drop_constraint("ck_person_setting_child_voice", type_="check")
        b.drop_column("child_voice")
    op.execute("DELETE FROM phrase WHERE kind = 'reply'")
    with op.batch_alter_table("phrase") as b:
        b.drop_constraint("ck_phrase_grp", type_="check")
        b.drop_constraint("ck_phrase_kind", type_="check")
        b.create_check_constraint("ck_phrase_kind", "kind IN ('cheer', 'send')")
        b.drop_column("grp")
