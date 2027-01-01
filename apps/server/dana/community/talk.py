"""모임 대화(SRV-COM-07, FR-COM-015 · 018 · 021). 부르는 쪽이 bypass 안에서 부른다.

- 말은 쓴 사람 열쇠로 암호화해 두고, 읽을 때 서버가 풀어서 준다. 폰에는 저장하지 않는다.
- 폰은 몇 초마다 'since 뒤로 바뀐 말'을 받는다. 고침 · 지움 · 공감도 그 말의 updated_at을 올려 함께 간다.
- 사람은 cm_profile.id로만 가리킨다 — person.id와 진짜 이름은 다른 사람 폰에 가지 않는다.
- 걸린 말은 저장도 로그도 하지 않는다(filter). 스스로를 해치려는 말은 막지 않고, 보낸 사람에게만 도움받을 곳을 보인다.
"""

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import crypto, errors, knobs, rows
from ..models import (
    CmAskPost,
    CmComment,
    CmGroup,
    CmHide,
    CmMember,
    CmMessage,
    CmProfile,
    CmReaction,
    CmRoom,
    CmSave,
    CmSticker,
)
from ..schema import TABLES
from . import daily_card, entry, filter, keeping, lived, notices, notify, profile, seats, signals, stage
from .people import TEEN, Who, today

TEXT_MAX = 500
PAGE = 100  # 한 번에 주는 말
FOUND_MAX = 50
AROUND = 10  # 찾은 말의 앞뒤
# 저장이 끝나는 순서는 시각 순서와 조금 어긋날 수 있어 다음 기준을 그만큼 앞당긴다(같은 말은 폰이 번호로 합친다)
OVERLAP = timedelta(seconds=10)
QUOTE = 40


@dataclass(frozen=True)
class Seat:
    group: CmGroup
    member: CmMember
    room: CmRoom | None


# ── 들어와 있는 사람인가 ─────────────────────────────────────────


def seat(db: Session, group_id: str, w: Who) -> Seat:
    """이 모임의 회원. 나이가 올라 더는 맞지 않는 모임도 읽을 수는 있다(CMT2)"""
    g = db.get(CmGroup, group_id)
    if g is None or g.status == "ready":
        raise errors.fail(errors.CM_CLOSED)
    m = entry.member_of(db, g.id, w.person_id)
    if m is None or m.status not in ("active", "muted", "removed", "banned"):
        entry.visible(db, group_id, w)  # 안 보이는 모임이면 닫힌 것과 같게
        raise errors.fail(errors.CM_NOT_MEMBER)
    entry.require_not_removed(m)
    if m.status not in entry.MEMBER:
        raise errors.fail(errors.CM_NOT_MEMBER)
    return Seat(g, m, db.get(CmRoom, m.room_id) if m.room_id is not None else None)


def aged_out(g: CmGroup, w: Who) -> bool:
    return g.age_band != w.sees


def read_only(g: CmGroup, w: Who) -> bool:
    """나이가 올랐거나 운영팀이 닫은 모임은 읽기만"""
    return aged_out(g, w) or g.status == "closed"


def reader(db: Session, group_id: str, w: Who) -> tuple[Seat, CmRoom]:
    s = seat(db, group_id, w)
    if s.room is None:
        raise errors.fail(errors.CM_ROOM_WAIT)
    return s, s.room


def writer(db: Session, group_id: str, w: Who) -> tuple[Seat, CmRoom]:
    s = seat(db, group_id, w)
    require_write(db, s, w)
    if s.room is None:
        raise errors.fail(errors.CM_ROOM_WAIT)
    if s.room.status == "paused":
        raise errors.fail(errors.CM_ROOM_PAUSED)
    return s, s.room


def require_write(db: Session, s: Seat, w: Who) -> None:
    """대화 · 글 · 댓글이 함께 쓰는 문"""
    if s.member.status == "muted":
        raise errors.fail(errors.CM_MUTED)
    if s.group.status == "closed":
        raise errors.fail(errors.CM_CLOSED)
    if aged_out(s.group, w):
        raise errors.fail(errors.CM_NOT_ADULT)
    if not entry.agreed(db, s.group.id, w.person_id):
        raise errors.fail(errors.CM_CONSENT_NEEDED, version=entry.CONSENT_VERSION)


