"""탈퇴한 사람의 말과 글 남기기(SRV-COM-27, FR-COM-026). dana/erase.py와 정기 작업이 부른다(행 보안 bypass 안).

- 남기는 것: '탈퇴해도 남아요'에 동의한 적이 있는 어른 모임의 말 · 글 · 댓글과 모임 이름 · 캐릭터.
  그 동의가 없거나 14~19살 모임이면 전처럼 모두 지운다.
- 탈퇴한 순간: 한 줄 소개와 보여 주던 칸을 비운다.
- 30일 뒤: 남긴 줄을 새 번호(이름 없는 빈 person 줄)와 새 열쇠로 옮긴다. 그 뒤에는 글에서 계정 · 기록을 찾아갈 수 없다.
- 남긴 글이 하나도 없게 되면(대화 보관 기간이 지남) 이름도 지운다.
"""

import uuid
from datetime import UTC, datetime

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import crypto
from ..models import (
    CmCase,
    CmComment,
    CmConsent,
    CmGroup,
    CmHide,
    CmMember,
    CmMessage,
    CmPost,
    CmProfile,
    CmReport,
    CmRoom,
    CmVote,
)
from ..schema import TABLES
from .people import ADULT

# '탈퇴해도 남아요'가 들어 있는 동의 판
KEEP_VERSIONS = ("cm-1.1",)
# 옮긴 줄의 때는 모두 같은 값으로: 탈퇴 기록의 때와 견주어 누구인지 찾지 못하게
NO_TIME = datetime(2000, 1, 1, tzinfo=UTC)
INTRO = ("intro", "shown_condition", "shown_stage", "shown_since", "shown_age", "lived")
CELLS = ("title", "situation", "tried", "outcome", "again")


def _groups(db: Session, person_id: str) -> list[str]:
    """글을 남겨도 된다고 동의한 어른 모임. 그 뒤에 나갔어도 그때 쓴 것은 남긴다"""
    q = (
        sa.select(CmConsent.group_id)
        .join(CmGroup, CmGroup.id == CmConsent.group_id)
        .where(
            CmConsent.person_id == person_id,
            CmConsent.action == "agree",
            CmConsent.text_version.in_(KEEP_VERSIONS),
            CmGroup.age_band == ADULT,
        )
    )
    return sorted(set(db.scalars(q)))


def _messages(person_id: str, groups: list[str]) -> list[sa.ColumnElement[bool]]:
    rooms = sa.select(CmRoom.id).where(CmRoom.group_id.in_(groups))
    return [CmMessage.person_id == person_id, CmMessage.room_id.in_(rooms), CmMessage.deleted_at.is_(None)]


def _posts(person_id: str, groups: list[str]) -> list[sa.ColumnElement[bool]]:
    return [CmPost.person_id == person_id, CmPost.group_id.in_(groups), CmPost.deleted_at.is_(None)]


def _comments(person_id: str) -> list[sa.ColumnElement[bool]]:
    """댓글은 어느 모임에서 달았는지 적지 않으므로, 동의한 모임이 있으면 어른 글에 단 것을 모두"""
    seen = sa.select(CmPost.id).join(CmGroup, CmGroup.id == CmPost.group_id)
    adult = seen.where(CmGroup.age_band == ADULT)
    return [CmComment.person_id == person_id, CmComment.post_id.in_(adult), CmComment.deleted_at.is_(None)]


def _ids(db: Session, person_id: str) -> tuple[list[str], list[str], list[str]]:
    groups = _groups(db, person_id)
    if not groups:
        return [], [], []
    lines = db.execute(sa.select(CmMessage.id, CmMessage.kind).where(*_messages(person_id, groups))).all()
    posts = list(db.scalars(sa.select(CmPost.id).where(*_posts(person_id, groups))))
    comments = list(db.scalars(sa.select(CmComment.id).where(*_comments(person_id))))
    # '들어왔어요' 줄만 있으면 쓴 것이 없는 것과 같다
    if not (posts or comments or any(kind != "system" for _, kind in lines)):
        return [], [], []
    return [mid for mid, _ in lines], posts, comments


def will_stay(db: Session, person_id: str) -> bool:
    """탈퇴하면 남는 말이나 글이 있나(X7e의 안내)"""
    return any(_ids(db, person_id))


def leave(db: Session, person_id: str, now: datetime) -> tuple[list[str], list[str], list[str]]:
    """탈퇴한 순간: 남길 (말, 글, 댓글) 번호를 고르고, 있으면 소개를 이름과 캐릭터만 남긴다"""
    kept = _ids(db, person_id)
    if any(kept):
        blank: dict = dict.fromkeys(INTRO)
        db.execute(
            sa.update(CmProfile)
            .where(CmProfile.person_id == person_id)
            .values(**blank, lived_ask=False, left_at=now, updated_at=now)
        )
        # 다른 폰이 이 말과 사람을 다시 받아 '모임에 없어요'로 보이게
        db.execute(sa.update(CmMessage).where(CmMessage.id.in_(kept[0])).values(updated_at=now))
        db.execute(sa.update(CmPost).where(CmPost.id.in_(kept[1])).values(shown_condition=None, shown_stage=None))
    return kept


