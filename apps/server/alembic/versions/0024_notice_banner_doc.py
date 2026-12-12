"""B6 공지 · 배너 · 문서 판 · 문의 해결자(데이터 사전 v4.2 DB-01·03·04 일부, F-04·F-07).

- notice · notice_read: 서비스 공지(X17 · X17a · C12 다나 소식 방). 읽음은 사람(person)마다.
- banner: 홈 배너(H1 칸, 최대 3장). 관리자 웹 전까지는 초기 적재 스크립트(scripts/seed_notices.py)로 넣는다.
- policy_doc: 처리방침 · 약관 판 체계 하나(F-07). 다시 동의가 필요한 판은 reconsent_required.
- support_ticket.resolved_by: user · operator(F-04).
- metric_event.name에 banner_view · banner_tap · banner_close.

Revision ID: 0024
Revises: 0023
"""

import sqlalchemy as sa
from alembic import op

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None

_ME = "nullif(current_setting('dana.me', true), '')::uuid"
_BYPASS = "coalesce(current_setting('dana.bypass', true), '') = 'on'"


def _uuid() -> sa.Uuid:
    return sa.Uuid(as_uuid=False)


def _tz() -> sa.DateTime:
    return sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "notice",
        sa.Column("id", _uuid(), primary_key=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("important", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("pinned", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("link", sa.String(60), nullable=False, server_default=""),
        sa.Column("starts_at", _tz(), nullable=False),
        sa.Column("ends_at", _tz(), nullable=True),
        sa.Column("published", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("updated_at", _tz(), nullable=False),
    )
    op.create_index("ix_notice_updated_at", "notice", ["updated_at"])
    op.create_table(
        "notice_read",
        sa.Column("person_id", _uuid(), sa.ForeignKey("person.id"), primary_key=True),
        sa.Column("notice_id", _uuid(), sa.ForeignKey("notice.id"), primary_key=True),
        sa.Column("read_at", _tz(), nullable=False),
    )
    op.create_table(
        "banner",
        sa.Column("id", _uuid(), primary_key=True),
        sa.Column("kind", sa.String(10), nullable=False, server_default="app"),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("sub", sa.Text(), nullable=False, server_default=""),
        sa.Column("image_key", sa.String(60), nullable=True),
        sa.Column("alt_text", sa.Text(), nullable=False, server_default=""),
        sa.Column("link", sa.String(60), nullable=False, server_default=""),
        sa.Column("starts_at", _tz(), nullable=False),
        sa.Column("ends_at", _tz(), nullable=True),
        sa.Column("ord", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(10), nullable=False, server_default="on"),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.CheckConstraint("kind IN ('app', 'notice')", name="ck_banner_kind"),
        sa.CheckConstraint("status IN ('on', 'off')", name="ck_banner_status"),
    )
    op.create_table(
        "policy_doc",
        sa.Column("id", _uuid(), primary_key=True),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("version", sa.String(20), nullable=False),
        sa.Column("effective", sa.String(10), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("changes", sa.Text(), nullable=False, server_default=""),
        sa.Column("reconsent_required", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("published", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", _tz(), nullable=False),
        sa.CheckConstraint("kind IN ('privacy', 'terms')", name="ck_policy_doc_kind"),
        sa.UniqueConstraint("kind", "version", name="uq_policy_doc_kind_version"),
    )
    with op.batch_alter_table("support_ticket") as b:
        b.add_column(sa.Column("resolved_by", sa.String(10), nullable=True))
        b.create_check_constraint("ck_support_ticket_resolved_by", "resolved_by IN ('user', 'operator')")
    with op.batch_alter_table("metric_event") as b:
        b.drop_constraint("ck_metric_event_name", type_="check")
        b.create_check_constraint(
            "ck_metric_event_name",
            "name IN ('person_added', 'scenario_answered', 'first_list_opened', "
            "'banner_view', 'banner_tap', 'banner_close')",
        )
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE notice_read ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE notice_read FORCE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY p_notice_read ON notice_read USING ({_BYPASS} OR person_id = {_ME})")


def downgrade() -> None:
    with op.batch_alter_table("metric_event") as b:
        b.drop_constraint("ck_metric_event_name", type_="check")
        b.create_check_constraint(
            "ck_metric_event_name", "name IN ('person_added', 'scenario_answered', 'first_list_opened')"
        )
    with op.batch_alter_table("support_ticket") as b:
        b.drop_constraint("ck_support_ticket_resolved_by", type_="check")
        b.drop_column("resolved_by")
    for name in ("policy_doc", "banner", "notice_read", "notice"):
        op.drop_table(name)
