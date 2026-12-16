"""안드로이드 자체 배포(자체배포 설계서 v4.1 7장 · 희성님 12/16 23:19 결정 D-1~D-7): 배포 APK 판 표.

- app_release: CI가 올린 release APK 한 판의 확인 정보(해시 · 크기 · 서명 지문 · 커밋 · 바뀐 것)와 공개 상태
  (pending 대기 → live 공개 → withdrawn 중지), 받은 수(숫자만). 파일은 비공개 Blob dana-apk/<version_code>.apk.
- 서버 전용 표(폰 동기화 아님), 폰 DB 영향 없음.

Revision ID: 0047
Revises: 0046
"""

import sqlalchemy as sa
from alembic import op

revision = "0047"
down_revision = "0046"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "app_release",
        sa.Column("version_code", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("version_name", sa.String(40), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("size", sa.Integer(), nullable=False),
        sa.Column("cert_sha256", sa.String(100), nullable=False),
        sa.Column("git_sha", sa.String(7), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("status", sa.String(10), nullable=False, server_default="pending"),
        sa.Column("download_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("withdrawn_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("status IN ('pending', 'live', 'withdrawn')", name="ck_app_release_status"),
    )


def downgrade() -> None:
    op.drop_table("app_release")