# ── 사람 ────────────────────────────────────────────────────────


def hidden(db: Session, person_id: str) -> set[str]:
    return set(db.scalars(sa.select(CmHide.hidden_id).where(CmHide.person_id == person_id)))


def people_of(db: Session, ids: Iterable[str], *, teen: bool, me: str, facts: bool = False) -> dict[str, dict]:
    """{person_id: 보이는 소개}. 스스로 켠 칸만 있고, 또래 모임에서만 나이가 있다"""
    wanted = set(ids)
    if not wanted:
        return {}
    roles: dict[str, str] = {
        pid: role
        for pid, role in db.execute(sa.select(CmMember.person_id, CmMember.role).where(CmMember.person_id.in_(wanted)))
    }
    ages = profile.ages(db, wanted) if teen else {}
    # 말과 글을 남기지 않고 탈퇴한 사람은 30일 뒤 줄이 지워지기 전에도 이름과 소개가 보이지 않는다
    person = TABLES["person"]
    erased = sa.select(person.c.id).where(person.c.id.in_(wanted), person.c.deleted_at.is_not(None))
    shown = sa.or_(CmProfile.left_at.is_not(None), CmProfile.person_id.not_in(erased))
    out = {}
    for p in db.scalars(sa.select(CmProfile).where(CmProfile.person_id.in_(wanted), shown)):
        v = profile.view(db, p)
        out[p.person_id] = {
            "id": p.id,
            "nickname": v["nickname"],
            "avatar": v["avatar"],
            "role": roles.get(p.person_id, "family"),
            "age": ages.get(p.person_id),
            "intro": v["intro"],
            "me": p.person_id == me,
            "left": p.left_at is not None,  # 탈퇴했지만 쓴 말과 글이 남은 사람
            **({"shown": v["shown"]} if facts else {}),
        }
    return out


def person_by_ref(db: Session, s: Seat, ref: str) -> CmProfile:
    """이 모임 사람의 소개 번호 → 줄. 다른 모임 사람은 못 찾는다"""
    p = db.get(CmProfile, ref)
    if p is None or entry.member_of(db, s.group.id, p.person_id) is None:
        raise errors.fail(errors.CM_GONE)
    return p


def person(db: Session, s: Seat, w: Who, ref: str) -> dict:
    p = person_by_ref(db, s, ref)
    v = people_of(db, [p.person_id], teen=s.group.age_band == TEEN, me=w.person_id, facts=True).get(p.person_id)
    if v is None:
        raise errors.fail(errors.CM_GONE)
    return {**v, "hidden": p.person_id in hidden(db, w.person_id)}


def members(db: Session, s: Seat, w: Who) -> dict:
    """CM4m: 지금 들어와 있는 사람이 위. 운영팀은 없다"""
    since = rows.now() - timedelta(minutes=knobs.value(db, "cm_online_min"))
    q = sa.select(CmMember).where(CmMember.group_id == s.group.id, CmMember.status.in_(entry.MEMBER))
    lines = list(db.scalars(q.order_by(CmMember.joined_at.desc())))
    seen = people_of(db, [m.person_id for m in lines], teen=s.group.age_band == TEEN, me=w.person_id)
    away = hidden(db, w.person_id)
    out: dict[str, list[dict]] = {"now": [], "others": []}
    for m in sorted(lines, key=lambda m: m.person_id != w.person_id):
        if m.person_id in seen:
            on = m.last_seen_at is not None and rows._aware(m.last_seen_at) >= since
            out["now" if on else "others"].append({**seen[m.person_id], "hidden": m.person_id in away})
    return out


def hide(db: Session, s: Seat, w: Who, ref: str, on: bool) -> None:
    p = person_by_ref(db, s, ref)
    if p.person_id == w.person_id:
        raise errors.fail(errors.INVALID_REQUEST)
    db.execute(sa.delete(CmHide).where(CmHide.person_id == w.person_id, CmHide.hidden_id == p.person_id))
    if on:
        db.add(CmHide(person_id=w.person_id, hidden_id=p.person_id))
    db.flush()


# ── 읽기 ────────────────────────────────────────────────────────


def text_of(db: Session, m: CmMessage) -> str:
    if m.body is None or m.person_id is None:
        return m.open_body or ""
    return crypto.decrypt(crypto.keys_for(db, m.person_id, create=False), "cm_message", "body", m.id, m.body)


