"""모임 알림(SRV-COM-17, FR-COM-023 · 025 · 032). 5분마다 도는 tick이 모아 보낸다.

- 푸시에는 종류와 알림 번호만 담는다. 모임 이름 · 병 이름 · 말 · 사람은 어디에도 없고, 갈 곳은 폰이 번호로 다시 묻는다.
- 새 이야기는 한 사람에게 cm_push_gap_min분에 한 번. 모임이 여럿이어도 하나로 센다.
- 밤(cm_quiet_from ~ cm_quiet_to시)에는 안 울린다. 새 이야기 · 답글 · 댓글은 지나가고 나머지는 아침에 간다.
- 방 서랍에서 알림을 끈 모임의 새 이야기 · 답글 · 댓글은 보내지 않는다. 그새 본 말도 보내지 않는다.
- 옛 앱은 모르는 종류라 아무 일도 하지 않는다(PushService).
"""

from collections.abc import Iterable
from datetime import datetime, timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import errors, history, knobs, ocrfix, push, rows
from ..models import CmGroup, CmHide, CmLivedAsk, CmMember, CmMessage, CmPush
from ..schema import TABLES
from . import keeping
from .people import SEOUL, TEEN, Who

TALK, REPLY, COMMENT, OPEN, SEAT, HELD, LIVED, PEER = (
    "talk",
    "reply",
    "comment",
    "open",
    "seat",
    "held",
    "lived",
    "peer",
)
# 방 서랍의 '알림'으로 끄는 것. 밤에는 아침까지 미루지 않고 지나간다
CHATTER = (TALK, REPLY, COMMENT)
_READY = "cm_push_ready"


def clock() -> datetime:
    return rows.now()


# ── 밤 ──────────────────────────────────────────────────────────


def _hours(db: Session) -> tuple[int, int]:
    return knobs.value(db, "cm_quiet_from"), knobs.value(db, "cm_quiet_to")


def is_night(db: Session, at: datetime) -> bool:
    start, end = _hours(db)
    h = at.astimezone(SEOUL).hour
    if start == end:
        return False
    return start <= h < end if start < end else h >= start or h < end


def _after_night(db: Session, at: datetime) -> datetime:
    """밤이면 아침, 아니면 그때"""
    if not is_night(db, at):
        return at
    local = at.astimezone(SEOUL)
    morning = local.replace(hour=_hours(db)[1], minute=0, second=0, microsecond=0)
    return morning if morning > local else morning + timedelta(days=1)


# ── 넣기 ────────────────────────────────────────────────────────


def _put(db: Session, person_id: str, kind: str, group_id: str, ref_id: str | None = None) -> None:
    now = clock()
    if (kind in CHATTER and is_night(db, now)) or keeping.left(db, person_id):
        return
    db.add(CmPush(person_id=person_id, kind=kind, group_id=group_id, ref_id=ref_id, due_at=_after_night(db, now)))


def _hides(db: Session, person_id: str, other: str) -> bool:
    q = sa.select(CmHide.hidden_id).where(CmHide.person_id == person_id, CmHide.hidden_id == other)
    return db.scalar(q.limit(1)) is not None


def replied(db: Session, group_id: str, to: str | None, by: str, message_id: str) -> None:
    """내 말에 답글"""
    if to is not None and to != by and not _hides(db, to, by):
        _put(db, to, REPLY, group_id, message_id)


def commented(db: Session, group_id: str, to: str, by: str, post_id: str) -> None:
    """내 글에 댓글. 글은 여러 모임이 같이 보므로 글쓴이가 글을 쓴 모임으로 데려간다"""
    if to != by and not _hides(db, to, by):
        _put(db, to, COMMENT, group_id, post_id)


def opened(db: Session, group_id: str, people: Iterable[str]) -> None:
    """알림 받기를 켰거나 요청한 모임이 열림"""
    for pid in sorted(set(people)):
        _put(db, pid, OPEN, group_id)


def seated(db: Session, m: CmMember) -> None:
    """기다리던 대화방에 자리가 남"""
    _put(db, m.person_id, SEAT, m.group_id)


def judged(db: Session, group_id: str, person_id: str) -> None:
    """글쓰기 멈춤 · 풀림 · 처분"""
    _put(db, person_id, HELD, group_id)


