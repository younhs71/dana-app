"""새 폰으로 옮기기 두 단계와 이전 폰의 허락(WDR-2, 개발 계획서 v4.1 · 데이터 사전 v4.53 · FR-PLT-025 · 033).

더하기만(실사용 중 — 기존 표 · 줄 · 칸 값은 바꾸지 않는다, 이관 없음, 폰 DB 영향 없음):
- device: 옮기는 중인 새 폰의 마칠 기한, 폰이 알려 준 약 알람 상태 넷
- transfer: 새 폰이 받은 때, 견줄 개수, 멈춘 단계와 까닭, 이전 폰에 물은 때와 허락
- 값 더하기(CHECK 다시 만듦): device.revoke_reason += expired, transfer.status += received · failed

내리기(downgrade)는 새 값을 쓴 줄이 없을 때만 한다(값을 바꾸지 않는다).

Revision ID: 0080
Revises: 0078
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0080"
down_revision = "0078"
branch_labels = None
depends_on = None

AT = sa.DateTime(timezone=True)
DEVICE = (
    ("moving_until", AT),
    ("notify_ok", sa.Boolean()),
    ("exact_ok", sa.Boolean()),
    ("alarm_next_ok", sa.Boolean()),
    ("alarm_checked_at", AT),
)
TRANSFER = (
    ("received_at", AT),
    ("count_json", sa.JSON().with_variant(JSONB(), "postgresql")),
    ("fail_step", sa.String(10)),
    ("fail_code", sa.String(10)),
    ("asked_at", AT),
    ("allowed_at", AT),
    ("allowed_how", sa.String(10)),
)
REASONS = ("admin", "transfer", "erase", "account")
STATUSES = ("pending", "open", "used", "cancelled", "expired")
CHECKS = {
    "ck_transfer_fail_step": ("fail_step", ("receive", "count", "alarm", "finish")),
    "ck_transfer_fail_code": ("fail_code", ("expired", "mismatch", "network", "cancelled")),
    "ck_transfer_allowed_how": ("allowed_how", ("old_phone", "family")),
}


def _in(col: str, values: tuple[str, ...], *, null: bool = True) -> str:
    said = f"{col} IN ({', '.join(repr(v) for v in values)})"
    return f"{col} IS NULL OR {said}" if null else said


def upgrade() -> None:
    with op.batch_alter_table("device") as b:
        for name, kind in DEVICE:
            b.add_column(sa.Column(name, kind, nullable=True))
        b.drop_constraint("ck_device_revoke_reason", type_="check")
        b.create_check_constraint("ck_device_revoke_reason", _in("revoke_reason", (*REASONS, "expired")))
    with op.batch_alter_table("transfer") as b:
        for name, kind in TRANSFER:
            b.add_column(sa.Column(name, kind, nullable=True))
        b.drop_constraint("ck_transfer_status", type_="check")
        b.create_check_constraint("ck_transfer_status", _in("status", (*STATUSES, "received", "failed"), null=False))
        for name, (col, values) in CHECKS.items():
            b.create_check_constraint(name, _in(col, values))
    op.create_index("ix_transfer_from_device_id", "transfer", ["from_device_id"])
    op.create_index("ix_transfer_to_device_id", "transfer", ["to_device_id"])


def downgrade() -> None:
    for q in (
        "SELECT 1 FROM device WHERE moving_until IS NOT NULL LIMIT 1",
        "SELECT 1 FROM transfer WHERE status IN ('received', 'failed') LIMIT 1",
    ):
        if op.get_bind().execute(sa.text(q)).first() is not None:
            raise RuntimeError("0080 내리기 멈춤: 두 단계로 옮긴 폰이 있음")
    op.drop_index("ix_transfer_to_device_id", "transfer")
    op.drop_index("ix_transfer_from_device_id", "transfer")
    with op.batch_alter_table("transfer") as b:
        for name in CHECKS:
            b.drop_constraint(name, type_="check")
        b.drop_constraint("ck_transfer_status", type_="check")
        b.create_check_constraint("ck_transfer_status", _in("status", STATUSES, null=False))
        for name, _ in reversed(TRANSFER):
            b.drop_column(name)
    with op.batch_alter_table("device") as b:
        b.drop_constraint("ck_device_revoke_reason", type_="check")
        b.create_check_constraint("ck_device_revoke_reason", _in("revoke_reason", REASONS))
        for name, _ in reversed(DEVICE):
            b.drop_column(name)
