"""Google 가입 · 쓰던 기록 불러오기(묶음 IDN-1, 설계 v4.1 5장 · 데이터 사전 v4.23, 희성님 12/25).

더하기만(실사용 중 — 기존 표 · 줄 · 칸 값은 바꾸지 않는다, 이관 없음):
- 새 표 3개(서버 전용, 폰 사본 없음): account(회원) · account_identity(인증수단, Google sub의 HMAC만) ·
  account_person(회원-사람 연결). 회원 줄은 Google을 연결하는 순간에만 생긴다. 모두 공통 4열(0048).
  살아 있는 줄 UNIQUE: (provider, subject_hash) · 회원당 제공자 1개 · person 1개 · MVP 회원 1 : 사람 1.
- invite에 Google 주소 초대 칸 5개(target_hash · target_hint · via · accepted_person · confirmed_at) —
  쓰는 것은 IDN-4. 원문 주소는 두지 않는다. invite.status에 accepted · declined 값.
- 값 더하기(CHECK 다시 만듦): transfer.method += account, device.revoke_reason += account,
  consent.kind += account(가입 동의 ⓪ 기록 자리).

내리기(downgrade)는 새 표 · 칸 · 값이 비어 있을 때만 한다. 줄이 하나라도 있으면 멈춘다(실사용 데이터 보호).

Revision ID: 0057
Revises: 0056
"""

import sqlalchemy as sa
from alembic import op

revision = "0057"
down_revision = "0056"
branch_labels = None
depends_on = None


def _four() -> list[sa.Column]:
    """공통 4열(0048): 만든 때 · 만든 사람 · 고친 때 · 고친 사람(사람 = person.id, 서버가 채움)"""
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("created_by", sa.Uuid(as_uuid=False), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), nullable=True),
    ]


def upgrade() -> None:
    op.create_table(
        "account",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("status", sa.String(10), nullable=False, server_default="active"),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        *_four(),
        sa.CheckConstraint("status IN ('active', 'closed')", name="ck_account_status"),
    )
    op.create_table(
        "account_identity",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column(
            "account_id",
            sa.Uuid(as_uuid=False),
            sa.ForeignKey("account.id", name="fk_account_identity_account"),
            nullable=False,
        ),
        sa.Column("provider", sa.String(20), nullable=False, server_default="google"),
        sa.Column("subject_hash", sa.String(64), nullable=False),
        sa.Column("email_hint", sa.LargeBinary(), nullable=True),
        sa.Column(
            "linked_device_id",
            sa.Uuid(as_uuid=False),
            sa.ForeignKey("device.id", name="fk_account_identity_device"),
            nullable=True,
        ),
        sa.Column("linked_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("last_auth_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoke_reason", sa.String(20), nullable=True),
        *_four(),
        sa.CheckConstraint("provider IN ('google')", name="ck_account_identity_provider"),
        sa.CheckConstraint(
            "revoke_reason IS NULL OR revoke_reason IN ('user', 'admin', 'erase')",
            name="ck_account_identity_revoke_reason",
        ),
    )
    live = sa.text("revoked_at IS NULL")
    op.create_index(
        "ux_account_identity_subject",
        "account_identity",
        ["provider", "subject_hash"],
        unique=True,
        postgresql_where=live,
        sqlite_where=live,
    )
    op.create_index(
        "ux_account_identity_account_provider",
        "account_identity",
        ["account_id", "provider"],
        unique=True,
        postgresql_where=live,
        sqlite_where=live,
    )
    op.create_table(
        "account_person",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column(
            "account_id",
            sa.Uuid(as_uuid=False),
            sa.ForeignKey("account.id", name="fk_account_person_account"),
            nullable=False,
        ),
        sa.Column(
            "person_id",
            sa.Uuid(as_uuid=False),
            sa.ForeignKey("person.id", name="fk_account_person_person"),
            nullable=False,
        ),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        *_four(),
    )
    alive = sa.text("ended_at IS NULL")
    op.create_index(
        "ux_account_person_person",
        "account_person",
        ["person_id"],
        unique=True,
        postgresql_where=alive,
        sqlite_where=alive,
    )
    # MVP 회원 1 : 사람 1(확산 단계 '보호자이면서 환자'에서 이 색인만 지운다)
    op.create_index(
        "ux_account_person_account",
        "account_person",
        ["account_id"],
        unique=True,
        postgresql_where=alive,
        sqlite_where=alive,
    )

    with op.batch_alter_table("invite") as b:
        b.add_column(sa.Column("target_hash", sa.Text(), nullable=True))
        b.add_column(sa.Column("target_hint", sa.LargeBinary(), nullable=True))
        b.add_column(sa.Column("via", sa.Text(), nullable=False, server_default="link"))
        b.add_column(sa.Column("accepted_person", sa.Uuid(as_uuid=False), nullable=True))
        b.add_column(sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True))
        b.create_check_constraint("ck_invite_via", "via IN ('link', 'account', 'request')")
        b.drop_constraint("ck_invite_status", type_="check")
        b.create_check_constraint(
            "ck_invite_status", "status IN ('open', 'used', 'expired', 'cancelled', 'accepted', 'declined')"
        )
        b.create_index("ix_invite_target_hash", ["target_hash"])
        b.create_foreign_key("fk_invite_accepted_person", "person", ["accepted_person"], ["id"])
    with op.batch_alter_table("transfer") as b:
        b.drop_constraint("ck_transfer_method", type_="check")
        b.create_check_constraint(
            "ck_transfer_method", "method IS NULL OR method IN ('qr', 'code', 'manual', 'family', 'account')"
        )
    with op.batch_alter_table("device") as b:
        b.drop_constraint("ck_device_revoke_reason", type_="check")
        b.create_check_constraint(
            "ck_device_revoke_reason",
            "revoke_reason IS NULL OR revoke_reason IN ('admin', 'transfer', 'erase', 'account')",
        )
    with op.batch_alter_table("consent") as b:
        b.drop_constraint("ck_consent_kind", type_="check")
        b.create_check_constraint(
            "ck_consent_kind", "kind IN ('share', 'sensitive', 'overseas', 'legal_rep', 'share_guardian', 'account')"
        )


