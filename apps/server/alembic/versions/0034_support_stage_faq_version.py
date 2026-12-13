"""관리자 웹 A4(계획서 v4.0 DB-ADM-06, 데이터 사전 v4.8): 문의 내부 단계 · 담당 · 분류, 자주 묻는 질문 판 · 초안.

- support_ticket.stage: 관리자 내부 단계(received · triage · assign · action · deploy · retest · answered · closed).
  앱 상태(status)는 대응표대로 서버가 맞춘다(support.status_for). 있던 줄은 지금 상태에서 단계를 채운다.
- support_ticket.assignee: 담당(짧은 글, 역할 · 세션 이름. 사람 이름 · 메일 말고), triage: ops · defect · improve.
- faq_item.version: 게시할 때마다 +1(0 = 게시 전). 있던 게시 줄은 1. draft_question · draft_answer: 고치는 중인 초안
  (앱에는 가지 않음). 서버 전용 칸이라 폰 DB · 사본에는 영향 없음.
번호: 관리자 웹 A1(0030)과 겹치지 않게 0034(착수 때 main 0029 + 5), A1 병합 뒤 0030 다음으로 이음.

Revision ID: 0034
Revises: 0030
"""

import sqlalchemy as sa
from alembic import op

revision = "0034"
down_revision = "0030"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("support_ticket") as b:
        b.add_column(sa.Column("stage", sa.String(12), nullable=False, server_default="received"))
        b.add_column(sa.Column("assignee", sa.String(20), nullable=True))
        b.add_column(sa.Column("triage", sa.String(10), nullable=True))
        b.create_check_constraint(
            "ck_support_ticket_stage",
            "stage IN ('received', 'triage', 'assign', 'action', 'deploy', 'retest', 'answered', 'closed')",
        )
        b.create_check_constraint(
            "ck_support_ticket_triage", "triage IS NULL OR triage IN ('ops', 'defect', 'improve')"
        )
    pg = op.get_bind().dialect.name == "postgresql"
    if pg:  # 문의 표는 행 수준 보안(주인만) — 있던 줄을 모두 채우려면 서버 일(bypass)로
        op.execute("SELECT set_config('dana.bypass', 'on', true)")
    op.execute(
        "UPDATE support_ticket SET stage = CASE status WHEN 'checking' THEN 'triage' WHEN 'answered' THEN 'answered' "
        "WHEN 'fixed' THEN 'closed' WHEN 'resolved' THEN 'closed' ELSE 'received' END"
    )
    with op.batch_alter_table("faq_item") as b:
        b.add_column(sa.Column("version", sa.Integer(), nullable=False, server_default="0"))
        b.add_column(sa.Column("draft_question", sa.Text(), nullable=True))
        b.add_column(sa.Column("draft_answer", sa.Text(), nullable=True))
    op.execute("UPDATE faq_item SET version = 1 WHERE published")
    if pg:
        op.execute("SELECT set_config('dana.bypass', '', true)")


def downgrade() -> None:
    with op.batch_alter_table("faq_item") as b:
        b.drop_column("draft_answer")
        b.drop_column("draft_question")
        b.drop_column("version")
    with op.batch_alter_table("support_ticket") as b:
        b.drop_constraint("ck_support_ticket_triage", type_="check")
        b.drop_constraint("ck_support_ticket_stage", type_="check")
        b.drop_column("triage")
        b.drop_column("assignee")
        b.drop_column("stage")
