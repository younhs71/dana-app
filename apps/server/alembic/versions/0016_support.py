"""도움·문의(FR-COM-004~008, B4 v0.82 X10~X13a): 문의 · 오류 신고 · 자주 묻는 질문 + 원격 스위치(app_policy.switches).

문의 · 신고는 주인(person_id = dana.me)만 읽고 쓴다(RLS — 가족도 못 봄). 자주 묻는 질문은 모두 읽음.

Revision ID: 0016
Revises: 0015
"""

import sqlalchemy as sa
from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None

_ME = "nullif(current_setting('dana.me', true), '')::uuid"
_BYPASS = "coalesce(current_setting('dana.bypass', true), '') = 'on'"
_OWNED = ("support_ticket", "support_message", "support_attachment", "support_device_info")


def _uuid() -> sa.Uuid:
    return sa.Uuid(as_uuid=False)


def upgrade() -> None:
    with op.batch_alter_table("app_policy") as b:
        b.add_column(sa.Column("switches", sa.Text(), nullable=True))

    op.create_table(
        "support_ticket",
        sa.Column("id", _uuid(), primary_key=True),
        sa.Column("person_id", _uuid(), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("category", sa.String(20), nullable=False),
        sa.Column("title", sa.LargeBinary(), nullable=True),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("target_device", sa.String(10), nullable=True),
        sa.Column("ref_no", sa.String(16), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("answered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("user_read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("purge_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("kind IN ('question', 'bug')", name="ck_support_ticket_kind"),
        sa.CheckConstraint(
            "status IN ('received', 'checking', 'answered', 'fixed', 'resolved')", name="ck_support_ticket_status"
        ),
        sa.CheckConstraint("target_device IS NULL OR target_device IN ('this', 'child')", name="ck_support_target"),
    )
    op.create_index("ix_support_ticket_person_id", "support_ticket", ["person_id"])
    op.create_index("ix_support_ticket_purge_at", "support_ticket", ["purge_at"])
    op.create_table(
        "support_message",
        sa.Column("id", _uuid(), primary_key=True),
        sa.Column("ticket_id", _uuid(), sa.ForeignKey("support_ticket.id"), nullable=False),
        sa.Column("person_id", _uuid(), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("author", sa.String(10), nullable=False),
        sa.Column("body", sa.LargeBinary(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("author IN ('user', 'operator')", name="ck_support_message_author"),
    )
    op.create_index("ix_support_message_ticket_id", "support_message", ["ticket_id"])
    op.create_table(
        "support_attachment",
        sa.Column("id", _uuid(), primary_key=True),
        sa.Column("ticket_id", _uuid(), sa.ForeignKey("support_ticket.id"), nullable=False),
        sa.Column("person_id", _uuid(), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("mime", sa.String(20), nullable=False),
        sa.Column("size", sa.Integer(), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_support_attachment_ticket_id", "support_attachment", ["ticket_id"])
    op.create_table(
        "support_device_info",
        sa.Column("ticket_id", _uuid(), sa.ForeignKey("support_ticket.id"), primary_key=True),
        sa.Column("person_id", _uuid(), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("app_ver", sa.String(40), nullable=True),
        sa.Column("web_ver", sa.String(40), nullable=True),
        sa.Column("model", sa.String(60), nullable=True),
        sa.Column("os", sa.String(40), nullable=True),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_table(
        "faq_item",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("category", sa.String(20), nullable=False),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("answer", sa.Text(), nullable=False),
        sa.Column("ord", sa.Integer(), nullable=False),
        sa.Column("published", sa.Boolean(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_faq_item_updated_at", "faq_item", ["updated_at"])
    op.create_table(
        "faq_feedback",
        sa.Column("id", _uuid(), primary_key=True),
        sa.Column("faq_id", sa.String(40), sa.ForeignKey("faq_item.id"), nullable=False),
        sa.Column("helpful", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_faq_feedback_faq_id", "faq_feedback", ["faq_id"])

    if op.get_bind().dialect.name == "postgresql":
        for name in _OWNED:
            op.execute(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {name} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY p_{name} ON {name} USING ({_BYPASS} OR person_id = {_ME})")


def downgrade() -> None:
    for name in ("faq_feedback", "faq_item", "support_device_info", "support_attachment", "support_message"):
        op.drop_table(name)
    op.drop_table("support_ticket")
    with op.batch_alter_table("app_policy") as b:
        b.drop_column("switches")