def _live(m: CmMessage) -> bool:
    return m.deleted_at is None and m.folded_at is None


def _views(db: Session, s: Seat, w: Who, lines: list[CmMessage]) -> dict:
    """말 묶음 → {messages, people}. 가린 사람의 말은 빠진다"""
    away = hidden(db, w.person_id)
    lines = [m for m in lines if m.person_id is None or m.person_id not in away or m.person_id == w.person_id]
    ids = [m.id for m in lines]
    quoted = {m.id: m for m in db.scalars(sa.select(CmMessage).where(CmMessage.id.in_({m.reply_to_id for m in lines})))}
    marks: dict[str, dict[str, int]] = {}
    mine: dict[str, str] = {}
    q = sa.select(CmReaction).where(CmReaction.target_kind == "message", CmReaction.target_id.in_(ids))
    for r in db.scalars(q):
        by = marks.setdefault(r.target_id, {})
        by[r.code] = by.get(r.code, 0) + 1
        if r.person_id == w.person_id:
            mine[r.target_id] = r.code
    saved = set(
        db.scalars(sa.select(CmSave.target_id).where(CmSave.person_id == w.person_id, CmSave.target_id.in_(ids)))
    )
    who = people_of(
        db,
        {m.person_id for m in [*lines, *quoted.values()] if m.person_id is not None},
        teen=s.group.age_band == TEEN,
        me=w.person_id,
    )
    out = []
    for m in lines:
        live = _live(m)
        own = m.person_id == w.person_id
        q0 = quoted.get(m.reply_to_id or "")
        out.append(
            {
                "id": m.id,
                "seq": m.seq,
                "who": who[m.person_id]["id"] if m.person_id in who else None,
                "kind": m.kind,
                "text": (m.open_body if m.kind == "system" else text_of(db, m)) if live else "",
                "sticker_id": m.sticker_id if live else None,
                "reply": None if m.reply_to_id is None else _quote(db, q0, who, away),
                "reactions": marks.get(m.id, {}) if live else {},
                "mine": mine.get(m.id) if live else None,
                "saved": m.id in saved and live,
                "at": rows.to_json("timestamptz", m.sent_at),
                "edited": m.edited_at is not None,
                "gone": m.deleted_at is not None,
                "folded": m.folded_at is not None and m.deleted_at is None,
                "care": m.notice_code == "care" and live,
                "help": m.notice_code == "urgent" and own and live,
                "lived": m.lived_code,
                "question_id": m.question_id,
            }
        )
    return {"messages": out, "people": {v["id"]: v for v in who.values()}}


def _quote(db: Session, m: CmMessage | None, who: dict[str, dict], away: set[str]) -> dict:
    """답글 위에 붙는 원래 말. 지워졌거나 가린 사람이면 글이 없다"""
    if m is None or not _live(m) or m.person_id in away:
        return {"id": m.id if m is not None else None, "nickname": "", "text": "", "gone": True}
    name = who[m.person_id]["nickname"] if m.person_id in who else "다나 운영팀"
    return {"id": m.id, "nickname": name, "text": text_of(db, m)[:QUOTE], "gone": False}


def _shown_since(db: Session) -> datetime:
    return rows.now() - timedelta(days=knobs.value(db, "cm_show_days"))


def page(db: Session, s: Seat, room: CmRoom, w: Who, *, before: int | None = None) -> dict:
    """최근 며칠(cm_show_days)의 말. 새 것부터 PAGE개씩 거슬러 올라간다"""
    q = sa.select(CmMessage).where(CmMessage.room_id == room.id, CmMessage.sent_at >= _shown_since(db))
    if before is not None:
        q = q.where(CmMessage.seq < before)
    lines = list(db.scalars(q.order_by(CmMessage.seq.desc()).limit(PAGE + 1)))
    return {**_views(db, s, w, lines[:PAGE][::-1]), "more": len(lines) > PAGE}


def changed(db: Session, s: Seat, room: CmRoom, w: Who, since: datetime) -> dict:
    """since 뒤로 새로 왔거나 바뀐 말"""
    q = sa.select(CmMessage).where(
        CmMessage.room_id == room.id, CmMessage.sent_at >= _shown_since(db), CmMessage.updated_at >= since
    )
    return {**_views(db, s, w, list(db.scalars(q.order_by(CmMessage.seq)))), "more": False}