def _used(sql: str) -> bool:
    return op.get_bind().execute(sa.text(sql)).first() is not None


def downgrade() -> None:
    # 실사용 데이터 보호: 새 표 · 칸 · 값에 줄이 있으면 내리지 않는다(지우는 이관은 하지 않음)
    for sql in (
        "SELECT 1 FROM account LIMIT 1",
        "SELECT 1 FROM account_identity LIMIT 1",
        "SELECT 1 FROM account_person LIMIT 1",
        "SELECT 1 FROM invite WHERE target_hash IS NOT NULL OR via <> 'link' OR accepted_person IS NOT NULL"
        " OR confirmed_at IS NOT NULL OR status IN ('accepted', 'declined') LIMIT 1",
        "SELECT 1 FROM transfer WHERE method = 'account' LIMIT 1",
        "SELECT 1 FROM device WHERE revoke_reason = 'account' LIMIT 1",
        "SELECT 1 FROM consent WHERE kind = 'account' LIMIT 1",
    ):
        if _used(sql):
            raise RuntimeError(f"0057 내리기 멈춤: 이미 쓰인 줄이 있음 ({sql})")
    with op.batch_alter_table("consent") as b:
        b.drop_constraint("ck_consent_kind", type_="check")
        b.create_check_constraint(
            "ck_consent_kind", "kind IN ('share', 'sensitive', 'overseas', 'legal_rep', 'share_guardian')"
        )
    with op.batch_alter_table("device") as b:
        b.drop_constraint("ck_device_revoke_reason", type_="check")
        b.create_check_constraint(
            "ck_device_revoke_reason", "revoke_reason IS NULL OR revoke_reason IN ('admin', 'transfer', 'erase')"
        )
    with op.batch_alter_table("transfer") as b:
        b.drop_constraint("ck_transfer_method", type_="check")
        b.create_check_constraint(
            "ck_transfer_method", "method IS NULL OR method IN ('qr', 'code', 'manual', 'family')"
        )
    with op.batch_alter_table("invite") as b:
        b.drop_constraint("fk_invite_accepted_person", type_="foreignkey")
        b.drop_index("ix_invite_target_hash")
        b.drop_constraint("ck_invite_status", type_="check")
        b.create_check_constraint("ck_invite_status", "status IN ('open', 'used', 'expired', 'cancelled')")
        b.drop_constraint("ck_invite_via", type_="check")
        for c in ("confirmed_at", "accepted_person", "via", "target_hint", "target_hash"):
            b.drop_column(c)
    op.drop_table("account_person")
    op.drop_table("account_identity")
    op.drop_table("account")
