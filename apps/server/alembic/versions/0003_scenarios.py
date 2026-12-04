"""시나리오 정의(데이터모델 D4: 문구·켜짐·순위는 데이터, 조건은 코드). B5 SC01~SC13 문구 그대로.

Revision ID: 0003
Revises: 0002
"""

import uuid
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

# (code, 우선순위 1 중요 증상 > 2 보호자 기록 없음 > 3 몸 묻기 > 4 준비·진료 > 5 돌아보기, 대상, 조용한 시간 예외, 문구, 버튼)
SCENARIOS = [
    ("SC01", 3, "person", False, "새 약 먹고 나서 몸은 괜찮아요?", ["괜찮아요", "불편해요"]),
    ("SC02", 3, "person", False, "아까 먹은 약, 지금은 어때요?", ["나아졌어요", "그대로예요", "더 아파요"]),
    (
        "SC03",
        2,
        "guardian",
        False,
        "{name} · {slot} 기록이 이틀째 없어요",
        ["시간 바꾸기", "대신 적기", "그대로 둘게요"],
    ),
    ("SC04", 4, "person", False, "새 약은 언제부터 먹나요?", ["오늘 저녁부터", "내일 아침부터", "날짜 고르기"]),
    (
        "SC05",
        5,
        "person",
        False,
        "요즘 {place} 기록이 사흘 중 이틀 있어요. 다음 진료 때 보여 줄 한 장에 넣어 둘까요?",
        ["넣어 둘게요", "괜찮아요"],
    ),
    ("SC06", 5, "guardian", False, "{name} 오늘", ["지난 기록", "알았어요"]),
    ("SC07", 3, "person", False, "이틀 동안 기록이 없어요. 괜찮으세요?", ["지금 적기", "괜찮아요", "당분간 알림 쉬기"]),
    ("SC08", 4, "person", False, "진료 잘 다녀왔어요? 약이 바뀌었나요?", ["그대로예요", "바뀌었어요"]),
    ("SC09", 5, "person", False, "4주 기록이 모였어요. 한 장으로 볼까요?", ["한 장 보기", "나중에"]),
    ("SC10", 2, "person", False, "{guardian}가 대신 적어서 닫혔어요", []),
    ("SC11", 4, "guardian", False, "{name}가 보낸 말", []),
    ("SC12", 4, "person", False, "알림이 늦게 올 수 있어요", ["고치기", "나중에"]),
    ("SC13", 4, "person", False, "{guardian}가 아직 초대를 열지 않았어요", ["다시 보내기", "코드 보기", "나중에"]),
]


def upgrade() -> None:
    now = datetime.now(UTC)
    t = sa.table(
        "scenario_def",
        sa.column("id", sa.Uuid(as_uuid=False)),
        sa.column("version", sa.Integer),
        sa.column("seq", sa.BigInteger),
        sa.column("created_at", sa.DateTime(timezone=True)),
        sa.column("updated_at", sa.DateTime(timezone=True)),
        sa.column("code", sa.Text),
        sa.column("priority", sa.SmallInteger),
        sa.column("target", sa.Text),
        sa.column("text_version", sa.Text),
        sa.column("text", sa.Text),
        sa.column("buttons", sa.JSON),
        sa.column("enabled", sa.Boolean),
        sa.column("bypass_quiet", sa.Boolean),
    )
    bind = op.get_bind()
    counter = sa.table("sync_counter", sa.column("id"), sa.column("value"))
    base = bind.execute(sa.select(counter.c.value).where(counter.c.id == 1)).scalar_one()
    rows = [
        {
            "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"dana/scenario/{code}")),
            "version": 1,
            "seq": base + i + 1,
            "created_at": now,
            "updated_at": now,
            "code": code,
            "priority": prio,
            "target": target,
            "text_version": "b5-1.0",
            "text": text,
            "buttons": buttons,
            "enabled": True,
            "bypass_quiet": bypass,
        }
        for i, (code, prio, target, bypass, text, buttons) in enumerate(SCENARIOS)
    ]
    op.bulk_insert(t, rows)
    bind.execute(counter.update().where(counter.c.id == 1).values(value=base + len(rows)))


def downgrade() -> None:
    op.execute("DELETE FROM scenario_def")
