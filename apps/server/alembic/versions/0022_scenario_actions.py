"""B4 시나리오 버튼 동작 이름(F-02, 데이터 사전 v4.3 '동작 이름') · 다나 소식 방 종류(chat_room.kind news, AQ-04).

전: scenario_def.buttons = ["지금 적기", ...] — 앱이 버튼 글자로 갈 화면을 정해서 관리자가 문구만 바꿔도 버튼이 아무 데도 안 갔다.
뒤: scenario_def.buttons = [{"label": "지금 적기", "action": "open_night_close"}, ...] — 앱은 action으로만 움직인다.
같은 동작인데 고른 값이 다른 버튼(SC04 오늘 저녁부터 · 내일 아침부터)은 "arg"로 나눈다.
바꾼 줄은 seq · version을 올려 폰이 다시 받게 한다(전역 표).

Revision ID: 0022
Revises: 0021
"""

import json

import sqlalchemy as sa
from alembic import op

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None

C = "close_no_record"
# 코드 → [(글자, 동작 이름, arg)] — 글자는 지금 서버 문구 그대로(B5 · 0003~0008)
ACTIONS: dict[str, list[tuple[str, str, str | None]]] = {
    "SC01": [("괜찮아요", C, None), ("불편해요", "open_symptom", None)],
    "SC02": [
        ("나아졌어요", "prn_recheck", "better"),
        ("그대로예요", "prn_recheck", "same"),
        ("더 아파요", "open_symptom", None),
    ],
    "SC03": [("시간 바꾸기", "change_time", None), ("대신 적기", "proxy_record", None), ("그대로 둘게요", C, None)],
    "SC04": [
        ("오늘 저녁부터", "pick_start_date", "tonight"),
        ("내일 아침부터", "pick_start_date", "tomorrow"),
        ("날짜 고르기", "pick_start_date", None),
    ],
    "SC05": [("넣어 둘게요", "add_to_sheet", None), ("괜찮아요", C, None)],
    "SC06": [("지난 기록", "open_records", None), ("알았어요", C, None)],
    "SC07": [("지금 적기", "open_night_close", None), ("괜찮아요", C, None), ("당분간 알림 쉬기", "pause_alarm", None)],
    "SC08": [("그대로예요", C, None), ("바뀌었어요", "add_med", None)],
    "SC09": [("한 장 보기", "open_sheet", None), ("나중에", C, None)],
    "SC12": [("고치기", "open_phone_settings", None), ("나중에", C, None)],
    "SC13": [("다시 보내기", "resend_invite", None), ("코드 보기", "resend_invite", "code"), ("나중에", C, None)],
    "SC14": [("볼게요", "open_visit", None), ("나중에", C, None)],
    "SC15": [("새 약 넣기", "add_med", None), ("그만 먹어요", "stop_med", None), ("알았어요", C, None)],
    "SC16": [("진료 한 장에 넣기", "add_to_sheet", None), ("괜찮아요", C, None)],
}

T = sa.table(
    "scenario_def",
    sa.column("code", sa.Text),
    sa.column("buttons", sa.JSON),
    sa.column("seq", sa.BigInteger),
    sa.column("version", sa.Integer),
)
COUNTER = sa.table("sync_counter", sa.column("id"), sa.column("value"))


def _labels(raw: object) -> list[str]:
    items = json.loads(raw) if isinstance(raw, str) else (raw or [])
    return [b["label"] if isinstance(b, dict) else str(b) for b in items]


def _rewrite(to_objects: bool) -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.select(T.c.code, T.c.buttons, T.c.version)).all()
    seq = bind.execute(sa.select(COUNTER.c.value).where(COUNTER.c.id == 1)).scalar_one()
    for code, raw, version in rows:
        labels = _labels(raw)
        if to_objects:
            spec = {label: (action, arg) for label, action, arg in ACTIONS.get(code, [])}
            # 관리자가 글자를 바꿔 둔 경우에도 순서로 짝을 맞춘다(모르는 글자는 닫기)
            order = ACTIONS.get(code, [])
            new: list[dict] = []
            for i, label in enumerate(labels):
                action, arg = spec.get(label) or ((order[i][1], order[i][2]) if i < len(order) else (C, None))
                new.append({"label": label, "action": action, **({"arg": arg} if arg else {})})
        else:
            new = labels  # type: ignore[assignment]
        seq += 1
        bind.execute(T.update().where(T.c.code == code).values(buttons=new, seq=seq, version=(version or 1) + 1))
    bind.execute(COUNTER.update().where(COUNTER.c.id == 1).values(value=seq))


def upgrade() -> None:
    _rewrite(True)
    with op.batch_alter_table("chat_room") as b:
        b.drop_constraint("ck_chat_room_kind", type_="check")
        b.create_check_constraint("ck_chat_room_kind", "kind IN ('yeonami', 'family', 'news')")


def downgrade() -> None:
    op.execute("DELETE FROM chat_message WHERE room_id IN (SELECT id FROM chat_room WHERE kind = 'news')")
    op.execute("DELETE FROM chat_room WHERE kind = 'news'")
    with op.batch_alter_table("chat_room") as b:
        b.drop_constraint("ck_chat_room_kind", type_="check")
        b.create_check_constraint("ck_chat_room_kind", "kind IN ('yeonami', 'family')")
    _rewrite(False)