def around(db: Session, s: Seat, room: CmRoom, w: Who, message_id: str) -> dict:
    """찾은 말 · 저장한 말의 앞뒤(보관 기간 안이면 며칠 전이라도)"""
    m = find(db, room, message_id)
    base = sa.select(CmMessage).where(CmMessage.room_id == room.id)
    old = db.scalars(base.where(CmMessage.seq <= m.seq).order_by(CmMessage.seq.desc()).limit(AROUND + 1))
    new = db.scalars(base.where(CmMessage.seq > m.seq).order_by(CmMessage.seq).limit(AROUND))
    return _views(db, s, w, [*list(old)[::-1], *new])


def room_view(db: Session, group_id: str, w: Who, since: datetime | None) -> dict:
    """대화방 한 장(CM4 · CMG2 · CMT2). since가 있으면 그 뒤로 바뀐 것만. 열어 본 때도 여기서 적는다"""
    from . import posts

    s = seat(db, group_id, w)
    now = rows.now()
    s.member.last_seen_at = now
    g, room = s.group, s.room
    total, online = seats.sizes(db).get(g.id, (0, 0))
    out: dict = {
        "group": {"id": g.id, "name": g.name, "kind": g.kind, "band": g.age_band},
        "members": total,
        "now": online,
        "stage": stage.now(db),
        "status": s.member.status,
        "read_only": read_only(g, w),
        "closed": g.status == "closed",
        "agreed": entry.agreed(db, g.id, w.person_id),
        "notify": s.member.notify,
        "paused": room is not None and room.status == "paused",
        "place": None,
        "poll_sec": knobs.value(db, "cm_poll_sec"),
        "edit_min": knobs.value(db, "cm_edit_min"),
        "show_days": knobs.value(db, "cm_show_days"),
        "keep_days": knobs.value(db, "cm_keep_days"),
        "kick_votes": knobs.value(db, "cm_kick_votes_max"),
        "report_fold": knobs.value(db, "cm_report_fold_max"),
        "since": rows.to_json("timestamptz", now - OVERLAP),
        "notice": notices.room(db, g),
        "rule": notices.rule(db, g),
        "my_posts": posts.count_mine(db, g.id, w.person_id),
        "my_words": count_mine(db, g.id, w.person_id),
        "leave_days": knobs.value(db, "cm_leave_days"),
        "question": None,
        "light": None,
        "asks": [],
        "messages": [],
        "people": {},
        "more": False,
    }
    if room is None and s.member.wait_at is None:  # 오래 안 와서 비운 자리: 다시 열면 앉는다
        seats.take(db, s.member)
        room = db.get(CmRoom, s.member.room_id) if s.member.room_id is not None else None
    if room is None:
        line = [m.id for m in seats.waiting(db, g.id)]
        out["place"] = line.index(s.member.id) + 1 if s.member.id in line else None
        return out
    s.member.last_read_at = now
    out |= page(db, s, room, w) if since is None else changed(db, s, room, w, since)
    out["question"] = daily_card.question(db, room, g.age_band, w.person_id)
    out["light"] = daily_card.light(db, room.id, w.person_id)
    out["asks"] = _asks(db, room, w)
    db.flush()
    return out


def _heard(db: Session, w: Who) -> tuple:
    """대화 목록에서 세는 말: 내가 들어간 모임의 보이는 말. 가린 사람 말 · 지운 말 · 알림 줄은 뺀다"""
    hidden = sa.select(CmHide.hidden_id).where(CmHide.person_id == w.person_id)
    return (
        CmMember.person_id == w.person_id,
        CmMember.status.in_(entry.MEMBER),
        CmMessage.sent_at >= _shown_since(db),
        CmMessage.kind != "system",
        CmMessage.deleted_at.is_(None),
        CmMessage.folded_at.is_(None),
        sa.or_(CmMessage.person_id.is_(None), CmMessage.person_id.not_in(hidden)),
    )


