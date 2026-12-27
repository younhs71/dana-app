"""D-1226-54 자료 바로잡기: 함께 쓰는 일정이 다른 묶음의 약보다 먼저 끝나던 것(희성님 승인 2026-12-27).

같은 때에 따로 넣은 처방은 일정 하나를 함께 쓰는데, 나중 처방이 더 짧으면 일정의 끝나는 날이 앞당겨졌다.
- 일정의 끝나는 날을 다른 묶음 약 가운데 가장 늦게 끝나는 날(끝이 없으면 비움)로 늘린다
- 일정 묶음의 약은 늘리기 전과 같게: 새 끝까지 따라가지 않도록 약 줄 끝나는 날에 예전 값을 적는다
- 판 · 순번을 올려 폰이 받아 가고, 바꾸기 전 값은 admin_audit(action=data_fix)에 남긴다
표 모양은 바꾸지 않는다. 내리기는 하지 않는다(남긴 값으로 손으로 되돌린다).

Revision ID: 0068
Revises: 0067
"""

import uuid
from datetime import UTC, date, datetime, timedelta, timezone

import sqlalchemy as sa
from alembic import op

revision = "0068"
down_revision = "0067"
branch_labels = None
depends_on = None


def _table(name: str, *cols: str) -> sa.TableClause:
    return sa.table(name, *(sa.column(c) for c in cols))


_SYNC = ("id", "version", "seq", "updated_at", "deleted_at")
_S = _table("dose_schedule", *_SYNC, "bundle_id", "ends_date")
_I = _table("schedule_item", *_SYNC, "schedule_id", "medication_id", "ends_date")
_M = _table("medication", "id", "bundle_id", "ends_date", "deleted_at")
_B = _table("med_bundle", "id", "status", "deleted_at")
_COUNTER = _table("sync_counter", "id", "value")
_AUDIT = _table("admin_audit", "id", "at", "action", "target", "reason", "result")


def _day(v: object) -> date | None:
    return date.fromisoformat(v) if isinstance(v, str) else v  # SQLite는 글로 돌려준다


def _change(conn: sa.Connection, t: sa.TableClause, row_id: object, ends: date | None, note: str) -> None:
    seq = conn.execute(
        _COUNTER.update().where(_COUNTER.c.id == 1).values(value=_COUNTER.c.value + 1).returning(_COUNTER.c.value)
    ).scalar_one()
    now = datetime.now(UTC)
    value = sa.bindparam("ends", ends, sa.Date())
    conn.execute(
        t.update()
        .where(t.c.id == row_id)
        .values(
            ends_date=value, version=t.c.version + 1, seq=seq, updated_at=sa.bindparam("at", now, sa.DateTime(True))
        )
    )
    conn.execute(
        _AUDIT.insert().values(
            id=str(uuid.uuid4()),
            at=sa.bindparam("at", now, sa.DateTime(True)),
            action="data_fix",
            target=str(row_id),
            reason=f"D-1226-54 {note}",
            result="ok",
        )
    )


def fix(conn: sa.Connection, today: date) -> int:
    """고친 일정 수"""
    rows = conn.execute(
        sa.select(
            _S.c.id,
            _S.c.bundle_id,
            _S.c.ends_date,
            _I.c.id.label("item_id"),
            _M.c.bundle_id.label("med_bundle_id"),
            _M.c.ends_date.label("med_ends"),
            _B.c.status,
            _B.c.deleted_at.label("bundle_deleted"),
        )
        .select_from(_S)
        .join(_I, _I.c.schedule_id == _S.c.id)
        .join(_M, _M.c.id == _I.c.medication_id)
        .join(_B, _B.c.id == _M.c.bundle_id)
        .where(
            _S.c.deleted_at.is_(None),
            _S.c.ends_date.is_not(None),
            _I.c.deleted_at.is_(None),
            _I.c.ends_date.is_(None),
            _M.c.deleted_at.is_(None),
        )
    ).all()
    schedules: dict = {}
    for r in rows:
        schedules.setdefault(r.id, []).append(r)
    fixed = 0
    for schedule_id, items in schedules.items():
        old = _day(items[0].ends_date)
        own = items[0].bundle_id
        later = [
            _day(r.med_ends)
            for r in items
            if r.med_bundle_id != own
            and r.status == "active"
            and r.bundle_deleted is None
            and (r.med_ends is None or (_day(r.med_ends) >= today and _day(r.med_ends) > old))
        ]
        if not later:
            continue
        new = None if None in later else max(later)
        for r in items:
            if r.med_bundle_id == own and (r.med_ends is None or _day(r.med_ends) > old):
                _change(conn, _I, r.item_id, old, f"약 줄 끝나는 날 없음 → {old}")
        _change(conn, _S, schedule_id, new, f"일정 끝나는 날 {old} → {new or '없음'}")
        fixed += 1
    return fixed


def upgrade() -> None:
    conn = op.get_bind()
    if conn.dialect.name == "postgresql":
        conn.execute(sa.text("SELECT set_config('dana.bypass', 'on', true)"))
    today = datetime.now(timezone(timedelta(hours=9))).date()
    print(f"0068: 일정 {fix(conn, today)}건의 끝나는 날을 늘림")
    if conn.dialect.name == "postgresql":
        conn.execute(sa.text("SELECT set_config('dana.bypass', '', true)"))


def downgrade() -> None:
    pass
