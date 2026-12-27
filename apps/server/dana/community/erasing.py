"""모임 자료의 지울 때 처리(SRV-COM-15, FR-COM-026). dana/erase.py가 부른다(행 보안 bypass 안).

초기화한 순간 남들 화면에서 사라지고(회원 = 나감, 기다리던 요청 = 거둠) 30일 뒤 줄을 지운다.
묶음마다 그 묶음의 표를 여기에 더한다. 불빛과 공감은 이름이 남지 않게 초기화한 순간 지운다.
"""

from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.orm import Session

from ..models import (
    CmAskPost,
    CmComment,
    CmConsent,
    CmHide,
    CmLight,
    CmLivedAsk,
    CmMember,
    CmMessage,
    CmPost,
    CmPostMark,
    CmProfile,
    CmReaction,
    CmRequest,
    CmSave,
    CmSignal,
)
from . import guard, notify, posts, seats, talk


def hide(db: Session, person_id: str, now: datetime) -> None:
    left = list(
        db.scalars(sa.select(CmMember.group_id).where(CmMember.person_id == person_id, CmMember.room_id.is_not(None)))
    )
    db.execute(
        sa.update(CmMember)
        .where(CmMember.person_id == person_id, CmMember.status.in_(("active", "muted")))
        .values(status="left", room_id=None, wait_at=None, updated_at=now)
    )
    # 다시 못 들어오게 된 사람의 상태는 그대로 두고 자리만 비운다
    db.execute(
        sa.update(CmMember).where(CmMember.person_id == person_id, CmMember.room_id.is_not(None)).values(room_id=None)
    )
    db.execute(
        sa.update(CmRequest)
        .where(CmRequest.person_id == person_id, CmRequest.status == "waiting")
        .values(status="withdrawn", updated_at=now)
    )
    db.execute(
        sa.update(CmMessage)
        .where(CmMessage.person_id == person_id, CmMessage.deleted_at.is_(None))
        .values(deleted_at=now, updated_at=now)
    )
    for model in (CmLight, CmReaction):
        db.execute(sa.delete(model).where(model.person_id == person_id))
    db.execute(sa.delete(CmAskPost).where(CmAskPost.asked_by == person_id, CmAskPost.status == "asked"))
    posts.hide_all(db, person_id)
    for group_id in sorted(left):  # 비운 자리에 기다리던 사람을 앉힌다
        seats.fill(db, group_id)


def purge(db: Session, person_id: str) -> None:
    guard.drop(db, person_id)
    notify.drop(db, person_id)
    talk.drop(db, list(db.scalars(sa.select(CmMessage.id).where(CmMessage.person_id == person_id))))
    db.execute(sa.delete(CmAskPost).where(CmAskPost.asked_by == person_id))
    db.execute(sa.delete(CmHide).where(CmHide.hidden_id == person_id))
    posts.drop(db, list(db.scalars(sa.select(CmPost.id).where(CmPost.person_id == person_id))))
    posts.drop_comments(db, list(db.scalars(sa.select(CmComment.id).where(CmComment.person_id == person_id))))
    for model in (CmPostMark, CmHide, CmSave, CmSignal, CmLivedAsk, CmMember, CmRequest, CmConsent, CmProfile):
        db.execute(sa.delete(model).where(model.person_id == person_id))
