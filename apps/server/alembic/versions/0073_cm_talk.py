"""모임 대화(COM-3, 요구사항 v4.35 FR-COM-015 · 018 · 030 · 032, 데이터 사전 v4.47).

더하기만(실사용 중 — 기존 줄의 값은 바꾸지 않는다, 이관 없음). 모두 서버 전용이라 폰 DB · APK 영향 없음:
- 새 표 10: 말 · 공감 · 저장 · 가리기 · 글 부탁 · 이모티콘 둘 · 그날의 불빛 · 오늘의 질문 · 겪은 분께 부탁
- 새 칸 cm_profile.lived(비움) · lived_ask(거짓)
- 이모티콘 첫 묶음 셋: 그림 파일이 아니라 폰이 그리는 캐릭터 코드(밑그림). 새 그림은 관리자 웹에서 올린다

내리기(downgrade)는 새 표에 사람이 쓴 줄이 없을 때만 한다(실사용 데이터 보호).

Revision ID: 0073
Revises: 0072
"""

import json
import uuid
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision = "0073"
down_revision = "0072"
branch_labels = None
depends_on = None

_UID = sa.Uuid(as_uuid=False)
_TS = sa.DateTime(timezone=True)
_NEW = (
    "cm_sticker_pack",
    "cm_sticker",
    "cm_question",
    "cm_message",
    "cm_reaction",
    "cm_save",
    "cm_hide",
    "cm_ask_post",
    "cm_light",
    "cm_lived_ask",
)
# 사람 칸이 있는 표: 행 보안(남의 줄은 bypass 안에서만)
_PERSON = {
    "cm_message": "person_id",
    "cm_reaction": "person_id",
    "cm_save": "person_id",
    "cm_hide": "person_id",
    "cm_ask_post": "asked_by",
    "cm_light": "person_id",
    "cm_lived_ask": "person_id",
}
_BYPASS = "coalesce(current_setting('dana.bypass', true), '') = 'on'"
_IDS = "string_to_array(coalesce(current_setting('dana.person_ids', true), ''), ',')::uuid[]"
# 묶음: (이름, 동물, 표정)
PACKS = {
    "마음 전하기": (
        ("토닥토닥", "bear", "calm"),
        ("듣고 있어요", "rabbit", "smile"),
        ("고마워요", "cat", "wink"),
        ("쉬어 가요", "dog", "calm"),
        ("같이 있어요", "fox", "smile"),
        ("잘했어요", "panda", "wink"),
        ("괜찮아요", "bear", "smile"),
        ("힘들었죠", "rabbit", "sad"),
        ("천천히 해요", "cat", "calm"),
        ("응원해요", "dog", "smile"),
        ("축하해요", "fox", "wink"),
        ("안아 줄게요", "panda", "calm"),
        ("보고 싶었어요", "bear", "wink"),
        ("다행이에요", "rabbit", "calm"),
        ("속상해요", "cat", "sad"),
        ("반가워요", "dog", "wink"),
    ),
    "하루 이야기": (
        ("좋은 아침", "rabbit", "wink"),
        ("밥 먹었어요", "bear", "smile"),
        ("약 챙겼어요", "panda", "smile"),
        ("병원 가요", "dog", "calm"),
        ("집에 왔어요", "cat", "smile"),
        ("피곤해요", "fox", "sad"),
        ("산책해요", "dog", "wink"),
        ("잘 자요", "bear", "calm"),
    ),
    "재미": (
        ("하하", "fox", "wink"),
        ("깜짝이야", "panda", "sad"),
        ("최고예요", "cat", "wink"),
        ("몰라요", "rabbit", "calm"),
    ),
}


def _four() -> list[sa.Column]:
    return [
        sa.Column("created_at", _TS, nullable=False),
        sa.Column("created_by", _UID, nullable=True),
        sa.Column("updated_at", _TS, nullable=False),
        sa.Column("updated_by", _UID, nullable=True),
    ]


def _id() -> sa.Column:
    return sa.Column("id", _UID, primary_key=True)


def _fk(name: str, target: str, *, nullable: bool = False, pk: bool = False) -> sa.Column:
    return sa.Column(name, _UID, sa.ForeignKey(f"{target}.id"), nullable=nullable, primary_key=pk)


def _text(name: str, size: int, *, nullable: bool = False) -> sa.Column:
    return sa.Column(name, sa.String(size), nullable=nullable)


