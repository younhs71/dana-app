"""모임 소개(SRV-COM-05, FR-COM-014): 사람마다 하나, 모든 모임에서 같이 쓴다.

- 이름 2~10자. 겹치거나 운영팀 · 의료진으로 보이는 이름은 안 된다. 바꾸는 것은 cm_name_days일에 한 번.
- 골라서 보여 주는 칸 넷은 '보여요'로 켠 것만 폰이 보낸다. 빠지면 서버 값을 비운다.
- 글은 그 사람 열쇠로 암호화하고, 이름은 겹침을 보려고 되돌릴 수 없는 값(nickname_hash)을 함께 둔다.
"""

import hashlib
import uuid
from datetime import timedelta

import sqlalchemy as sa
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import crypto, errors, knobs, rows
from ..models import CmProfile
from ..schema import TABLES
from . import filter, lived, stage
from .people import SEOUL, today

# 단계마다 꼭 쓰는 칸(cm_profile_need): 1 이름 / 2 + 환자인지 가족인지(폰이 정함) / 3 + 캐릭터와 한 줄 소개
NEED_INTRO = 3
SHOWN = ("condition", "stage", "since", "age")
RESERVED = ("운영팀", "운영자", "다나", "관리자", "의사", "약사")
NAME_MIN, NAME_MAX = 2, 10
# 앱 ui/community/Avatar.tsx의 코드와 같다(tests/test_community.py가 대조)
AVATAR: dict[str, tuple[str, ...]] = {
    "animal": ("bear", "rabbit", "cat", "dog", "fox", "panda"),
    "hair": ("short", "long", "tie", "none", "beanie", "scarf"),
    "skin": ("s1", "s2", "s3", "s4", "s5"),
    "mood": ("smile", "calm", "wink", "sad"),
    "cloth": ("green", "blue", "orange", "mustard", "purple", "brown"),
    "ground": ("peach", "sky", "sage", "cream", "lilac", "white"),
}
AVATAR_KEYS = {"animal": ("animal", "mood", "ground"), "person": ("hair", "skin", "cloth", "mood", "ground")}


def of(db: Session, person_id: str) -> CmProfile | None:
    return db.scalar(sa.select(CmProfile).where(CmProfile.person_id == person_id))


def complete(p: CmProfile | None) -> bool:
    """들어갈 수 있는 소개인가. 모임 요청 때 이름만 먼저 적은 사람은 캐릭터가 비어 있다"""
    return p is not None and bool(p.avatar)


def _name_hash(name: str) -> str:
    return hashlib.sha256(f"cm_profile.nickname:{filter.key(name)}".encode()).hexdigest()


def clean(text: str) -> str:
    return " ".join(text.split())


def require_clean(db: Session, text: str) -> None:
    if filter.blocked(db, text):
        raise errors.fail(errors.CM_BAD_TEXT)


def _check_name(db: Session, person_id: str, name: str) -> str:
    key = filter.key(name)
    if not NAME_MIN <= len(name) <= NAME_MAX or len(key) < NAME_MIN:
        raise errors.fail(errors.CM_NAME_BAD)
    if any(w in key for w in RESERVED) or filter.blocked(db, name):
        raise errors.fail(errors.CM_NAME_BAD)
    hashed = _name_hash(name)
    q = sa.select(CmProfile.id).where(CmProfile.nickname_hash == hashed, CmProfile.person_id != person_id)
    if db.scalar(q) is not None:
        raise errors.fail(errors.CM_NAME_TAKEN)
    return hashed


def _flush(db: Session) -> None:
    try:
        db.flush()
    except IntegrityError:  # 같은 이름을 둘이 동시에
        db.rollback()
        raise errors.fail(errors.CM_NAME_TAKEN) from None


def clean_avatar(raw: dict[str, str]) -> dict[str, str]:
    """고른 값만 남긴다. 모르는 값이 하나라도 있으면 거절(글을 숨겨 보내는 길을 막는다)"""
    kind = raw.get("kind", "")
    keys = AVATAR_KEYS.get(kind)
    if keys is None or set(raw) != {"kind", *keys} or any(raw[k] not in AVATAR[k] for k in keys):
        raise errors.fail(errors.INVALID_REQUEST)
    return {"kind": kind, **{k: raw[k] for k in keys}}