def unread(db: Session, w: Who) -> dict[str, int]:
    """{모임: 안 읽은 말 수}. 내 말 · 가린 사람 말 · 지운 말은 안 센다"""
    q = (
        sa.select(CmMember.group_id, sa.func.count(CmMessage.id))
        .join(CmMessage, CmMessage.room_id == CmMember.room_id)
        .where(
            *_heard(db, w),
            CmMessage.sent_at > sa.func.coalesce(CmMember.last_read_at, CmMember.joined_at),
            sa.or_(CmMessage.person_id.is_(None), CmMessage.person_id != w.person_id),
        )
        .group_by(CmMember.group_id)
    )
    return {gid: n for gid, n in db.execute(q)}


def last_at(db: Session, w: Who) -> dict[str, datetime]:
    """{모임: 마지막 말의 때}. 대화 목록 오른쪽 시각. 내 말도 센다"""
    q = (
        sa.select(CmMember.group_id, sa.func.max(CmMessage.sent_at))
        .join(CmMessage, CmMessage.room_id == CmMember.room_id)
        .where(*_heard(db, w))
        .group_by(CmMember.group_id)
    )
    return {gid: at for gid, at in db.execute(q)}


# ── 쓰기 ────────────────────────────────────────────────────────


def find(db: Session, room: CmRoom, message_id: str) -> CmMessage:
    m = db.get(CmMessage, message_id)
    if m is None or m.room_id != room.id or not _live(m) or m.kind == "system":
        raise errors.fail(errors.CM_GONE)
    return m


def _own(db: Session, room: CmRoom, w: Who, message_id: str) -> CmMessage:
    m = find(db, room, message_id)
    if m.person_id != w.person_id:
        raise errors.fail(errors.CM_GONE)
    return m


def _touch(m: CmMessage) -> None:
    """이 말이 바뀌었다고 표시해 다른 폰이 다음 번에 다시 받게 한다"""
    m.updated_at = rows.now()


def notice(db: Session, text: str) -> str | None:
    """거르기 한 곳을 지난다. 막히면 저장하지 않고 끝낸다"""
    kinds = {h.kind for h in filter.check(db, text)}
    if filter.BLOCK in kinds:
        raise signals.tag(errors.fail(errors.CM_BAD_TEXT), signals.BLOCKED)
    return next((k for k in (filter.URGENT, filter.CARE) if k in kinds), None)


def urgent(db: Session, code: str | None, person_id: str, room_id: str | None) -> None:
    """스스로를 해치려는 말: 막지 않고 보내되 운영팀에 바로 알린다(무슨 말인지는 알림에 없다)"""
    if code == filter.URGENT:
        signals.hit(db, signals.URGENT, person_id, room_id)
        signals.alert(db)


def require_pace(db: Session, model: type[CmMessage] | type[CmComment], *mine: sa.ColumnElement[bool]) -> None:
    """1분에 보내는 수(cm_burst_max). 말과 댓글이 함께 쓴다"""
    q = sa.select(sa.func.count()).select_from(model)
    if (db.scalar(q.where(model.created_at > rows.now() - timedelta(minutes=1), *mine)) or 0) >= knobs.value(
        db, "cm_burst_max"
    ):
        raise signals.tag(errors.fail(errors.CM_TOO_FAST), signals.BURST)


def _pace(db: Session, m: CmMember, text: str) -> None:
    """도배 · 되풀이 · 새로 온 사람 하루 말 수. 까닭은 구분해 알리지 않는다(CMU0013 한 줄)"""
    now = rows.now()
    mine = sa.select(sa.func.count()).select_from(CmMessage).where(CmMessage.person_id == m.person_id)
    said = mine.where(CmMessage.kind != "system")
    require_pace(db, CmMessage, CmMessage.person_id == m.person_id, CmMessage.kind != "system")
    new_days = stage.value(db, "cm_new_days")
    if new_days and now < rows._aware(m.joined_at) + timedelta(days=new_days):
        day = daily_card.day_start(today())
        if (db.scalar(said.where(CmMessage.sent_at >= day)) or 0) >= knobs.value(db, "cm_new_msgs_max"):
            raise signals.tag(errors.fail(errors.CM_TOO_FAST), signals.BURST)
    limit = stage.value(db, "cm_repeat_max")
    if limit and text:
        q = sa.select(CmMessage).where(
            CmMessage.person_id == m.person_id,
            CmMessage.body.is_not(None),
            CmMessage.sent_at > now - timedelta(days=1),
        )
        key = filter.key(text)
        last = db.scalars(q.order_by(CmMessage.sent_at.desc()).limit(FOUND_MAX))
        if sum(filter.key(text_of(db, x)) == key for x in last) >= limit:
            raise signals.tag(errors.fail(errors.CM_TOO_FAST), signals.REPEAT)


