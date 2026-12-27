"""운영팀 글(SRV-COM-10, FR-COM-017 · 019): 자리 다섯(대화방 공지 · 경험 나눔 맨 위 · 모아 보기 · 공식 글 · 모임 약속).

쓰고 올리고 내리는 것은 관리자 웹(CMA4)에서 한다. 여기서는 '올린 자리와 대상이 맞는 것'만 내준다.
"""

from typing import TYPE_CHECKING

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import errors, rows
from ..models import CmDigestItem, CmDigestPost, CmGroup, CmNotice, CmStageChange
from . import stage
from .people import SEOUL, Who

if TYPE_CHECKING:
    from .talk import Seat


def _for(g: CmGroup, place: str | None = None) -> sa.Select[tuple[CmNotice]]:
    q = sa.select(CmNotice).where(
        CmNotice.published_at.is_not(None),
        CmNotice.published_at <= rows.now(),
        CmNotice.withdrawn_at.is_(None),
        sa.or_(
            CmNotice.scope == "all",
            sa.and_(CmNotice.scope == "group", CmNotice.scope_id == g.id),
            sa.and_(CmNotice.scope == "board", CmNotice.scope_id == g.board_id),
        ),
    )
    return q if place is None else q.where(CmNotice.place == place)


def _newest(db: Session, q: sa.Select[tuple[CmNotice]]) -> CmNotice | None:
    return db.scalar(q.order_by(CmNotice.pinned.desc(), CmNotice.published_at.desc()).limit(1))


def _line(n: CmNotice | None) -> dict | None:
    return None if n is None else {"id": n.id, "title": n.title}


def room(db: Session, g: CmGroup) -> dict | None:
    """대화방 맨 위 공지 한 줄. 방마다 하나만. 규칙이 곧 바뀌면 그 안내가 먼저다"""
    c = stage.pending(db)
    if c is not None:
        return {"id": c.id, "title": _change_title(c)}
    return _line(_newest(db, _for(g, "room")))


def _change_title(c: CmStageChange) -> str:
    day = rows._aware(c.apply_at).astimezone(SEOUL)
    return f"{day.month}월 {day.day}일부터 모임 규칙이 바뀌어요"


def _change_view(db: Session, c: CmStageChange) -> dict:
    lines = stage.said(db, c) or ["모임을 여는 폭이 넓어져요"]
    body = "\n".join([*lines, "", "지금 쓰는 모임과 쓴 글은 그대로예요."])
    empty = dict.fromkeys(("topic", "source", "checked", "link", "guide"))
    at = rows.to_json("timestamptz", c.created_at)
    return {"id": c.id, "place": "room", "title": _change_title(c), "body": body, "at": at, **empty} | {
        "posts": 0,
        "items": [],
    }


def share(db: Session, g: CmGroup) -> dict | None:
    return _line(_newest(db, _for(g, "share")))


def rule(db: Session, g: CmGroup) -> dict | None:
    """운영팀이 올린 모임 약속. 없으면 앱에 들어 있는 약속을 보인다"""
    # 모임 하나에 올린 약속이 모두에게 올린 약속보다 먼저다
    near = sa.case((CmNotice.scope == "group", 0), (CmNotice.scope == "board", 1), else_=2)
    return _line(db.scalar(_for(g, "rule").order_by(near, CmNotice.published_at.desc()).limit(1)))


def digest(db: Session, s: "Seat", w: Who, topic: str | None) -> dict | None:
    """모아 보기 한 장: 주제를 고르면 그 주제 것, 아니면 가장 새것"""
    q = _for(s.group, "digest")
    n = _newest(db, q if topic is None else q.where(CmNotice.topic == topic))
    if n is None:
        return None
    return {"id": n.id, "title": n.title, "posts": _count(db, s, w, _items(db, n)), "at": _at(n)}


def _items(db: Session, n: CmNotice) -> list[CmDigestItem]:
    q = sa.select(CmDigestItem).where(CmDigestItem.notice_id == n.id)
    return list(db.scalars(q.order_by(CmDigestItem.ord, CmDigestItem.created_at)))


def _count(db: Session, s: "Seat", w: Who, items: list[CmDigestItem]) -> int:
    """이 사람에게 보이는 원래 글 수(지운 글 · 환자끼리만 · 가린 사람은 빠진다)"""
    from .posts import _seen

    seen = _seen(s, w).with_only_columns(CmDigestPost.post_id).distinct()
    q = seen.join(CmDigestPost, CmDigestPost.post_id == sa.literal_column("cm_post.id"))
    return len(set(db.scalars(q.where(CmDigestPost.item_id.in_([i.id for i in items])))))


def _at(n: CmNotice) -> str | None:
    """고친 날. 올린 뒤 고치지 않았으면 올린 날"""
    return rows.to_json("timestamptz", max(rows._aware(n.updated_at), rows._aware(n.published_at or n.updated_at)))


def view(db: Session, s: "Seat", w: Who, notice_id: str) -> dict:
    """운영팀 글 한 장(CME3)"""
    c = stage.pending(db)
    if c is not None and c.id == notice_id:
        return _change_view(db, c)
    n = db.scalar(_for(s.group).where(CmNotice.id == notice_id))
    if n is None:
        raise errors.fail(errors.CM_GONE)
    items = _items(db, n) if n.place == "digest" else []
    guide = None
    if n.place == "digest" and n.topic is not None:
        g = _newest(db, _for(s.group, "guide").where(CmNotice.topic == n.topic))
        guide = None if g is None else {"id": g.id, "source": g.source or g.title}
    return {
        "id": n.id,
        "place": n.place,
        "topic": n.topic,
        "title": n.title,
        "body": n.body,
        "source": n.source,
        "checked": n.checked_date.isoformat() if n.checked_date else None,
        "link": n.link_url,
        "at": _at(n),
        "posts": _count(db, s, w, items),
        "items": [{"id": i.id, "title": i.title, "body": i.body, "posts": _count(db, s, w, [i])} for i in items],
        "guide": guide,
    }
