"""환자 방 가족 메모(FR-SHR-025, 명세 v4.160). 부르는 쪽(routers/family_memo.py)이 권한을 보고 bypass 안에서 부른다.

- 글은 환자(person_id) 열쇠로 암호화한다: 쓴 가족이 탈퇴해도 환자 방에 남고, 환자가 탈퇴하면 함께 못 읽게 된다.
- 쓴 사람은 번호(writer)만 준다. 부르는 이름은 앱이 환자와의 관계에서 찾는다(대화 말풍선과 같음).
- 대화의 '가족 메모 남김' 줄은 대화 표에 적지 않는다(news의 lines). 아이 폰 사본에 제목이 내려가지 않게.
"""

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import crypto, errors, rows
from .models import FamilyMemo, FamilyMemoComment, FamilyMemoLike, FamilyMemoRead

TITLE_MAX, BODY_MAX, COMMENT_MAX = 40, 1000, 500
PAGE = 20
EXCERPT = 60
LINES = 50  # 대화에 보일 줄(보관 기간으로 거르기는 앱이)


def _text(db: Session, row: FamilyMemo | FamilyMemoComment, column: str) -> str:
    blob = getattr(row, column)
    if blob is None:
        return ""
    keys = crypto.keys_for(db, row.person_id, create=False)
    return crypto.decrypt(keys, row.__tablename__, column, row.id, blob)


def _seal(db: Session, row: FamilyMemo | FamilyMemoComment, **texts: str) -> None:
    keys = crypto.keys_for(db, row.person_id)
    for column, text in texts.items():
        setattr(row, column, crypto.encrypt(keys, row.__tablename__, column, row.id, text))


def _clean(text: str, limit: int) -> str:
    out = text.strip()
    if not out or len(out) > limit:
        raise errors.fail(errors.INVALID_REQUEST)
    return out


def _live(pid: str) -> sa.Select[tuple[FamilyMemo]]:
    return sa.select(FamilyMemo).where(FamilyMemo.person_id == pid, FamilyMemo.deleted_at.is_(None))


def _find(db: Session, pid: str, memo_id: str) -> FamilyMemo:
    m = db.scalar(_live(pid).where(FamilyMemo.id == memo_id))
    if m is None:
        raise errors.fail(errors.MEMO_GONE)
    return m


def _mine(db: Session, pid: str, me: str, memo_id: str) -> FamilyMemo:
    m = _find(db, pid, memo_id)
    if m.writer_id != me:
        raise errors.fail(errors.FORBIDDEN)
    return m


def _comment(db: Session, m: FamilyMemo, comment_id: str) -> FamilyMemoComment:
    c = db.get(FamilyMemoComment, comment_id)
    if c is None or c.memo_id != m.id or c.deleted_at is not None:
        raise errors.fail(errors.MEMO_GONE)
    return c


# ── 읽기 ────────────────────────────────────────────────────────


def _cards(db: Session, me: str, memos: list[FamilyMemo]) -> list[dict]:
    counts: dict[str, int] = {}
    q = (
        sa.select(FamilyMemoComment.memo_id, sa.func.count())
        .where(FamilyMemoComment.memo_id.in_([m.id for m in memos]), FamilyMemoComment.deleted_at.is_(None))
        .group_by(FamilyMemoComment.memo_id)
    )
    for memo_id, n in db.execute(q):
        counts[memo_id] = n
    return [
        {
            "id": m.id,
            "topic": m.topic,
            "title": _text(db, m, "title"),
            "excerpt": " ".join(_text(db, m, "body").split())[:EXCERPT],
            "writer": m.writer_id,
            "mine": m.writer_id == me,
            "comments": counts.get(m.id, 0),
            "edited": m.edited_at is not None,
            "at": rows.to_json("timestamptz", m.created_at),
        }
        for m in memos
    ]


def page(db: Session, pid: str, me: str, *, topic: str | None, skip: int) -> dict:
    q = _live(pid)
    if topic is not None:
        q = q.where(FamilyMemo.topic == topic)
    found = list(db.scalars(q.order_by(FamilyMemo.created_at.desc(), FamilyMemo.id).offset(skip).limit(PAGE + 1)))
    return {"memos": _cards(db, me, found[:PAGE]), "more": len(found) > PAGE}


def news(db: Session, pid: str, me: str) -> dict:
    """대화방이 쓰는 것: 아직 안 본 남의 메모 수와 대화에 그릴 줄(최근 것부터)"""
    seen = db.get(FamilyMemoRead, (pid, me))
    q = sa.select(sa.func.count()).where(
        FamilyMemo.person_id == pid, FamilyMemo.deleted_at.is_(None), FamilyMemo.writer_id != me
    )
    if seen is not None:
        q = q.where(FamilyMemo.created_at > seen.read_at)
    lines = db.scalars(_live(pid).order_by(FamilyMemo.created_at.desc()).limit(LINES))
    return {
        "unread": db.scalar(q) or 0,
        "lines": [
            {
                "id": m.id,
                "title": _text(db, m, "title"),
                "writer": m.writer_id,
                "at": rows.to_json("timestamptz", m.created_at),
            }
            for m in lines
        ],
    }


def read(db: Session, pid: str, me: str) -> None:
    seen = db.get(FamilyMemoRead, (pid, me))
    if seen is None:
        db.add(FamilyMemoRead(person_id=pid, reader_id=me, read_at=rows.now()))
    else:
        seen.read_at = rows.now()


def view(db: Session, pid: str, me: str, memo_id: str) -> dict:
    return _view(db, me, _find(db, pid, memo_id))