def add(
    db: Session,
    room: CmRoom,
    *,
    message_id: str | None = None,
    person_id: str | None,
    kind: str,
    text: str = "",
    open_text: str | None = None,
    **more: object,
) -> CmMessage:
    """말 한 줄을 방에 놓는다. 방 줄을 잠가 차례(seq)가 겹치지 않는다"""
    db.execute(sa.select(CmRoom.id).where(CmRoom.id == room.id).with_for_update())
    seq = (db.scalar(sa.select(sa.func.max(CmMessage.seq)).where(CmMessage.room_id == room.id)) or 0) + 1
    now = rows.now()
    m = CmMessage(
        room_id=room.id,
        person_id=person_id,
        kind=kind,
        open_body=open_text,
        seq=seq,
        sent_at=now,
        expires_at=now + timedelta(days=knobs.value(db, "cm_keep_days")),
        **more,
    )
    m.id = message_id or str(uuid.uuid4())
    if text and person_id is not None:
        m.body = crypto.encrypt(crypto.keys_for(db, person_id), "cm_message", "body", m.id, text)
    db.add(m)
    db.flush()
    return m


def say(
    db: Session,
    group_id: str,
    w: Who,
    *,
    message_id: str,
    text: str = "",
    sticker_id: str | None = None,
    reply_to: str | None = None,
    question_id: str | None = None,
    lived_code: str | None = None,
) -> dict:
    """말 보내기. 같은 번호로 다시 오면 처음 것을 그대로 돌려준다"""
    s, room = writer(db, group_id, w)
    seats.lock(db, s.group.id)
    text = text.strip()
    again = db.get(CmMessage, message_id)
    if again is not None:
        if again.person_id != w.person_id or again.room_id != room.id:
            raise errors.fail(errors.INVALID_REQUEST)
        return _views(db, s, w, [again])
    if bool(text) == (sticker_id is not None) or len(text) > TEXT_MAX:
        raise errors.fail(errors.INVALID_REQUEST)
    if sticker_id is not None:
        st = db.get(CmSticker, sticker_id)
        if st is None or not st.published:
            raise errors.fail(errors.INVALID_REQUEST)
    answered = find(db, room, reply_to) if reply_to is not None else None
    if question_id is not None:
        daily_card.require(db, question_id, s.group.age_band)
    _pace(db, s.member, text)
    code = notice(db, text) if text else None
    if lived_code is not None:
        lived.require(db, w, lived_code)
    m = add(
        db,
        room,
        message_id=message_id,
        person_id=w.person_id,
        kind="lived" if lived_code else "sticker" if sticker_id else "text",
        text=text,
        sticker_id=sticker_id,
        reply_to_id=reply_to,
        question_id=question_id,
        lived_code=lived_code,
        notice_code=code,
    )
    now = rows.now()
    s.member.last_spoke_at = s.member.last_seen_at = s.member.last_read_at = now
    db.flush()
    urgent(db, code, w.person_id, room.id)
    if lived_code is not None:
        lived.invite(db, m, s.group.id, lived_code)
    if answered is not None:
        notify.replied(db, s.group.id, answered.person_id, w.person_id, m.id)
    return _views(db, s, w, [m])


def edit(db: Session, group_id: str, w: Who, message_id: str, text: str) -> dict:
    s, room = writer(db, group_id, w)
    m = _own(db, room, w, message_id)
    text = text.strip()
    if m.kind not in ("text", "lived") or not text or len(text) > TEXT_MAX:
        raise errors.fail(errors.INVALID_REQUEST)
    minutes = knobs.value(db, "cm_edit_min")
    if rows.now() > rows._aware(m.sent_at) + timedelta(minutes=minutes):
        raise errors.fail(errors.CM_EDIT_LATE, minutes=minutes)
    m.notice_code = notice(db, text)
    m.body = crypto.encrypt(crypto.keys_for(db, w.person_id), "cm_message", "body", m.id, text)
    m.edited_at = rows.now()
    _touch(m)
    urgent(db, m.notice_code, w.person_id, room.id)
    db.flush()
    return _views(db, s, w, [m])


