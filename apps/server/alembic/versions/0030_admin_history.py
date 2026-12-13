"""관리자 웹 A1(계획서 v4.0 DB-ADM-03 · 04 · 05, 데이터 사전 v4.8): 운영 이력 표.

- job_run: 작업 실행 이력(tick · 약 배치 · 비용 읽기 · 관리자 다시 돌리기). 처리 범위 · 실행 주체 · 중복 방지 키.
- push_log: 푸시 결과(기기 · 종류 · 성공 · FCM 사유 코드). 토큰 · 내용 없음.
- event_trace: 사건 추적 서버 단계(사건 ID · 단계 · 기기 · 시각 · 결과 · 참조). 기록 내용 없음.
- device.last_pull_seq · last_pull_at: 폰이 마지막으로 받아 간 seq와 때.
- household_alias: care_link로 이어진 사람 묶음의 바뀌지 않는 가명(H-xxx). 기준 사람(챙김 받는 사람) 하나에 한 줄.
- error_tally: 서버 오류 건수(시간 · 코드 · 경로 묶음). 희성님 12/13 18:32 카드 A(상태판 5xx · ER-14).
보관 90일(tick이 지움). 모두 서버 전용 표라 폰 DB · 사본에는 영향 없음.

Revision ID: 0030
Revises: 0029
"""

import sqlalchemy as sa
from alembic import op

revision = "0030"
down_revision = "0029"
branch_labels = None
depends_on = None


def _tz() -> sa.DateTime:
    return sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "job_run",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("job", sa.String(20), nullable=False),
        sa.Column("source", sa.String(20), nullable=True),
        sa.Column("started_at", _tz(), nullable=False),
        sa.Column("ended_at", _tz(), nullable=True),
        sa.Column("result", sa.String(10), nullable=False, server_default="running"),
        sa.Column("error_code", sa.String(40), nullable=True),
        sa.Column("range_from", sa.Integer(), nullable=True),
        sa.Column("range_to", sa.Integer(), nullable=True),
        sa.Column("rows_done", sa.Integer(), nullable=True),
        sa.Column("summary", sa.String(400), nullable=True),
        sa.Column("run_by", sa.String(10), nullable=False, server_default="schedule"),
        sa.Column("admin_id", sa.Uuid(as_uuid=False), sa.ForeignKey("admin_user.id"), nullable=True),
        sa.Column("dedupe_key", sa.String(80), nullable=True),
        sa.UniqueConstraint("dedupe_key", name="uq_job_run_dedupe_key"),
        sa.CheckConstraint("job IN ('tick', 'drugs', 'cost')", name="ck_job_run_job"),
        sa.CheckConstraint("result IN ('running', 'ok', 'partial', 'fail', 'skipped')", name="ck_job_run_result"),
        sa.CheckConstraint("run_by IN ('schedule', 'admin')", name="ck_job_run_run_by"),
    )
    op.create_index("ix_job_run_started_at", "job_run", ["started_at"])
    op.create_table(
        "push_log",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("at", _tz(), nullable=False),
        sa.Column("device_id", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("ok", sa.Boolean(), nullable=False),
        sa.Column("reason", sa.String(60), nullable=True),
        sa.Column("event_id", sa.String(80), nullable=True),
    )
    op.create_index("ix_push_log_at", "push_log", ["at"])
    op.create_index("ix_push_log_device_id", "push_log", ["device_id"])
    op.create_index("ix_push_log_event_id", "push_log", ["event_id"])
    op.create_table(
        "event_trace",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("event_id", sa.String(80), nullable=False),
        sa.Column("step", sa.String(30), nullable=False),
        sa.Column("device_id", sa.Uuid(as_uuid=False), sa.ForeignKey("device.id"), nullable=True),
        sa.Column("at", _tz(), nullable=False),
        sa.Column("result", sa.String(10), nullable=False),
        sa.Column("ref", sa.String(80), nullable=True),
        sa.Column("late_min", sa.Integer(), nullable=True),
        sa.CheckConstraint("result IN ('ok', 'fail')", name="ck_event_trace_result"),
    )
    op.create_index("ix_event_trace_event_id", "event_trace", ["event_id"])
    op.create_index("ix_event_trace_at", "event_trace", ["at"])
    with op.batch_alter_table("device") as b:
        b.add_column(sa.Column("last_pull_seq", sa.BigInteger(), nullable=True))
        b.add_column(sa.Column("last_pull_at", _tz(), nullable=True))
    op.create_table(
        "household_alias",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("alias", sa.String(10), nullable=False),
        sa.Column("person_id", sa.Uuid(as_uuid=False), sa.ForeignKey("person.id"), nullable=False),
        sa.Column("created_at", _tz(), nullable=False),
        sa.UniqueConstraint("alias", name="uq_household_alias_alias"),
        sa.UniqueConstraint("person_id", name="uq_household_alias_person_id"),
    )
    op.create_table(
        "error_tally",
        sa.Column("hour", _tz(), nullable=False),
        sa.Column("code", sa.String(20), nullable=False),
        sa.Column("route", sa.String(40), nullable=False),
        sa.Column("count", sa.Integer(), nullable=False, server_default="0"),
        sa.PrimaryKeyConstraint("hour", "code", "route", name="pk_error_tally"),
    )


def downgrade() -> None:
    op.drop_table("error_tally")
    op.drop_table("household_alias")
    with op.batch_alter_table("device") as b:
        b.drop_column("last_pull_at")
        b.drop_column("last_pull_seq")
    op.drop_table("event_trace")
    op.drop_table("push_log")
    op.drop_table("job_run")
