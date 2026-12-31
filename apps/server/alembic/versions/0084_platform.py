"""DB-IOS-01 · API-IOS-02: 폰이 안드로이드인지 아이폰인지(데이터 사전 v4.56).

- device.platform: android / ios. 이미 있는 폰은 모두 android.
- app_policy.min_native_ios: 아이폰 앱의 최소 판(두 앱은 판 번호를 따로 센다). 처음은 1 = 막지 않음.
더하기만 한다. 이미 있는 값은 바꾸지 않는다. 폰 DB와 APK는 그대로.

Revision ID: 0084
Revises: 0083
"""

import sqlalchemy as sa
from alembic import op

revision = "0084"
down_revision = "0083"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("device") as b:
        b.add_column(sa.Column("platform", sa.String(10), nullable=False, server_default="android"))
        b.create_check_constraint("ck_device_platform", "platform IN ('android', 'ios')")
    op.add_column("app_policy", sa.Column("min_native_ios", sa.Integer(), nullable=False, server_default="1"))


def downgrade() -> None:
    op.drop_column("app_policy", "min_native_ios")
    with op.batch_alter_table("device") as b:
        b.drop_constraint("ck_device_platform", type_="check")
        b.drop_column("platform")
