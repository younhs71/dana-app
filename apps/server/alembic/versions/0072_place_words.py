"""아픈 곳 고르기(명세 v4.110 · 데이터 사전 '아픈 곳 고르기' · FR-SYT-001~008).

더하기만(실사용 중 — 기존 표 · 줄 · 칸 값은 바꾸지 않는다, 이관 없음). 모두 서버 전용이라 폰 DB · APK 영향 없음:
- place_word: 아픈 곳 말 사전(처음 말은 dana.places.FIRST_WORDS). place_word_condition: 병 · 묶음에 이은 말(비어 있음)
- drug_item.place_words: 허가 문서에 적힌 말(밤 배치가 채움)
- scenario_def 두 줄 SC19 · SC20. 스위치 place_pick이 꺼진 폰은 쓰지 않는다

내리기(downgrade)는 병에 이은 말이 비어 있을 때만 한다(운영자가 넣은 자료 보호).

Revision ID: 0072
Revises: 0071
"""

import uuid
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from dana.places import FIRST_WORDS, first_row

revision = "0072"
down_revision = "0071"
branch_labels = None
depends_on = None

SCENARIOS = (
    (
        "SC19",
        "일주일 동안 이런 곳을 적으셨어요\n{places}\n자주 아픈 곳으로 등록하면 기록할 때 맨 앞에 보여 드려요",
        [("등록하기", "register_places"), ("골라서 등록", "pick_places"), ("나중에 할게요", "later")],
    ),
    (
        "SC20",
        "적을 곳을 {n}개 더해 둘까요?\n{places}\n새 약의 허가 문서에 적힌 말이에요. 꼭 생긴다는 뜻은 아니에요",
        [("더하기", "add_places"), ("괜찮아요", "hide_places")],
    ),
)


def _json() -> sa.types.TypeEngine:
    return sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def _common() -> tuple[sa.Column, ...]:
    return (
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_by", sa.Uuid(as_uuid=False), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(as_uuid=False), nullable=True),
    )


def upgrade() -> None:
    now = datetime.now(UTC)
    word = op.create_table(
        "place_word",
        sa.Column("code", sa.String(20), primary_key=True),
        sa.Column("name", sa.String(20), nullable=False),
        sa.Column("kid_name", sa.String(30), nullable=True),
        sa.Column("doc_words", _json(), nullable=False),
        sa.Column("find_words", _json(), nullable=False),
        sa.Column("hold_kind", sa.String(10), nullable=True),
        sa.Column("base_ord", sa.SmallInteger(), nullable=True),
        sa.Column("fill_ord", sa.SmallInteger(), nullable=True),
        sa.Column("ord", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        *_common(),
        sa.UniqueConstraint("name", name="uq_place_word_name"),
        sa.CheckConstraint("hold_kind IN ('mind', 'urgent')", name="ck_place_word_hold_kind"),
    )
    op.create_table(
        "place_word_condition",
        sa.Column("id", sa.Uuid(as_uuid=False), primary_key=True),
        sa.Column("word_code", sa.String(20), sa.ForeignKey("place_word.code"), nullable=False),
        sa.Column("condition_id", sa.Uuid(as_uuid=False), sa.ForeignKey("cm_condition.id"), nullable=True),
        sa.Column("cond_group_id", sa.Uuid(as_uuid=False), sa.ForeignKey("cm_cond_group.id"), nullable=True),
        sa.Column("ord", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("rate", sa.Numeric(5, 2), nullable=True),
        sa.Column("source_url", sa.Text(), nullable=False),
        sa.Column("source_note", sa.Text(), nullable=True),
        sa.Column("checked_date", sa.Date(), nullable=True),
        *_common(),
        sa.CheckConstraint("(condition_id IS NULL) <> (cond_group_id IS NULL)", name="ck_place_word_condition_one"),
        sa.UniqueConstraint("word_code", "condition_id", name="uq_place_word_condition_cond"),
        sa.UniqueConstraint("word_code", "cond_group_id", name="uq_place_word_condition_group"),
    )
    op.add_column("drug_item", sa.Column("place_words", _json(), nullable=True))
    op.bulk_insert(word, [{**first_row(w, i), "created_at": now, "updated_at": now} for i, w in enumerate(FIRST_WORDS)])
    _scenarios(now)


def _scenarios(now: datetime) -> None:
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
        sa.column("buttons", _json()),
        sa.column("enabled", sa.Boolean),
        sa.column("bypass_quiet", sa.Boolean),
    )
    bind = op.get_bind()
    counter = sa.table("sync_counter", sa.column("id"), sa.column("value"))
    base = bind.execute(sa.select(counter.c.value).where(counter.c.id == 1)).scalar_one()
    op.bulk_insert(
        t,
        [
            {
                "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"dana/scenario/{code}")),
                "version": 1,
                "seq": base + n,
                "created_at": now,
                "updated_at": now,
                "code": code,
                "priority": 5,  # 돌아보기
                "target": "person",
                "text_version": "dana-0.1",
                "text": text,
                "buttons": [{"label": label, "action": action} for label, action in buttons],
                "enabled": True,
                "bypass_quiet": False,
            }
            for n, (code, text, buttons) in enumerate(SCENARIOS, start=1)
        ],
    )
    bind.execute(counter.update().where(counter.c.id == 1).values(value=base + len(SCENARIOS)))


def downgrade() -> None:
    links = sa.select(sa.literal(1)).select_from(sa.table("place_word_condition")).limit(1)
    if op.get_bind().execute(links).first() is not None:
        raise RuntimeError("0072 내리기 멈춤: 병에 이은 말이 있음")
    op.execute("DELETE FROM scenario_def WHERE code IN ('SC19', 'SC20')")
    op.drop_column("drug_item", "place_words")
    op.drop_table("place_word_condition")
    op.drop_table("place_word")
