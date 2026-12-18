"""방 구조 · 보호자 역할 설계 v4.0(희성님 12/19 승인): 보호자마다 알림 방식(푸시 · 알람).

- alert_pref.style: push(기본, 소리 알림) / alarm(전체 화면 · 울림). 서버에만 둔다(schema_spec.SERVER_ONLY) —
  폰 DB(schema.sql) · APK는 그대로이고 앱은 /v1/people/{id}/alert-style로 읽고 쓴다. 알람으로 실제 울리는 것은 새 APK 몫.
- '알림 받기' 3수준(놓쳤을 때만=no_record · 매번=on_time+no_record · 안 받음=둘 다 끔)은 이미 있는 kind로 나타낸다.
  매번(on_time) 줄은 서버 주기 작업(alerts.backfill)이 꺼진 채로 채운다.

Revision ID: 0050
Revises: 0049
"""

import sqlalchemy as sa
from alembic import op

revision = "0050"
down_revision = "0049"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("alert_pref") as b:
        b.add_column(sa.Column("style", sa.Text(), nullable=False, server_default="push"))
        b.create_check_constraint("ck_alert_pref_style", "style IN ('push', 'alarm')")


def downgrade() -> None:
    with op.batch_alter_table("alert_pref") as b:
        b.drop_constraint("ck_alert_pref_style", type_="check")
        b.drop_column("style")