def remove(db: Session, group_id: str, w: Who, message_id: str) -> dict:
    """지우기: 자리는 '지운 말이에요'로 남고 글은 바로 비운다. 저장함에서도 사라진다"""
    s, room = reader(db, group_id, w)
    m = _own(db, room, w, message_id)
    _blank(db, [m])
    return _views(db, s, w, [m])


def _blank(db: Session, lines: list[CmMessage]) -> None:
    for m in lines:
        m.deleted_at = rows.now()
        m.body = m.sticker_id = m.notice_code = None
        _touch(m)
    ids = [m.id for m in lines]
    for model in (CmReaction, CmSave):
        db.execute(sa.delete(model).where(model.target_kind == "message", model.target_id.in_(ids)))
    db.execute(sa.delete(CmAskPost).where(CmAskPost.message_id.in_(ids)))
    db.flush()


def _lately(db: Session, group_id: str, person_id: str) -> list[sa.ColumnElement[bool]]:
    """나갈 때 지울 수 있는 말(CM4o): 이 모임에서 최근 cm_leave_days일 동안 내가 쓴 것. 방을 옮겼어도 모두"""
    return [
        CmMessage.person_id == person_id,
        CmMessage.room_id.in_(sa.select(CmRoom.id).where(CmRoom.group_id == group_id)),
        CmMessage.kind != "system",
        CmMessage.deleted_at.is_(None),
        CmMessage.sent_at >= rows.now() - timedelta(days=knobs.value(db, "cm_leave_days")),
    ]


def count_mine(db: Session, group_id: str, person_id: str) -> int:
    q = sa.select(sa.func.count()).select_from(CmMessage).where(*_lately(db, group_id, person_id))
    return db.scalar(q) or 0


def remove_mine(db: Session, group_id: str, person_id: str) -> None:
    _blank(db, list(db.scalars(sa.select(CmMessage).where(*_lately(db, group_id, person_id)))))


def react(db: Session, group_id: str, w: Who, message_id: str, code: str | None) -> dict:
    """공감은 말 하나에 한 사람 한 가지. 비우면 거둔다"""
    s, room = writer(db, group_id, w)
    m = find(db, room, message_id)
    db.execute(sa.delete(CmReaction).where(CmReaction.target_id == m.id, CmReaction.person_id == w.person_id))
    if code is not None:
        db.add(CmReaction(person_id=w.person_id, target_kind="message", target_id=m.id, code=code))
    _touch(m)
    db.flush()
    return _views(db, s, w, [m])


def reacted(db: Session, group_id: str, w: Who, message_id: str) -> dict:
    """CM9r: 가린 사람은 숫자에는 들고 이름은 안 보인다"""
    s, room = reader(db, group_id, w)
    m = find(db, room, message_id)
    lines = list(db.scalars(sa.select(CmReaction).where(CmReaction.target_id == m.id).order_by(CmReaction.created_at)))
    who = people_of(db, [r.person_id for r in lines], teen=s.group.age_band == TEEN, me=w.person_id)
    away = hidden(db, w.person_id)
    counts: dict[str, int] = {}
    for r in lines:
        counts[r.code] = counts.get(r.code, 0) + 1
    seen = [{**who[r.person_id], "code": r.code} for r in lines if r.person_id in who and r.person_id not in away]
    return {"counts": counts, "people": seen}


# ── 저장 · 찾기 ─────────────────────────────────────────────────


def save(db: Session, group_id: str, w: Who, message_id: str, on: bool) -> None:
    _, room = reader(db, group_id, w)
    m = find(db, room, message_id)
    db.execute(sa.delete(CmSave).where(CmSave.person_id == w.person_id, CmSave.target_id == m.id))
    if on:
        db.add(CmSave(person_id=w.person_id, target_kind="message", target_id=m.id))
    db.flush()


def saved(db: Session, group_id: str, w: Who) -> dict:
    s, room = reader(db, group_id, w)
    q = (
        sa.select(CmMessage)
        .join(CmSave, CmSave.target_id == CmMessage.id)
        .where(CmSave.person_id == w.person_id, CmMessage.room_id == room.id)
        .order_by(CmMessage.seq.desc())
    )
    return _views(db, s, w, [m for m in db.scalars(q) if _live(m)])