def left(db: Session, person_id: str | None) -> bool:
    q = sa.select(CmProfile.id).where(CmProfile.person_id == person_id, CmProfile.left_at.is_not(None))
    return db.scalar(q) is not None


def cut(db: Session, person_id: str) -> None:
    """30일 뒤: 남긴 줄을 새 번호와 새 열쇠로 옮긴다. 옮기지 않은 줄은 erasing.purge가 지운다"""
    me = db.scalar(sa.select(CmProfile).where(CmProfile.person_id == person_id, CmProfile.left_at.is_not(None)))
    if me is None:
        return
    messages, posts, comments = _ids(db, person_id)
    if not (messages or posts or comments):
        return
    new = _nobody(db)
    keys = (crypto.keys_for(db, person_id, create=False), crypto.keys_for(db, new))

    def move(x: CmMessage | CmPost | CmComment | CmProfile | CmMember | CmConsent, *columns: str) -> None:
        table = x.__tablename__
        for column in columns:
            blob = getattr(x, column)
            if blob is not None:
                text = crypto.decrypt(keys[0], table, column, x.id, blob)
                setattr(x, column, crypto.encrypt(keys[1], table, column, x.id, text))
        x.person_id, x.created_by, x.updated_by, x.updated_at = new, None, None, x.created_at

    for m in list(db.scalars(sa.select(CmMessage).where(CmMessage.id.in_(messages)))):
        move(m, "body")
    for p in list(db.scalars(sa.select(CmPost).where(CmPost.id.in_(posts)))):
        move(p, *CELLS)
    for c in list(db.scalars(sa.select(CmComment).where(CmComment.id.in_(comments)))):
        move(c, "body")
    for member in list(db.scalars(sa.select(CmMember).where(CmMember.person_id == person_id))):
        move(member)
        member.last_seen_at = member.last_spoke_at = member.last_read_at = None
        member.joined_at = member.created_at = member.updated_at = NO_TIME
    for agreed in db.scalars(  # 남겨도 된다고 동의한 줄은 글과 함께 남긴다
        sa.select(CmConsent).where(
            CmConsent.person_id == person_id,
            CmConsent.action == "agree",
            CmConsent.text_version.in_(KEEP_VERSIONS),
        )
    ):
        move(agreed)
    move(me, "nickname")
    me.cut, me.renamed_at = True, None
    me.left_at = me.created_at = me.updated_at = NO_TIME
    # 이 사람을 가린 사람에게는 계속 안 보인다
    db.execute(sa.update(CmHide).where(CmHide.hidden_id == person_id).values(hidden_id=new))
    _cases(db, person_id, new, keys)
    db.flush()


def _nobody(db: Session) -> str:
    """이름도 기록도 없는 사람 줄 하나. 지운 사람이라 어디에도 세지 않는다"""
    from ..alerts import system_device

    new, p = str(uuid.uuid4()), TABLES["person"]
    db.execute(
        p.insert().values(
            id=new,
            seq=0,
            display_name=b"",
            relation="other",
            severity_scale="adult5",
            created_by=new,
            updated_by=new,
            updated_device=system_device(db),
            created_at=NO_TIME,
            updated_at=NO_TIME,
            deleted_at=NO_TIME,
        )
    )
    return new


def _cases(db: Session, old: str, new: str, keys: tuple[crypto.PersonKeys, crypto.PersonKeys]) -> None:
    """남긴 말에 대한 검토가 아직 안 끝났으면 이어지게 옮긴다. 끝난 것과 본인이 적은 사정은 지운다"""
    for c in list(db.scalars(sa.select(CmCase).where(CmCase.about_id == old, CmCase.status == "open"))):
        if c.snapshot is not None:
            text = crypto.decrypt(keys[0], "cm_case", "snapshot", c.id, c.snapshot)
            c.snapshot = crypto.encrypt(keys[1], "cm_case", "snapshot", c.id, text)
        c.about_id, c.own_story = new, None
        for model in (CmReport, CmVote):
            db.execute(sa.update(model).where(model.case_id == c.id, model.about_id == old).values(about_id=new))


def sweep(db: Session) -> int:
    """계정과 끊은 사람 가운데 남은 말 · 글 · 댓글이 없는 사람의 이름을 지운다"""
    from . import guard, notify

    q = sa.select(CmProfile.person_id).where(CmProfile.cut.is_(True))
    for model in (CmMessage, CmPost, CmComment):
        q = q.where(~sa.exists().where(model.person_id == CmProfile.person_id))
    done = list(db.scalars(q.limit(200)))
    for pid in done:
        guard.drop(db, pid)
        notify.drop(db, pid)
        db.execute(sa.delete(CmHide).where(CmHide.hidden_id == pid))
        for table in (CmMember, CmConsent, CmProfile):
            db.execute(sa.delete(table).where(table.person_id == pid))
        crypto.forget(db, pid)
    return len(done)
