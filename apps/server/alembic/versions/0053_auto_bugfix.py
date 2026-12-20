"""오류 신고 자동 처리(설계안 v4.0, 희성님 12/20 09:48 '메일 + 관리자 웹 앱').

- support_ticket.auto_mailed_at: 오류 신고(bug)마다 자동 처리용 메일을 보낸 때(주기 작업이 채움).
- support_fix: 처리 완료 기록(수정 내용 한 줄 · PR · 배포 판 · 수정 일시). CI가 배포 뒤 남긴다.
- auto_question: 자동 처리가 묻는 것과 관리자 웹에서 고른 답.
- admin_push_sub: 관리자 웹 앱 웹 푸시 구독 주소.
모두 서버 전용 표(폰 동기화 아님), 폰 DB · APK 영향 없음. 새 표는 공통 4열(0048).

Revision ID: 0053
Revises: 0052
"""

import sqlalchemy as sa
from alembic import op

revision = "0053"
down_revision = "0052"
branch_labels = None
depends_on = None


def _four() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("created_by", sa.Uuid(as_uuid=False), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), nullable=True),
    ]


def upgrade() -> None:
    with op.batch_alter_table("support_ticket") as b:
        b.add_column(sa.Column("auto_mailed_at", sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        "support_fix",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column(
            "ticket_id",
            sa.Uuid(as_uuid=False),
            sa.ForeignKey("support_ticket.id", name="fk_support_fix_ticket", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("summary", sa.String(200), nullable=False),
        sa.Column("pr_no", sa.Integer(), nullable=True),
        sa.Column("deploy_ver", sa.String(40), nullable=True),
        sa.Column("fixed_at", sa.DateTime(timezone=True), nullable=False),
        *_four(),
    )
    op.create_table(
        "auto_question",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("qkey", sa.String(40), nullable=False, unique=True),
        sa.Column("ref_no", sa.String(16), nullable=True, index=True),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("detail", sa.String(400), nullable=True),
        sa.Column("options", sa.Text(), nullable=False),
        sa.Column("recommended", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(10), nullable=False, server_default="open"),
        sa.Column("answer", sa.Integer(), nullable=True),
        sa.Column(
            "answered_by",
            sa.Uuid(as_uuid=False),
            sa.ForeignKey("admin_user.id", name="fk_auto_question_answered_by"),
            nullable=True,
        ),
        sa.Column("answered_at", sa.DateTime(timezone=True), nullable=True),
        *_four(),
        sa.CheckConstraint("status IN ('open', 'answered')", name="ck_auto_question_status"),
    )
    op.create_table(
        "admin_push_sub",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column(
            "admin_id",
            sa.Uuid(as_uuid=False),
            sa.ForeignKey("admin_user.id", name="fk_admin_push_sub_admin"),
            nullable=False,
            index=True,
        ),
        sa.Column("endpoint", sa.String(600), nullable=False, unique=True),
        sa.Column("last_ok_at", sa.DateTime(timezone=True), nullable=True),
        *_four(),
    )


def downgrade() -> None:
    op.drop_table("admin_push_sub")
    op.drop_table("auto_question")
    op.drop_table("support_fix")
    with op.batch_alter_table("support_ticket") as b:
        b.drop_column("auto_mailed_at")
