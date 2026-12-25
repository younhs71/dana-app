"""Google 주소로 가족 초대(묶음 IDN-4, 설계 v4.1 4.4 · 데이터 사전 v4.25).

더하기만(실사용 중 — 기존 표 · 줄 · 칸 값은 바꾸지 않는다, 이관 없음, 폰 DB 영향 없음):
- invite 칸 5개: accepted_subject(수락한 Google 계정의 sub HMAC) · alert_mode(F2 약 알림 처음 값) ·
  other_person · pick_person · kept_person(양쪽에 기록이 있을 때 고르기 XM · XMC).
  마지막 확인(ACK) 전에는 사람 · 회원 · 관계 줄을 만들지 않으므로 그때 쓸 값을 초대 줄에 둔다.
- account_identity.email_hash: 이미 가입한 사람에게 온 주소 초대를 맞추는 값(HMAC, 원문 없음).
  0057 때 가입한 줄은 비어 있고, 그 사람이 다음에 Google을 확인할 때 채운다.

내리기(downgrade)는 새 칸이 비어 있을 때만 한다(실사용 데이터 보호).

Revision ID: 0058
Revises: 0057
"""

import sqlalchemy as sa
from alembic import op

revision = "0058"
down_revision = "0057"
branch_labels = None
depends_on = None

PEOPLE = ("other_person", "pick_person", "kept_person")


def upgrade() -> None:
    with op.batch_alter_table("invite") as b:
        b.add_column(sa.Column("accepted_subject", sa.Text(), nullable=True))
        b.add_column(sa.Column("alert_mode", sa.Text(), nullable=True))
        for c in PEOPLE:
            b.add_column(sa.Column(c, sa.Uuid(as_uuid=False), nullable=True))
            b.create_foreign_key(f"fk_invite_{c}", "person", [c], ["id"])
        b.create_check_constraint(
            "ck_invite_alert_mode", "alert_mode IS NULL OR alert_mode IN ('missed', 'every', 'off')"
        )
    with op.batch_alter_table("account_identity") as b:
        b.add_column(sa.Column("email_hash", sa.String(64), nullable=True))
        b.create_index("ix_account_identity_email_hash", ["email_hash"])


def downgrade() -> None:
    for sql in (
        "SELECT 1 FROM invite WHERE accepted_subject IS NOT NULL OR alert_mode IS NOT NULL OR other_person IS NOT NULL"
        " OR pick_person IS NOT NULL OR kept_person IS NOT NULL LIMIT 1",
        "SELECT 1 FROM account_identity WHERE email_hash IS NOT NULL LIMIT 1",
    ):
        if op.get_bind().execute(sa.text(sql)).first() is not None:
            raise RuntimeError(f"0058 내리기 멈춤: 이미 쓰인 줄이 있음 ({sql})")
    with op.batch_alter_table("account_identity") as b:
        b.drop_index("ix_account_identity_email_hash")
        b.drop_column("email_hash")
    with op.batch_alter_table("invite") as b:
        b.drop_constraint("ck_invite_alert_mode", type_="check")
        for c in PEOPLE:
            b.drop_constraint(f"fk_invite_{c}", type_="foreignkey")
            b.drop_column(c)
        b.drop_column("alert_mode")
        b.drop_column("accepted_subject")
