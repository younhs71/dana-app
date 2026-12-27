"""X6f 글자 크기 150% — person_setting.text_size에 xxlarge 허용(어르신 화면, 데이터 사전 v4.38).

허용 값만 넓힌다. 있는 줄은 바꾸지 않고, 폰 DB(schema.sql에는 이 CHECK가 없다)도 그대로다.

Revision ID: 0067
Revises: 0066
"""

from alembic import op

revision = "0067"
down_revision = "0066"
branch_labels = None
depends_on = None

OLD = "text_size IN ('small', 'normal', 'large', 'xlarge')"
NEW = "text_size IN ('small', 'normal', 'large', 'xlarge', 'xxlarge')"


def _check(rule: str) -> None:
    with op.batch_alter_table("person_setting") as b:
        b.drop_constraint("ck_person_setting_text_size", type_="check")
        b.create_check_constraint("ck_person_setting_text_size", rule)


def upgrade() -> None:
    _check(NEW)


def downgrade() -> None:
    op.execute("UPDATE person_setting SET text_size = 'xlarge' WHERE text_size = 'xxlarge'")
    _check(OLD)