def asked(db: Session, group_id: str, ask: CmLivedAsk) -> None:
    """먼저 겪은 분께 묻기 부탁"""
    _put(db, ask.person_id, LIVED, group_id, ask.id)


def peer_joined(db: Session, g: CmGroup, teen: str) -> None:
    """이어진 청소년이 또래 모임에 들어감. 보호자마다 한 번: 나갔다 다시 들어와도,
    다른 또래 모임에 들어가도 더 알리지 않는다"""
    if g.age_band != TEEN:
        return
    cl = TABLES["care_link"]
    q = sa.select(cl.c.guardian_id).where(cl.c.person_id == teen, cl.c.guardian_id != teen, cl.c.deleted_at.is_(None))
    told = set(db.scalars(sa.select(CmPush.person_id).where(CmPush.kind == PEER, CmPush.ref_id == teen)))
    for guardian in sorted({str(x) for x in db.scalars(q)} - told):
        _put(db, guardian, PEER, g.id, teen)


# ── 보내기 ──────────────────────────────────────────────────────


def _allowed(db: Session, person_id: str) -> bool:
    """모임을 닫아 두었으면 시험 가구에만"""
    return bool(knobs.value(db, "cm_open")) or ocrfix.is_test_person(db, person_id)


def _stale(db: Session, x: CmPush) -> bool:
    """그새 알림을 껐거나, 나갔거나, 이미 본 것"""
    if x.kind not in (*CHATTER, SEAT):
        return False
    m = db.scalar(sa.select(CmMember).where(CmMember.group_id == x.group_id, CmMember.person_id == x.person_id))
    if m is None or m.status not in ("active", "muted"):
        return True
    if x.kind in CHATTER and not m.notify:
        return True
    seen = m.last_read_at if x.kind == REPLY else m.last_seen_at if x.kind == SEAT else None
    return seen is not None and rows._aware(seen) > rows._aware(x.created_at)


def _news(db: Session, now: datetime) -> list[tuple[str, str]]:
    """새 이야기가 온 (사람, 모임). 한 사람에 하나"""
    if is_night(db, now):
        return []
    gap = timedelta(minutes=knobs.value(db, "cm_push_gap_min"))
    lately = sa.select(CmPush.person_id).where(CmPush.kind == TALK, CmPush.sent_at > now - gap)
    q = (
        sa.select(CmMember.person_id, CmMember.group_id)
        .join(CmMessage, CmMessage.room_id == CmMember.room_id)
        .where(
            CmMember.status.in_(("active", "muted")),
            CmMember.notify.is_(True),
            CmMember.person_id.not_in(lately),
            # 밤에 온 말은 아침에 몰아 울리지 않는다
            CmMessage.sent_at > max(now - gap, _woke(db, now)),
            CmMessage.sent_at > sa.func.coalesce(CmMember.last_read_at, CmMember.joined_at),
            CmMessage.kind != "system",
            CmMessage.deleted_at.is_(None),
            CmMessage.folded_at.is_(None),
            sa.or_(
                CmMessage.person_id.is_(None),
                sa.and_(
                    CmMessage.person_id != CmMember.person_id,
                    ~sa.exists().where(CmHide.person_id == CmMember.person_id, CmHide.hidden_id == CmMessage.person_id),
                ),
            ),
        )
        .group_by(CmMember.person_id, CmMember.group_id)
        .order_by(CmMember.person_id, sa.func.max(CmMessage.sent_at).desc())
    )
    first: dict[str, str] = {}
    for pid, gid in db.execute(q):
        first.setdefault(pid, gid)
    return list(first.items())


def _woke(db: Session, now: datetime) -> datetime:
    """지난 밤이 끝난 때"""
    local = now.astimezone(SEOUL)
    end = local.replace(hour=_hours(db)[1], minute=0, second=0, microsecond=0)
    return end if end <= local else end - timedelta(days=1)