def search(db: Session, group_id: str, w: Who, word: str, all_days: bool) -> dict:
    """대화 찾기(CM4s): 서버가 풀어서 견준다. 찾은 낱말은 어디에도 남기지 않는다"""
    s, room = reader(db, group_id, w)
    key = filter.key(word)
    if len(key) < 2:
        raise errors.fail(errors.INVALID_REQUEST)
    since = rows.now() - timedelta(days=knobs.value(db, "cm_keep_days")) if all_days else _shown_since(db)
    q = sa.select(CmMessage).where(
        CmMessage.room_id == room.id,
        CmMessage.sent_at >= since,
        CmMessage.kind != "system",
        CmMessage.deleted_at.is_(None),
        CmMessage.folded_at.is_(None),
    )
    away = hidden(db, w.person_id)
    found: list[CmMessage] = []
    for m in db.scalars(q.order_by(CmMessage.seq.desc())):
        if m.person_id not in away and key in filter.key(text_of(db, m)):
            found.append(m)
            if len(found) == FOUND_MAX:
                break
    return {**_views(db, s, w, found), "more": len(found) == FOUND_MAX}


# ── 글로 남겨 주세요 ────────────────────────────────────────────


def ask_post(db: Session, group_id: str, w: Who, message_id: str) -> None:
    _, room = writer(db, group_id, w)
    m = find(db, room, message_id)
    if m.person_id in (None, w.person_id):
        raise errors.fail(errors.INVALID_REQUEST)
    if keeping.left(db, m.person_id):
        raise errors.fail(errors.CM_GONE)
    old = db.scalar(sa.select(CmAskPost.id).where(CmAskPost.message_id == m.id, CmAskPost.asked_by == w.person_id))
    if old is not None:
        raise errors.fail(errors.CM_ALREADY)
    db.add(CmAskPost(message_id=m.id, asked_by=w.person_id))
    db.flush()


def _asks(db: Session, room: CmRoom, w: Who) -> list[dict]:
    """내 말에 온 부탁(CM4r). 말마다 가장 먼저 부탁한 사람 하나로 보인다"""
    q = (
        sa.select(CmAskPost, CmMessage)
        .join(CmMessage, CmMessage.id == CmAskPost.message_id)
        .where(CmMessage.room_id == room.id, CmMessage.person_id == w.person_id, CmAskPost.status == "asked")
        .order_by(CmAskPost.created_at)
    )
    away = hidden(db, w.person_id)
    out: dict[str, dict] = {}
    for a, m in db.execute(q):
        by = profile.of(db, a.asked_by)
        if m.id not in out and _live(m) and by is not None and a.asked_by not in away:
            out[m.id] = {"message_id": m.id, "nickname": profile.read(db, by, "nickname"), "text": text_of(db, m)}
    return list(out.values())


def answer_ask(db: Session, w: Who, message_id: str, status: str) -> None:
    """한 말에 온 부탁을 한꺼번에 닫는다. 부탁한 사람에게는 알리지 않는다"""
    m = db.get(CmMessage, message_id)
    if m is None or m.person_id != w.person_id:
        raise errors.fail(errors.CM_GONE)
    db.execute(
        sa.update(CmAskPost)
        .where(CmAskPost.message_id == m.id, CmAskPost.status == "asked")
        .values(status=status, updated_at=rows.now())
    )
    db.flush()


# ── 정기 작업 ───────────────────────────────────────────────────


def purge(db: Session) -> int:
    """보관 기간(cm_keep_days)이 지난 말과 거기 딸린 것"""
    gone = list(db.scalars(sa.select(CmMessage.id).where(CmMessage.expires_at <= rows.now()).limit(1000)))
    drop(db, gone)
    return len(gone)


def drop(db: Session, ids: list[str]) -> None:
    if not ids:
        return
    from ..models import CmLivedAsk

    for model in (CmReaction, CmSave):
        db.execute(sa.delete(model).where(model.target_kind == "message", model.target_id.in_(ids)))
    for child in (CmAskPost, CmLivedAsk):
        db.execute(sa.delete(child).where(child.message_id.in_(ids)))
    db.execute(sa.delete(CmMessage).where(CmMessage.id.in_(ids)))
