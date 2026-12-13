"""X6 글자 크기 '아주 크게'(130%) — person_setting.text_size에 xlarge 허용(데이터 사전 v4.6).

글자 크기는 small · normal · large · xlarge. 비면 그 폰에 둔 값. 표 모양은 그대로(CHECK만 바뀜)라
폰 DB·사본은 영향 없음(폰 schema.sql에는 이 CHECK가 없다).

Revision ID: 0028
Revises: 0027
"""

from alembic import op

revision = "0028"
down_revision = "0027"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("person_setting") as b:
        b.drop_constraint("ck_person_setting_text_size", type_="check")
        b.create_check_constraint("ck_person_setting_text_size", "text_size IN ('small', 'normal', 'large', 'xlarge')")


def downgrade() -> None:
    op.execute("UPDATE person_setting SET text_size = 'large' WHERE text_size = 'xlarge'")
    with op.batch_alter_table("person_setting") as b:
        b.drop_constraint("ck_person_setting_text_size", type_="check")
        b.create_check_constraint("ck_person_setting_text_size", "text_size IN ('small', 'normal', 'large')")
