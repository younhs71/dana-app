"""모임 자료의 지울 때 처리(SRV-COM-15, FR-COM-026). dana/erase.py가 부른다(행 보안 bypass 안).

초기화한 순간 남들 화면에서 사라지고(회원 = 나감, 기다리던 요청 = 거둠) 30일 뒤 줄을 지운다.
묶음마다 그 묶음의 표를 여기에 더한다.
"""

from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.orm import Session

from ..models import CmConsent, CmMember, CmProfile, CmRequest
from . import seats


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
    for group_id in sorted(left):  # 비운 자리에 기다리던 사람을 앉힌다
        seats.fill(db, group_id)


def purge(db: Session, person_id: str) -> None:
    for model in (CmMember, CmRequest, CmConsent, CmProfile):
        db.execute(sa.delete(model).where(model.person_id == person_id))