def _view(db: Session, me: str, m: FamilyMemo) -> dict:
    lines = list(
        db.scalars(
            sa.select(FamilyMemoComment)
            .where(FamilyMemoComment.memo_id == m.id)
            .order_by(FamilyMemoComment.created_at, FamilyMemoComment.id)
        )
    )
    hearts: dict[str, int] = {}
    liked: set[str] = set()
    q = sa.select(FamilyMemoLike.comment_id, FamilyMemoLike.reader_id).where(
        FamilyMemoLike.comment_id.in_([c.id for c in lines])
    )
    for cid, who in db.execute(q):
        hearts[cid] = hearts.get(cid, 0) + 1
        if who == me:
            liked.add(cid)
    parents = {c.parent_id for c in lines if c.deleted_at is None}
    return {
        **_cards(db, me, [m])[0],
        "body": _text(db, m, "body"),
        "thread": [
            {
                "id": c.id,
                "parent": c.parent_id,
                "writer": None if c.deleted_at else c.writer_id,
                "mine": c.writer_id == me and c.deleted_at is None,
                "text": _text(db, c, "body"),
                "hearts": 0 if c.deleted_at else hearts.get(c.id, 0),
                "liked": c.id in liked and c.deleted_at is None,
                "gone": c.deleted_at is not None,
                "at": rows.to_json("timestamptz", c.created_at),
            }
            for c in lines
            if c.deleted_at is None or c.id in parents  # 답글이 달린 댓글만 '지운 댓글이에요' 자리로 남는다
        ],
    }


# ── 쓰기 ────────────────────────────────────────────────────────


def write(db: Session, pid: str, me: str, memo_id: str, *, topic: str, title: str, body: str) -> dict:
    """남기기. 같은 번호로 다시 오면(두 번 누름 · 답을 못 받음) 처음 것을 그대로 돌려준다"""
    title, body = _clean(title, TITLE_MAX), _clean(body, BODY_MAX)
    again = db.get(FamilyMemo, memo_id)
    if again is not None:
        if again.person_id != pid or again.writer_id != me or again.deleted_at is not None:
            raise errors.fail(errors.MEMO_GONE)
        return _view(db, me, again)
    m = FamilyMemo(id=memo_id, person_id=pid, writer_id=me, topic=topic)
    _seal(db, m, title=title, body=body)
    db.add(m)
    db.flush()
    return _view(db, me, m)


def edit(db: Session, pid: str, me: str, memo_id: str, *, topic: str, title: str, body: str) -> dict:
    m = _mine(db, pid, me, memo_id)
    m.topic = topic
    _seal(db, m, title=_clean(title, TITLE_MAX), body=_clean(body, BODY_MAX))
    m.edited_at = rows.now()
    db.flush()
    return _view(db, me, m)


def remove(db: Session, pid: str, me: str, memo_id: str) -> None:
    """메모와 그 댓글의 글을 바로 비운다(줄은 환자를 지울 때 함께 지운다)"""
    m = _mine(db, pid, me, memo_id)
    now = rows.now()
    m.title = m.body = None
    m.deleted_at = now
    db.execute(
        sa.update(FamilyMemoComment)
        .where(FamilyMemoComment.memo_id == m.id)
        .values(body=None, deleted_at=sa.func.coalesce(FamilyMemoComment.deleted_at, now), updated_at=now)
    )


def reply(db: Session, pid: str, me: str, memo_id: str, *, comment_id: str, text: str, parent: str | None) -> dict:
    m = _find(db, pid, memo_id)
    text = _clean(text, COMMENT_MAX)
    again = db.get(FamilyMemoComment, comment_id)
    if again is not None:
        if again.memo_id != m.id or again.writer_id != me:
            raise errors.fail(errors.MEMO_GONE)
        return _view(db, me, m)
    if parent is not None and _comment(db, m, parent).parent_id is not None:
        raise errors.fail(errors.INVALID_REQUEST)  # 답글은 한 단계
    c = FamilyMemoComment(id=comment_id, memo_id=m.id, person_id=pid, writer_id=me, parent_id=parent)
    _seal(db, c, body=text)
    db.add(c)
    db.flush()
    return _view(db, me, m)


def drop_reply(db: Session, pid: str, me: str, memo_id: str, comment_id: str) -> dict:
    m = _find(db, pid, memo_id)
    c = _comment(db, m, comment_id)
    if c.writer_id != me:
        raise errors.fail(errors.FORBIDDEN)
    c.body = None
    c.deleted_at = rows.now()
    db.flush()
    return _view(db, me, m)


def like(db: Session, pid: str, me: str, memo_id: str, comment_id: str, on: bool) -> dict:
    m = _find(db, pid, memo_id)
    c = _comment(db, m, comment_id)
    mine = db.get(FamilyMemoLike, (c.id, me))
    if on and mine is None:
        db.add(FamilyMemoLike(comment_id=c.id, reader_id=me, person_id=pid))
    elif not on and mine is not None:
        db.delete(mine)
    db.flush()
    return _view(db, me, m)


def purge(db: Session, pid: str) -> None:
    """완전히 지우는 환자의 방에 있던 것 모두. 이 사람이 남의 방에서 누른 공감 · 읽은 때도(쓴 글은 그 방에 남음)"""
    db.execute(
        sa.delete(FamilyMemoLike).where(sa.or_(FamilyMemoLike.person_id == pid, FamilyMemoLike.reader_id == pid))
    )
    db.execute(
        sa.delete(FamilyMemoRead).where(sa.or_(FamilyMemoRead.person_id == pid, FamilyMemoRead.reader_id == pid))
    )
    replies = sa.delete(FamilyMemoComment).where(FamilyMemoComment.person_id == pid)
    db.execute(replies.where(FamilyMemoComment.parent_id.is_not(None)))
    db.execute(replies)
    db.execute(sa.delete(FamilyMemo).where(FamilyMemo.person_id == pid))