def _in(table: str, column: str, *values: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(f"{column} IN ({', '.join(repr(v) for v in values)})", name=f"ck_{table}_{column}")


def _table(name: str, *cols: sa.schema.SchemaItem) -> None:
    op.create_table(name, *cols, *_four())


def _stickers() -> None:
    now = datetime.now(UTC)
    four = {"created_at": now, "updated_at": now}
    packs, items = [], []
    for n, (pack, faces) in enumerate(PACKS.items()):
        pid = str(uuid.uuid5(uuid.NAMESPACE_URL, f"dana:sticker:{pack}"))
        packs.append({"id": pid, "name": pack, "ord": n, "published": True, **four})
        for i, (name, animal, mood) in enumerate(faces):
            code = {"kind": "animal", "animal": animal, "mood": mood, "ground": "cream"}
            items.append(
                {
                    "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"dana:sticker:{pack}:{name}")),
                    "pack_id": pid,
                    "name": name,
                    "image": json.dumps(code).encode(),
                    "mime": "dana/face",
                    "ord": i,
                    "published": True,
                    **four,
                }
            )
    kinds = {"id": _UID, "pack_id": _UID, "image": sa.LargeBinary(), "created_at": _TS, "updated_at": _TS}
    for name, lines in (("cm_sticker_pack", packs), ("cm_sticker", items)):
        op.bulk_insert(sa.table(name, *(sa.column(c, kinds.get(c)) for c in lines[0])), lines)


def upgrade() -> None:
    _table("cm_sticker_pack", _id(), _text("name", 40), _short("ord"), _yes("published"))
    _table(
        "cm_sticker",
        _id(),
        _fk("pack_id", "cm_sticker_pack"),
        _text("name", 40),
        sa.Column("image", sa.LargeBinary(), nullable=False),
        _text("mime", 40),
        _short("ord"),
        _yes("published"),
    )
    _table(
        "cm_question",
        _id(),
        sa.Column("body", sa.Text(), nullable=False),
        _text("age_band", 10),
        _short("ord"),
        sa.Column("asked_date", sa.Date(), nullable=True),
        _yes("published"),
        _in("cm_question", "age_band", "adult", "teen"),
        sa.UniqueConstraint("age_band", "asked_date", name="uq_cm_question_day"),
    )
    _table(
        "cm_message",
        _id(),
        _fk("room_id", "cm_room"),
        _fk("person_id", "person", nullable=True),
        _text("kind", 10),
        sa.Column("body", sa.LargeBinary(), nullable=True),
        sa.Column("open_body", sa.Text(), nullable=True),
        _fk("sticker_id", "cm_sticker", nullable=True),
        sa.Column("reply_to_id", _UID, nullable=True),
        _text("notice_code", 10, nullable=True),
        _text("lived_code", 10, nullable=True),
        _fk("question_id", "cm_question", nullable=True),
        sa.Column("seq", sa.BigInteger(), nullable=False),
        sa.Column("sent_at", _TS, nullable=False),
        sa.Column("edited_at", _TS, nullable=True),
        sa.Column("deleted_at", _TS, nullable=True),
        sa.Column("folded_at", _TS, nullable=True),
        sa.Column("expires_at", _TS, nullable=False),
        _in("cm_message", "kind", "text", "sticker", "system", "operator", "lived"),
        sa.UniqueConstraint("room_id", "seq", name="uq_cm_message_seq"),
    )
    _table(
        "cm_reaction",
        _id(),
        _fk("person_id", "person"),
        _text("target_kind", 10),
        sa.Column("target_id", _UID, nullable=False),
        _text("code", 10),
        _in("cm_reaction", "target_kind", "message", "comment"),
        _in("cm_reaction", "code", "feel", "pat", "sad", "thanks", "cheer"),
        sa.UniqueConstraint("target_id", "person_id", name="uq_cm_reaction"),
    )
    _table(
        "cm_save",
        _id(),
        _fk("person_id", "person"),
        _text("target_kind", 10),
        sa.Column("target_id", _UID, nullable=False),
        _in("cm_save", "target_kind", "message", "post"),
        sa.UniqueConstraint("person_id", "target_id", name="uq_cm_save"),
    )
    _table(
        "cm_hide",
        _id(),
        _fk("person_id", "person"),
        _fk("hidden_id", "person"),
        sa.UniqueConstraint("person_id", "hidden_id", name="uq_cm_hide"),
    )
    _table(
        "cm_ask_post",
        _id(),
        _fk("message_id", "cm_message"),
        _fk("asked_by", "person"),
        _text("status", 10),
        _in("cm_ask_post", "status", "asked", "posted", "declined"),
        sa.UniqueConstraint("message_id", "asked_by", name="uq_cm_ask_post"),
    )
    _table(
        "cm_light",
        _fk("person_id", "person", pk=True),
        _fk("room_id", "cm_room", pk=True),
        sa.Column("local_date", sa.Date(), primary_key=True),
    )
    _table(
        "cm_lived_ask",
        _id(),
        _fk("message_id", "cm_message"),
        _fk("person_id", "person"),
        sa.Column("sent_at", _TS, nullable=False),
        _text("status", 10),
        _in("cm_lived_ask", "status", "sent", "answered", "skipped"),
    )
    op.create_index("ix_cm_message_updated", "cm_message", ["room_id", "updated_at"])
    op.create_index("ix_cm_message_expires", "cm_message", ["expires_at"])
    op.create_index("ix_cm_message_person", "cm_message", ["person_id", "sent_at"])
    op.create_index("ix_cm_lived_ask_person", "cm_lived_ask", ["person_id", "sent_at"])
    op.add_column("cm_profile", sa.Column("lived", sa.LargeBinary(), nullable=True))
    op.add_column("cm_profile", sa.Column("lived_ask", sa.Boolean(), nullable=False, server_default=sa.false()))
    if op.get_bind().dialect.name == "postgresql":
        for name, who in _PERSON.items():
            op.execute(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {name} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY p_{name} ON {name} USING ({_BYPASS} OR {who} = ANY ({_IDS}))")
    _stickers()


def _short(name: str) -> sa.Column:
    return sa.Column(name, sa.SmallInteger(), nullable=False)


def _yes(name: str) -> sa.Column:
    return sa.Column(name, sa.Boolean(), nullable=False)


def downgrade() -> None:
    bind = op.get_bind()
    for name in ("cm_question", *_PERSON):
        if bind.execute(sa.select(sa.literal(1)).select_from(sa.table(name)).limit(1)).first() is not None:
            raise RuntimeError(f"0073 내리기 멈춤: 이미 쓰인 줄이 있음 ({name})")
    op.drop_column("cm_profile", "lived_ask")
    op.drop_column("cm_profile", "lived")
    for name in reversed(_NEW):
        op.drop_table(name)
