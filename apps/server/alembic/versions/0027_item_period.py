"""A-2 약마다 기간(희성님 12/13 11:24 '나' · 11:28 방식 1, 데이터 사전 v4.5).

- schedule_item.starts_date: 이 때에 이 약을 먹기 시작한 날(null = 일정 시작과 같음)
- schedule_item.ends_date: 이 약을 마지막으로 먹는 날(그날 포함, null = 약이 떨어질 때까지)
약 하나만 그만 먹기(M9) · 새 처방으로 바꾸기(MN33)는 이 칸만 채운다. medication.ends_date는 '약 떨어지는 날'(계산값).

옮기기: 예전에 '그만 먹음'(med_change end, medication_id 있음)으로 끝날을 앞당긴 약은 그 끝날을 일정 줄에도 적는다
(약의 끝날은 그대로 둬도 '둘 중 이른 날'로 같게 보임). 폰은 표가 바뀌어 사본을 새로 받는다.

Revision ID: 0027
Revises: 0026
"""

import sqlalchemy as sa
from alembic import op

revision = "0027"
down_revision = "0026"
branch_labels = None
depends_on = None

STOPPED = """
    SELECT DISTINCT medication_id FROM med_change
    WHERE kind = 'end' AND medication_id IS NOT NULL AND deleted_at IS NULL
"""


def upgrade() -> None:
    with op.batch_alter_table("schedule_item") as b:
        b.add_column(sa.Column("starts_date", sa.Date(), nullable=True))
        b.add_column(sa.Column("ends_date", sa.Date(), nullable=True))
    conn = op.get_bind()
    stopped = [r[0] for r in conn.execute(sa.text(STOPPED))]
    for mid in stopped:
        med = conn.execute(sa.text("SELECT ends_date FROM medication WHERE id = :m"), {"m": mid}).first()
        if med is None or med.ends_date is None:
            continue
        conn.execute(
            sa.text("UPDATE schedule_item SET ends_date = :d WHERE medication_id = :m AND ends_date IS NULL"),
            {"d": med.ends_date, "m": mid},
        )


def downgrade() -> None:
    with op.batch_alter_table("schedule_item") as b:
        b.drop_column("ends_date")
        b.drop_column("starts_date")
