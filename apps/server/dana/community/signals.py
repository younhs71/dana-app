"""살펴볼 신호(SRV-COM-13, FR-COM-022). 세어 보이기만 하고 이것으로 막거나 내보내지 않는다.

- 사람 · 방 · 날마다 종류별 숫자 한 줄. 말 본문은 남기지 않는다.
- 걸린 말은 오류로 끝나 저장이 되돌아가므로, 오류에 표시(tag)만 달고 라우터가 되돌린 뒤 센다.
- 관리자 폰 알림은 저장이 끝난 뒤 따로 보낸다. 내용 없는 푸시라 무슨 말인지 나가지 않고, 보내기에 실패해도 말은 간다.
"""

import logging
import threading
from datetime import timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import errors
from ..models import CmMember, CmSignal
from .people import today

log = logging.getLogger(__name__)
BLOCKED, REPEAT, BURST, REPORTED, TOGETHER, URGENT = (
    "blocked",
    "repeat",
    "burst",
    "reported",
    "voted_together",
    "urgent",
)
_ALERT = "cm_alert"


def tag(e: errors.DanaError, kind: str) -> errors.DanaError:
    e.cm_signal = kind
    return e


def hit(db: Session, kind: str, person_id: str | None, room_id: str | None) -> None:
    """같은 날 같은 방의 같은 신호는 한 줄에 센다. 본 뒤에 또 오면 다시 볼 것이 된다"""
    same = (
        CmSignal.person_id == person_id,
        CmSignal.room_id == room_id,
        CmSignal.local_date == today(),
        CmSignal.kind == kind,
    )
    line = db.scalar(sa.select(CmSignal).where(*same).with_for_update().limit(1))
    if line is None:
        db.add(CmSignal(person_id=person_id, room_id=room_id, local_date=today(), kind=kind, hits=1))
    else:
        line.hits += 1
        line.seen_at = None
    db.flush()


def hit_in(db: Session, kind: str, person_id: str, group_id: str) -> None:
    room = db.scalar(sa.select(CmMember.room_id).where(CmMember.group_id == group_id, CmMember.person_id == person_id))
    hit(db, kind, person_id, room)


# ── 관리자 폰 ────────────────────────────────────────────────────


def alert(db: Session) -> None:
    """이 저장이 끝나면 관리자 폰에 알린다"""
    db.info[_ALERT] = True


def flush_alerts(db: Session) -> None:
    """저장한 뒤 부른다. 푸시 서비스가 느려도 말하는 사람이 기다리지 않게 따로 돈다"""
    if db.info.pop(_ALERT, False):
        threading.Thread(target=push, daemon=True).start()


def drop_alerts(db: Session) -> None:
    db.info.pop(_ALERT, None)


def push() -> None:
    from ..autofix import push_all
    from ..db import session_factory

    with session_factory()() as db:
        try:
            push_all(db)
            db.commit()
        except Exception:  # 알림은 못 가도 운영 한 장에는 남아 있다
            log.exception("cm alert push")


def purge(db: Session, keep_days: int) -> int:
    return db.execute(sa.delete(CmSignal).where(CmSignal.local_date < today() - timedelta(days=keep_days))).rowcount
