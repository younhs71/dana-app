"""B6 보호자가 그 사람 폰 설정을 바꾸는 칸(D-B6-05, 데이터 사전 v4.4).

- person_setting.fullscreen_alarm: 약 시간 전체 화면(N2) · 크게 읽어 주기. 비면(null) 그 폰의 X5 설정(device_setting)을 따른다.
- person_setting.body_ask: 먹고 나서 몸 묻기(SC01 · SC02, 새 약 시작 1~3일). 비면 그 폰의 X5 설정을 따른다.
- person_setting.text_size: 글자 크기 small · normal · large(X6 '글씨 크기(어머님 폰)'). 비면 그 폰에 둔 값.
  크게 보기는 이미 있는 person.large_text를 쓴다.

GM8 '어머님 폰에 가는 알림' · GM7 '화면(어머님 폰)'. 그 사람 폰(본인 폰)은 '사람 값 → 없으면 폰 값'으로 읽는다.
희성님 12/13 취침 중 진행 방식(10분 무응답이면 추천안): docs/decisions.md '[클로이 추천안 · 희성님 확인 전]'.

Revision ID: 0025
Revises: 0024
"""

import sqlalchemy as sa
from alembic import op

revision = "0025"
down_revision = "0024"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("person_setting") as b:
        b.add_column(sa.Column("fullscreen_alarm", sa.Boolean(), nullable=True))
        b.add_column(sa.Column("body_ask", sa.Boolean(), nullable=True))
        b.add_column(sa.Column("text_size", sa.Text(), nullable=True))
        b.create_check_constraint("ck_person_setting_text_size", "text_size IN ('small', 'normal', 'large')")


def downgrade() -> None:
    with op.batch_alter_table("person_setting") as b:
        b.drop_constraint("ck_person_setting_text_size", type_="check")
        b.drop_column("text_size")
        b.drop_column("body_ask")
        b.drop_column("fullscreen_alarm")
