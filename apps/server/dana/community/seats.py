"""대화방 자리(명세 '자리와 기다림', FR-COM-016).

- 앞 방부터 '요즘 사람'이 한도보다 적고 '모두'도 한도보다 적은 첫 방에 앉힌다.
  '요즘 사람' = 최근 cm_active_days일 안에 말했거나, 아직 말하지 않았지만 그 안에 들어온 사람
  (들어온 사람을 세지 않으면 한꺼번에 들어올 때 한도를 넘긴다).
- 앉힐 방이 없으면 기다린다. 기다리는 사람이 cm_wait_open_max가 되면 새 방을 하나 열고 기다린 순서대로 앉힌다.
- 한도 0은 제한 없음(1단계 · 모두의 방).
- 이미 앉은 사람이 다시 말하기 시작해 한도를 넘는 것은 막지 않는다. 새로 앉히는 것만 멈춘다.
- 모임 줄을 잠그고(FOR UPDATE) 세므로 마지막 자리에 둘이 동시에 와도 한도를 넘지 않는다.
부르는 쪽이 bypass 안에서 부른다(다른 회원 줄을 센다).
"""

from datetime import datetime, timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import knobs, rows
from ..models import CmGroup, CmMember, CmMessage, CmRoom
from . import notify, stage

SEATED = ("active", "muted")


def lock(db: Session, group_id: str) -> None:
    db.execute(sa.select(CmGroup.id).where(CmGroup.id == group_id).with_for_update())


def counts(db: Session, room_id: str, now: datetime) -> tuple[int, int]:
    """(요즘 사람, 모두)"""
    since = now - timedelta(days=knobs.value(db, "cm_active_days"))
    recent = sa.func.coalesce(CmMember.last_spoke_at, CmMember.joined_at) >= since
    row = db.execute(
        sa.select(sa.func.count(), sa.func.count().filter(recent)).where(
            CmMember.room_id == room_id, CmMember.status.in_(SEATED)
        )
    ).one()
    return int(row[1]), int(row[0])


def has_seat(db: Session, room: CmRoom, now: datetime) -> bool:
    if room.status == "closed":
        return False
    active, total = counts(db, room.id, now)
    active_max = room.active_max if room.active_max is not None else stage.value(db, "cm_room_active_max")
    total_max = room.total_max if room.total_max is not None else stage.value(db, "cm_room_total_max")
    return (not active_max or active < active_max) and (not total_max or total < total_max)


def sizes(db: Session) -> dict[str, tuple[int, int]]:
    """{모임 번호: (모두, 지금)}. 지금 = 최근 cm_online_min분 안에 연 사람"""
    since = rows.now() - timedelta(minutes=knobs.value(db, "cm_online_min"))
    q = sa.select(CmMember.group_id, sa.func.count(), sa.func.count().filter(CmMember.last_seen_at >= since))
    return {
        gid: (n, now) for gid, n, now in db.execute(q.where(CmMember.status.in_(SEATED)).group_by(CmMember.group_id))
    }


def rooms(db: Session, group_id: str) -> list[CmRoom]:
    return list(db.scalars(sa.select(CmRoom).where(CmRoom.group_id == group_id).order_by(CmRoom.ord)))


def _free(db: Session, group_id: str, now: datetime) -> CmRoom | None:
    return next((r for r in rooms(db, group_id) if has_seat(db, r, now)), None)


def free_idle(db: Session) -> int:
    """오래 안 온 사람의 자리만 비운다(cm_seat_idle_days). 회원과 글은 그대로이고 다시 열면 앉는다"""
    old = rows.now() - timedelta(days=knobs.value(db, "cm_seat_idle_days"))
    seen = sa.func.coalesce(CmMember.last_seen_at, CmMember.joined_at)
    idle = list(db.scalars(sa.select(CmMember).where(CmMember.room_id.is_not(None), seen <= old).limit(500)))
    for m in idle:
        m.room_id = m.wait_at = None
    db.flush()
    for gid in sorted({m.group_id for m in idle}):
        fill(db, gid)
    return len(idle)


def is_full(db: Session, group_id: str) -> bool:
    return _free(db, group_id, rows.now()) is None


def waiting(db: Session, group_id: str) -> list[CmMember]:
    q = sa.select(CmMember).where(
        CmMember.group_id == group_id,
        CmMember.status.in_(SEATED),
        CmMember.room_id.is_(None),
        CmMember.wait_at.is_not(None),
    )
    return list(db.scalars(q.order_by(CmMember.wait_at, CmMember.id)))


def _sit(db: Session, member: CmMember, room: CmRoom) -> None:
    member.room_id = room.id
    member.wait_at = None
    db.flush()
    _tell(db, member, room)


def _tell(db: Session, member: CmMember, room: CmRoom) -> None:
    """처음 앉을 때 '들어왔어요' 한 줄. 오래 쉬었다 다시 앉은 사람은 또 알리지 않는다"""
    from . import talk

    told = sa.select(CmMessage.id).where(
        CmMessage.room_id == room.id,
        CmMessage.person_id == member.person_id,
        CmMessage.kind == "system",
        CmMessage.sent_at >= member.joined_at,
    )
    if db.scalar(told.limit(1)) is None:
        talk.add(db, room, person_id=member.person_id, kind="system", open_text="join")


def take(db: Session, member: CmMember) -> None:
    """이 회원을 앉히거나 기다림 줄에 세운다. 먼저 기다리던 사람을 앞지르지 않는다"""
    lock(db, member.group_id)
    member.room_id = None
    member.wait_at = rows.now()
    db.flush()
    fill(db, member.group_id, here=member.id)


def fill(db: Session, group_id: str, here: str | None = None) -> list[CmMember]:
    """빈 자리에 기다린 순서대로 앉힌다. 다 앉히지 못하고 기다림이 많으면 새 방을 연다. 새로 앉은 사람들을 돌려준다.
    here = 지금 들어오고 있는 회원"""
    lock(db, group_id)
    now = rows.now()
    line = waiting(db, group_id)
    seated: list[CmMember] = []
    while line:
        room = _free(db, group_id, now)
        if room is None:
            if len(line) < knobs.value(db, "cm_wait_open_max"):
                break
            last = rooms(db, group_id)
            room = CmRoom(group_id=group_id, ord=last[-1].ord + 1 if last else 0)
            db.add(room)
            db.flush()
        member = line.pop(0)
        _sit(db, member, room)
        seated.append(member)
        if member.id != here:  # 지금 막 들어온 사람은 화면에서 바로 안다
            notify.seated(db, member)
    return seated