def set_name(db: Session, person_id: str, name: str) -> CmProfile:
    """이름만 정한다(처음이면 소개 줄을 만든다)"""
    name = clean(name)
    hashed = _check_name(db, person_id, name)
    p = of(db, person_id)
    keys = crypto.keys_for(db, person_id)
    if p is None:
        pid = str(uuid.uuid4())
        p = CmProfile(
            id=pid,
            person_id=person_id,
            nickname=crypto.encrypt(keys, "cm_profile", "nickname", pid, name),
            nickname_hash=hashed,
            avatar={},
        )
        db.add(p)
    elif name != read(db, p, "nickname"):
        if p.nickname_hash != hashed:  # 띄어쓰기 · 대소문자만 바꾸는 것은 세지 않는다
            if p.renamed_at is not None:
                free = rows._aware(p.renamed_at) + timedelta(days=knobs.value(db, "cm_name_days"))
                if rows.now() < free:
                    raise errors.fail(errors.CM_NAME_WAIT, date=free.astimezone(SEOUL).date().isoformat())
            p.renamed_at = rows.now()
            _tell_rename(db, person_id, read(db, p, "nickname"))
        p.nickname = crypto.encrypt(keys, "cm_profile", "nickname", p.id, name)
        p.nickname_hash = hashed
    _flush(db)
    return p


def _tell_rename(db: Session, person_id: str, old: str) -> None:
    """이름을 바꾸면 앉아 있는 대화방마다 한 줄. 옛 이름은 그 사람 열쇠로 암호화해 둔다"""
    from ..models import CmMember, CmRoom
    from . import talk

    q = sa.select(CmRoom).join(CmMember, CmMember.room_id == CmRoom.id).where(CmMember.person_id == person_id)
    for room in list(db.scalars(q)):
        talk.add(db, room, person_id=person_id, kind="system", text=old, open_text="rename")


def ages(db: Session, person_ids: set[str]) -> dict[str, int]:
    """이름 옆에 보이는 나이(또래 모임만)"""
    p = TABLES["person"]
    q = sa.select(p.c.id, p.c.birth_year).where(p.c.id.in_(person_ids), p.c.birth_year.is_not(None))
    return {pid: today().year - born for pid, born in db.execute(q)}


def read(db: Session, p: CmProfile, column: str) -> str:
    blob = getattr(p, column)
    if blob is None:
        return ""
    return crypto.decrypt(crypto.keys_for(db, p.person_id, create=False), "cm_profile", column, p.id, blob)


def save(
    db: Session,
    person_id: str,
    *,
    name: str,
    avatar: dict[str, str],
    intro: str,
    shown: dict[str, str],
    lived_codes: list[str] | None = None,
) -> CmProfile:
    avatar = clean_avatar(avatar)
    intro = clean(intro)
    texts = {k: clean(v) for k, v in shown.items() if clean(v)}
    for text in (intro, *texts.values()):
        require_clean(db, text)
    if not intro and stage.value(db, "cm_profile_need") >= NEED_INTRO:
        raise errors.fail(errors.INVALID_REQUEST, need="intro")
    p = set_name(db, person_id, name)
    keys = crypto.keys_for(db, person_id)
    p.avatar = avatar
    p.intro = crypto.encrypt(keys, "cm_profile", "intro", p.id, intro) if intro else None
    for k in SHOWN:
        col = f"shown_{k}"
        setattr(p, col, crypto.encrypt(keys, "cm_profile", col, p.id, texts[k]) if k in texts else None)
    lived.set_codes(db, p, lived_codes or [])
    db.flush()
    return p


def view(db: Session, p: CmProfile) -> dict:
    return {
        "nickname": read(db, p, "nickname"),
        "avatar": p.avatar or None,
        "intro": read(db, p, "intro"),
        "shown": {k: read(db, p, f"shown_{k}") for k in SHOWN if getattr(p, f"shown_{k}") is not None},
        "lived": lived.codes_of(db, p),
    }
