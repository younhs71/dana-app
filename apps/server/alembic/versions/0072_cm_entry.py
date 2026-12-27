"""모임 들어가기(COM-2 나, 요구사항 v4.35 FR-COM-012 · 013 · 027 · 028 · 데이터 사전 v4.46).

더하기만(실사용 중 — 기존 줄의 값은 바꾸지 않는다, 이관 없음). 모두 서버 전용이라 폰 DB · APK 영향 없음:
- 새 표 cm_stage_value와 단계별 처음 값 27줄
- 새 칸 cm_board.ord(0) · cm_request.group_id(비움)
- cm_profile.intro를 비울 수 있게(1 · 2단계에는 꼭 쓰는 칸이 아님), cm_group.kind에 all 더함
- 다나 모두의 방 · 다나 또래 방 한 줄씩(스위치가 꺼져 있어 시험 가구에만 보인다)

내리기(downgrade)는 이 판에서 새로 생긴 값을 아무도 안 썼을 때만 한다(실사용 데이터 보호).

Revision ID: 0072
Revises: 0071
"""

from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision = "0072"
down_revision = "0071"
branch_labels = None
depends_on = None

# 설정 키: (1 파일럿, 2 열린 시범, 3 정식). 0 = 제한 없음 · 끔
STAGES = {
    "cm_join_days": (0, 0, 3),
    "cm_new_days": (0, 0, 3),
    "cm_profile_need": (1, 2, 3),
    "cm_room_active_max": (0, 30, 30),
    "cm_room_total_max": (0, 100, 100),
    "cm_repeat_max": (0, 3, 3),
    "cm_vote_member_days": (0, 0, 7),
    "cm_vote_daily_max": (0, 0, 3),
    "cm_peer_linked": (0, 0, 1),
}
# (이름, 나이대, 게시판 번호, 모임 번호, 대화방 번호)
EVERYONE = (
    (
        "다나 모두의 방",
        "adult",
        "c0a10001-0000-4000-8000-000000000001",
        "c0a10001-0000-4000-8000-000000000002",
        "c0a10001-0000-4000-8000-000000000003",
    ),
    (
        "다나 또래 방",
        "teen",
        "c0a10002-0000-4000-8000-000000000001",
        "c0a10002-0000-4000-8000-000000000002",
        "c0a10002-0000-4000-8000-000000000003",
    ),
)
_OLD = "kind IN ('patient', 'family', 'peer')"
_NEW = "kind IN ('patient', 'family', 'peer', 'all')"


def _kinds(rule: str) -> None:
    with op.batch_alter_table("cm_group") as b:
        b.drop_constraint("ck_cm_group_kind", type_="check")
        b.create_check_constraint("ck_cm_group_kind", rule)


def _put(name: str, *lines: dict) -> None:
    now = datetime.now(UTC)
    full = [{**x, "created_at": now, "updated_at": now} for x in lines]
    uid = sa.Uuid(as_uuid=False)
    kinds = {"id": uid, "board_id": uid, "group_id": uid, "created_at": sa.DateTime(timezone=True)}
    kinds |= {"updated_at": sa.DateTime(timezone=True), "opened_at": sa.DateTime(timezone=True)}
    op.bulk_insert(sa.table(name, *(sa.column(c, kinds.get(c)) for c in full[0])), full)


def upgrade() -> None:
    op.create_table(
        "cm_stage_value",
        sa.Column("stage", sa.SmallInteger(), primary_key=True, autoincrement=False),
        sa.Column("key", sa.String(40), primary_key=True),
        sa.Column("value", sa.String(40), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_by", sa.Uuid(as_uuid=False), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), nullable=True),
        sa.CheckConstraint("stage IN (1, 2, 3)", name="ck_cm_stage_value_stage"),
    )
    _put(
        "cm_stage_value",
        *({"stage": n, "key": key, "value": str(v)} for key, values in STAGES.items() for n, v in enumerate(values, 1)),
    )
    op.add_column("cm_board", sa.Column("ord", sa.SmallInteger(), nullable=False, server_default="0"))
    with op.batch_alter_table("cm_request") as b:
        b.add_column(sa.Column("group_id", sa.Uuid(as_uuid=False), nullable=True))
        b.create_foreign_key("fk_cm_request_group", "cm_group", ["group_id"], ["id"])
    op.create_index("ix_cm_request_group", "cm_request", ["group_id"])
    with op.batch_alter_table("cm_profile") as b:
        b.alter_column("intro", existing_type=sa.LargeBinary(), nullable=True)
    _kinds(_NEW)
    for name, band, board, group, room in EVERYONE:
        _put("cm_board", {"id": board, "name": name, "ord": 0})
        _put(
            "cm_group",
            {
                "id": group,
                "board_id": board,
                "kind": "all",
                "age_band": band,
                "name": name,
                "status": "open",
                "opened_at": datetime.now(UTC),
            },
        )
        _put("cm_room", {"id": room, "group_id": group, "ord": 0, "status": "open", "active_max": 0, "total_max": 0})


def downgrade() -> None:
    bind = op.get_bind()
    members, asks = (
        sa.table("cm_member", sa.column("group_id", sa.Uuid(as_uuid=False))),
        sa.table("cm_request", sa.column("group_id", sa.Uuid(as_uuid=False))),
    )
    seeds = [group for *_, group, _ in EVERYONE]
    used = (
        sa.select(sa.literal(1)).select_from(members).where(members.c.group_id.in_(seeds)).limit(1),
        sa.select(sa.literal(1)).select_from(asks).where(asks.c.group_id.is_not(None)).limit(1),
        sa.text("SELECT 1 FROM cm_profile WHERE intro IS NULL LIMIT 1"),
    )
    if any(bind.execute(q).first() is not None for q in used):
        raise RuntimeError("0072 내리기 멈춤: 이미 쓰인 줄이 있음")
    uid = sa.Uuid(as_uuid=False)
    for name, at in (("cm_room", 4), ("cm_group", 3), ("cm_board", 2)):
        t = sa.table(name, sa.column("id", uid))
        op.execute(t.delete().where(t.c.id.in_([x[at] for x in EVERYONE])))
    _kinds(_OLD)
    with op.batch_alter_table("cm_profile") as b:
        b.alter_column("intro", existing_type=sa.LargeBinary(), nullable=False)
    op.drop_index("ix_cm_request_group", "cm_request")
    with op.batch_alter_table("cm_request") as b:
        b.drop_constraint("fk_cm_request_group", type_="foreignkey")
        b.drop_column("group_id")
    op.drop_column("cm_board", "ord")
    op.drop_table("cm_stage_value")
