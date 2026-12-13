"""관리자 웹 A0(계획서 v4.0 DB-ADM-01 · 02, 데이터 사전 v4.7): admin_user · admin_audit.

- admin_user: 메일 해시(원문 없음) · 별명(운영자 A) · 역할(ops 기술운영 · support 고객지원 · security 보안관리) · 켜짐.
- admin_audit: 누가 · 무엇 · 대상 · 이유 · 결과 · 시각. 더하기만 된다(PostgreSQL: RLS에 SELECT · INSERT 정책만 두어
  UPDATE · DELETE는 0줄). 이름 · 병 · 약 칸은 두지 않는다(대상은 가명 ID).
서버 전용 표라 폰 DB · 사본에는 영향 없음.

Revision ID: 0029
Revises: 0028
"""

import sqlalchemy as sa
from alembic import op

revision = "0029"
down_revision = "0028"
branch_labels = None
depends_on = None


def _tz() -> sa.DateTime:
    return sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "admin_user",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("email_hash", sa.String(64), nullable=False),
        sa.Column("alias", sa.String(20), nullable=False),
        sa.Column("role", sa.String(20), nullable=False, server_default="ops"),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", _tz(), nullable=False),
        sa.Column("last_seen_at", _tz(), nullable=True),
        sa.UniqueConstraint("email_hash", name="uq_admin_user_email_hash"),
        sa.UniqueConstraint("alias", name="uq_admin_user_alias"),
        sa.CheckConstraint("role IN ('ops', 'support', 'security')", name="ck_admin_user_role"),
    )
    op.create_table(
        "admin_audit",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("at", _tz(), nullable=False),
        sa.Column("admin_id", sa.Uuid(as_uuid=False), sa.ForeignKey("admin_user.id"), nullable=False),
        sa.Column("action", sa.String(40), nullable=False),
        sa.Column("target", sa.String(60), nullable=True),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("result", sa.String(10), nullable=False),
        sa.CheckConstraint("result IN ('ok', 'fail')", name="ck_admin_audit_result"),
        sa.CheckConstraint("length(trim(reason)) > 0", name="ck_admin_audit_reason"),
    )
    op.create_index("ix_admin_audit_at", "admin_audit", ["at"])
    op.create_index("ix_admin_audit_admin_id", "admin_audit", ["admin_id"])
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE admin_audit ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE admin_audit FORCE ROW LEVEL SECURITY")
        op.execute("CREATE POLICY p_admin_audit_read ON admin_audit FOR SELECT USING (true)")
        op.execute("CREATE POLICY p_admin_audit_add ON admin_audit FOR INSERT WITH CHECK (true)")


def downgrade() -> None:
    op.drop_table("admin_audit")
    op.drop_table("admin_user")