def tick(db: Session) -> int:
    """보낼 때가 된 것을 고르고 보낸 것으로 적는다. 실제로 보내는 것은 저장한 뒤 flush.
    부르는 쪽이 bypass 안에서 부른다"""
    from ..alerts import phones_of

    now = clock()
    ready: list[CmPush] = []
    if not is_night(db, now):
        q = sa.select(CmPush).where(CmPush.sent_at.is_(None), CmPush.due_at <= now)
        # 같은 종류가 밀려 있으면 하나만 울린다(가장 새것)
        seen: set[tuple[str, str]] = set()
        for x in list(db.scalars(q.order_by(CmPush.due_at.desc(), CmPush.created_at.desc()).limit(500))):
            if _stale(db, x) or not _allowed(db, x.person_id):
                if x.kind != PEER:
                    db.delete(x)
                continue
            x.sent_at = now
            if (x.person_id, x.kind) not in seen:
                seen.add((x.person_id, x.kind))
                ready.append(x)
    busy = {x.person_id for x in ready if x.kind in CHATTER}  # 답글을 알린 사람에게 새 이야기를 또 울리지 않는다
    for pid, gid in _news(db, now):
        if pid not in busy and _allowed(db, pid):
            x = CmPush(person_id=pid, kind=TALK, group_id=gid, due_at=now, sent_at=now)
            db.add(x)
            ready.append(x)
    db.flush()
    _purge(db, now)
    db.info[_READY] = [(device, token, x.kind, x.id) for x in ready for device, token in phones_of(db, {x.person_id})]
    return len(ready)


def flush(db: Session) -> int:
    """저장한 뒤 부른다. 한 폰에 실패해도 나머지는 간다"""
    ready = db.info.pop(_READY, [])
    fcm = push.tester()
    if fcm is None:
        return 0
    sent = 0
    for device, token, kind, pid in ready:
        ok, reason = fcm.try_send(token, "club", {"k": kind, "id": pid})
        sent += ok
        history.push_logged(db, device, "club", ok, reason)
    return sent


def _purge(db: Session, now: datetime) -> None:
    """보관 기간이 지난 줄. 보호자에게 알린 줄은 '한 번만'을 지키려고 남긴다"""
    old = now - timedelta(days=knobs.value(db, "cm_keep_days"))
    db.execute(sa.delete(CmPush).where(CmPush.kind != PEER, CmPush.created_at < old))


def drop(db: Session, person_id: str) -> None:
    """초기화 · 탈퇴 30일 뒤: 받은 알림과, 이 사람 일로 보호자에게 간 알림"""
    about = sa.and_(CmPush.kind == PEER, CmPush.ref_id == person_id)
    db.execute(sa.delete(CmPush).where(sa.or_(CmPush.person_id == person_id, about)))


# ── 눌렀을 때 ────────────────────────────────────────────────────


def _mine(db: Session, w: Who, push_id: str) -> tuple[CmPush, CmGroup]:
    x = db.get(CmPush, push_id)
    g = db.get(CmGroup, x.group_id) if x is not None and x.person_id == w.person_id else None
    if x is None or g is None:
        raise errors.fail(errors.CM_GONE)
    return x, g


def look(db: Session, w: Who, push_id: str) -> dict:
    """알림이 가리키는 곳. to: room / post / entry / held / lived / peer"""
    x, g = _mine(db, w, push_id)
    out: dict = {"to": "room", "group": {"id": g.id, "name": g.name}, "ref": None}
    if x.kind == OPEN:
        return out | {"to": "entry"}
    if x.kind == COMMENT:
        return out | {"to": "post", "ref": x.ref_id}
    if x.kind == LIVED:
        return out | {"to": "lived", "ref": x.ref_id}
    if x.kind == PEER:
        return out | {"to": "peer", "peer": _peer_view(db, w, x)}
    if x.kind == REPLY:
        return out | {"ref": x.ref_id}
    if x.kind == HELD:
        m = db.scalar(sa.select(CmMember).where(CmMember.group_id == g.id, CmMember.person_id == w.person_id))
        if m is not None and m.status in ("muted", "removed", "banned"):
            return out | {"to": "held"}
    return out


def _peer_view(db: Session, w: Who, x: CmPush) -> dict:
    """보호자에게 보이는 것은 모임 이름과 들어간 날뿐. 그새 연결이 끊겼으면 보이지 않는다"""
    from ..alerts import _name

    cl = TABLES["care_link"]
    linked = sa.select(cl.c.id).where(
        cl.c.person_id == x.ref_id, cl.c.guardian_id == w.person_id, cl.c.deleted_at.is_(None)
    )
    if x.ref_id is None or db.scalar(linked.limit(1)) is None:
        raise errors.fail(errors.CM_GONE)
    day = rows._aware(x.created_at).astimezone(SEOUL).date()
    return {"name": _name(db, x.ref_id), "date": day.isoformat()}
