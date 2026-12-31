"""경험 나눔(SRV-COM-09, FR-COM-017 · 018 · 021). 부르는 쪽이 bypass 안에서 부른다.

- 글은 모든 모임이 한 곳에 쌓고 꼬리표(큰 묶음 · 주제 · 환자/가족 · 켠 사람만 병 이름과 치료 상황)로 나눠 본다.
- 누구에게 보이는지는 _seen 한 곳에서만 정한다: 또래 글은 또래에게만, '환자끼리만'은 환자에게만, 가린 사람 글은 빼고.
- 글 칸은 쓴 사람 열쇠로 암호화한다. 걸린 글은 저장도 로그도 하지 않는다(filter).
"""

from dataclasses import dataclass
from datetime import timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import crypto, errors, knobs, rows
from ..models import (
    CmBoard,
    CmComment,
    CmDigestPost,
    CmGroup,
    CmHide,
    CmMember,
    CmMessage,
    CmPost,
    CmPostMark,
    CmProfile,
    CmReaction,
    CmSave,
)
from . import entry, filter, notices, notify, profile, stage, talk
from .people import TEEN, Who

TOPICS = ("med", "side", "visit", "life", "work", "care", "money", "mind")
CELLS = ("situation", "tried", "outcome", "again")
TITLE_MAX, CELL_MAX, COMMENT_MAX = 40, 1000, 500
PAGE = 20
EXCERPT = 60
SEARCHED = 1000  # 찾을 때 풀어 보는 글 수
KEEP_DELETED = timedelta(days=30)


@dataclass(frozen=True)
class Draft:
    title: str
    cells: dict[str, str]
    topic: str
    audience: str = "all"


# ── 누가 보나 ───────────────────────────────────────────────────


def seat(db: Session, group_id: str, w: Who) -> talk.Seat:
    """글을 읽을 수 있는 사람: 회원, 그리고 내보내진 사람(읽기만, CM11b). 다시 못 들어오게 된 사람은 못 읽는다"""
    m = entry.member_of(db, group_id, w.person_id)
    g = db.get(CmGroup, group_id)
    if g is not None and g.status != "ready" and m is not None and m.status == "removed":
        return talk.Seat(g, m, None)
    return talk.seat(db, group_id, w)


def _writer(db: Session, group_id: str, w: Who) -> talk.Seat:
    s = talk.seat(db, group_id, w)
    talk.require_write(db, s, w)
    return s


def _seen(s: talk.Seat, w: Who) -> sa.Select[tuple[CmPost]]:
    q = (
        sa.select(CmPost)
        .join(CmGroup, CmGroup.id == CmPost.group_id)
        .where(
            CmGroup.age_band == s.group.age_band,
            CmPost.deleted_at.is_(None),
            CmPost.folded_at.is_(None),
            CmPost.person_id.not_in(sa.select(CmHide.hidden_id).where(CmHide.person_id == w.person_id)),
        )
    )
    return q if w.role == "patient" else q.where(CmPost.audience == "all")


def find(db: Session, s: talk.Seat, w: Who, post_id: str) -> CmPost:
    p = db.scalar(_seen(s, w).where(CmPost.id == post_id))
    if p is None:
        raise errors.fail(errors.CM_GONE)
    return p


def _own(db: Session, w: Who, post_id: str) -> CmPost:
    p = db.get(CmPost, post_id)
    if p is None or p.person_id != w.person_id or p.deleted_at is not None:
        raise errors.fail(errors.CM_GONE)
    return p


# ── 읽기 ────────────────────────────────────────────────────────


def text_of(db: Session, p: CmPost | CmComment, column: str) -> str:
    blob = getattr(p, column)
    if blob is None:
        return ""
    keys = crypto.keys_for(db, p.person_id, create=False)
    return crypto.decrypt(keys, p.__tablename__, column, p.id, blob)


def _marks(db: Session, ids: list[str]) -> dict[str, dict[str, int]]:
    out: dict[str, dict[str, int]] = {}
    q = sa.select(CmPostMark.post_id, CmPostMark.code, sa.func.count()).where(CmPostMark.post_id.in_(ids))
    for pid, code, n in db.execute(q.group_by(CmPostMark.post_id, CmPostMark.code)):
        out.setdefault(pid, {})[code] = n
    return out


def _live_comments(ids: list[str]) -> list[sa.ColumnElement[bool]]:
    return [CmComment.post_id.in_(ids), CmComment.deleted_at.is_(None), CmComment.folded_at.is_(None)]


def _cards(db: Session, s: talk.Seat, w: Who, posts: list[CmPost]) -> list[dict]:
    ids = [p.id for p in posts]
    marks = _marks(db, ids)
    mine: dict[str, list[str]] = {}
    q = sa.select(CmPostMark.post_id, CmPostMark.code).where(
        CmPostMark.post_id.in_(ids), CmPostMark.person_id == w.person_id
    )
    for pid, code in db.execute(q):
        mine.setdefault(pid, []).append(code)
    counts = db.execute(
        sa.select(CmComment.post_id, sa.func.count()).where(*_live_comments(ids)).group_by(CmComment.post_id)
    )
    said = {pid: n for pid, n in counts}
    saved = set(
        db.scalars(sa.select(CmSave.target_id).where(CmSave.person_id == w.person_id, CmSave.target_id.in_(ids)))
    )
    boards = {
        bid: name
        for bid, name in db.execute(
            sa.select(CmBoard.id, CmBoard.name).where(CmBoard.id.in_({p.board_id for p in posts}))
        )
    }
    ages = profile.ages(db, {p.person_id for p in posts}) if s.group.age_band == TEEN else {}
    return [
        {
            "id": p.id,
            "topic": p.topic,
            "board": boards.get(p.board_id, ""),
            "role": p.role,
            "age": ages.get(p.person_id),
            "condition": text_of(db, p, "shown_condition"),
            "stage": text_of(db, p, "shown_stage"),
            "audience": p.audience,
            "title": text_of(db, p, "title"),
            "excerpt": text_of(db, p, "tried")[:EXCERPT],
            "counts": {code: marks.get(p.id, {}).get(code, 0) for code in ("helped", "tried")},
            "marks": sorted(mine.get(p.id, [])),
            "comments": said.get(p.id, 0),
            "saved": p.id in saved,
            "picked": p.picked_ord is not None,
            "mine": p.person_id == w.person_id,
            "at": rows.to_json("timestamptz", p.created_at),
        }
        for p in posts
    ]


def my_boards(db: Session, s: talk.Seat, w: Who) -> list[str]:
    """내 묶음 = 들어와 있는 모임의 큰 묶음(지금 연 모임은 늘 든다)"""
    q = (
        sa.select(CmGroup.board_id)
        .join(CmMember, CmMember.group_id == CmGroup.id)
        .where(
            CmMember.person_id == w.person_id,
            CmMember.status.in_(entry.MEMBER),
            CmGroup.age_band == s.group.age_band,
        )
    )
    return sorted({s.group.board_id, *db.scalars(q)})


def page(db: Session, group_id: str, w: Who, *, topic: str | None, item: str | None, skip: int) -> dict:
    """목록 한 쪽(CM6). topic이 있으면 모든 묶음에서 평가를 많이 받은 차례, 없으면 내 묶음의 새 글 차례"""
    s = seat(db, group_id, w)
    q = _seen(s, w)
    if item is not None:
        q = q.join(CmDigestPost, CmDigestPost.post_id == CmPost.id).where(CmDigestPost.item_id == item)
    elif topic is not None:
        n = (
            sa.select(sa.func.count())
            .select_from(CmPostMark)
            .where(CmPostMark.post_id == CmPost.id)
            .correlate(CmPost)
            .scalar_subquery()
        )
        q = q.where(CmPost.topic == topic).order_by(n.desc())
    else:
        q = q.where(CmPost.board_id.in_(my_boards(db, s, w)))
    first: list[CmPost] = []
    if item is None:
        # 운영팀이 고른 글은 셋까지 맨 위. 아래 목록에는 다시 나오지 않는다
        picked = q.order_by(None).where(CmPost.picked_ord.is_not(None))
        first = list(
            db.scalars(
                picked.order_by(CmPost.picked_ord, CmPost.created_at.desc()).limit(knobs.value(db, "cm_picked_max"))
            )
        )
        q = q.where(CmPost.id.not_in([p.id for p in first]))
    lines = list(db.scalars(q.order_by(CmPost.created_at.desc(), CmPost.id).offset(skip).limit(PAGE + 1)))
    board = db.get(CmBoard, s.group.board_id)
    out: dict = {
        "board": board.name if board is not None else "",
        "posts": _cards(db, s, w, [*([] if skip else first), *lines[:PAGE]]),
        "more": len(lines) > PAGE,
        "can_write": s.member.status == "active" and not talk.read_only(s.group, w),
        "write_days": _wait_days(db, s),
        "role": w.role,
        "band": s.group.age_band,
    }
    if skip == 0 and item is None:
        out["notice"] = notices.share(db, s.group)
        out["digest"] = notices.digest(db, s, w, topic)
    return out


def search(db: Session, group_id: str, w: Who, word: str) -> dict:
    """글 찾기: 제목과 네 칸을 풀어 견준다. 찾은 낱말은 어디에도 남기지 않는다"""
    s = seat(db, group_id, w)
    key = filter.key(word)
    if len(key) < 2:
        raise errors.fail(errors.INVALID_REQUEST)
    found: list[CmPost] = []
    for p in db.scalars(_seen(s, w).order_by(CmPost.created_at.desc()).limit(SEARCHED)):
        if any(key in filter.key(text_of(db, p, c)) for c in ("title", *CELLS)):
            found.append(p)
            if len(found) == PAGE:
                break
    return {"posts": _cards(db, s, w, found), "more": False}


def saved(db: Session, group_id: str, w: Who) -> dict:
    s = seat(db, group_id, w)
    q = _seen(s, w).join(CmSave, CmSave.target_id == CmPost.id).where(CmSave.person_id == w.person_id)
    return {"posts": _cards(db, s, w, list(db.scalars(q.order_by(CmSave.created_at.desc())))), "more": False}


def view(db: Session, group_id: str, w: Who, post_id: str) -> dict:
    """글 한 장과 댓글(CM7)"""
    s = seat(db, group_id, w)
    return _view(db, s, w, find(db, s, w, post_id))


def _view(db: Session, s: talk.Seat, w: Who, p: CmPost) -> dict:
    teen = s.group.age_band == TEEN
    lines = list(
        db.scalars(sa.select(CmComment).where(CmComment.post_id == p.id).order_by(CmComment.created_at, CmComment.id))
    )
    away = talk.hidden(db, w.person_id)
    who = talk.people_of(db, {p.person_id, *(c.person_id for c in lines)}, teen=teen, me=w.person_id)
    hearts: dict[str, int] = {}
    mine: set[str] = set()
    q = sa.select(CmReaction.target_id, CmReaction.person_id).where(
        CmReaction.target_kind == "comment", CmReaction.target_id.in_([c.id for c in lines])
    )
    for cid, pid in db.execute(q):
        hearts[cid] = hearts.get(cid, 0) + 1
        if pid == w.person_id:
            mine.add(cid)
    parents = {c.parent_id for c in lines if c.deleted_at is None and c.folded_at is None}
    out = []
    for c in lines:
        gone = c.deleted_at is not None or c.folded_at is not None or c.person_id in away
        if gone and c.id not in parents:  # 답글이 달린 댓글만 '지운 댓글이에요' 자리로 남는다
            continue
        out.append(
            {
                "id": c.id,
                "parent": c.parent_id,
                "who": None if gone else who.get(c.person_id),
                "writer": c.person_id == p.person_id and not gone,
                "text": "" if gone else text_of(db, c, "body"),
                "hearts": 0 if gone else hearts.get(c.id, 0),
                "liked": c.id in mine and not gone,
                "gone": gone,
                "at": rows.to_json("timestamptz", c.created_at),
            }
        )
    return {
        **_cards(db, s, w, [p])[0],
        **{c: text_of(db, p, c) for c in CELLS},
        "who": who.get(p.person_id),
        "thread": out,
        "can_write": s.member.status == "active" and not talk.read_only(s.group, w),
        # 신고 안내의 수. 내보내진 사람은 읽기만 하므로 비운다
        "report_fold": knobs.value(db, "cm_report_fold_max") if s.member.status in entry.MEMBER else None,
        "band": s.group.age_band,
    }


# ── 쓰기 ────────────────────────────────────────────────────────


def _wait_days(db: Session, s: talk.Seat) -> int:
    """새로 온 사람이 글을 쓸 수 있을 때까지의 날(cm_new_days, 3단계). 0이면 쓸 수 있다"""
    days = stage.value(db, "cm_new_days")
    return days if days and rows.now() < rows._aware(s.member.joined_at) + timedelta(days=days) else 0


def _clean(db: Session, w: Who, d: Draft) -> tuple[str, dict[str, str], str | None]:
    title = profile.clean(d.title)
    cells = {c: d.cells.get(c, "").strip() for c in CELLS}
    if d.topic not in TOPICS or not title or len(title) > TITLE_MAX:
        raise errors.fail(errors.INVALID_REQUEST)
    if any(len(v) > CELL_MAX for v in cells.values()) or not all(cells[c] for c in CELLS[:3]):
        raise errors.fail(errors.INVALID_REQUEST)
    if d.audience not in ("all", "patient") or (d.audience == "patient" and w.role != "patient"):
        raise errors.fail(errors.INVALID_REQUEST)
    return title, cells, talk.notice(db, "\n".join((title, *cells.values())))


def _fill(db: Session, w: Who, p: CmPost, title: str, cells: dict[str, str]) -> None:
    keys = crypto.keys_for(db, w.person_id)
    for column, text in {"title": title, **cells}.items():
        setattr(p, column, crypto.encrypt(keys, "cm_post", column, p.id, text) if text else None)


def write(db: Session, group_id: str, w: Who, *, post_id: str, draft: Draft, from_message: str | None) -> dict:
    """글 올리기(CM12w · CM12). 같은 번호로 다시 오면 처음 것을 그대로 돌려준다"""
    s = _writer(db, group_id, w)
    again = db.get(CmPost, post_id)
    if again is not None:
        if again.person_id != w.person_id:
            raise errors.fail(errors.INVALID_REQUEST)
        return {**_view(db, s, w, again), "help": False}
    days = _wait_days(db, s)
    if days:
        raise errors.fail(errors.CM_NEW_LIMIT, days=days)
    if from_message is not None:  # 대화에서 옮기는 글은 내가 쓴 말만
        m = db.get(CmMessage, from_message)
        if m is None or m.person_id != w.person_id or m.deleted_at is not None:
            raise errors.fail(errors.CM_GONE)
    title, cells, code = _clean(db, w, draft)
    p = CmPost(
        id=post_id,
        board_id=s.group.board_id,
        group_id=s.group.id,
        person_id=w.person_id,
        topic=draft.topic,
        role=w.role,
        audience=draft.audience,
    )
    _fill(db, w, p, title, cells)
    me = profile.of(db, w.person_id)
    keys = crypto.keys_for(db, w.person_id)
    for tag in ("condition", "stage"):
        shown = profile.read(db, me, f"shown_{tag}") if me is not None else ""
        if shown:
            column = f"shown_{tag}"
            setattr(p, column, crypto.encrypt(keys, "cm_post", column, p.id, shown))
    db.add(p)
    db.flush()
    talk.urgent(db, code, w.person_id, s.member.room_id)
    if from_message is not None:
        talk.answer_ask(db, w, from_message, "posted")
    return {**_view(db, s, w, p), "help": code == filter.URGENT}


def edit(db: Session, group_id: str, w: Who, post_id: str, draft: Draft) -> dict:
    s = _writer(db, group_id, w)
    p = _own(db, w, post_id)
    title, cells, code = _clean(db, w, draft)
    _fill(db, w, p, title, cells)
    p.topic, p.audience = draft.topic, draft.audience
    p.updated_at = rows.now()
    talk.urgent(db, code, w.person_id, s.member.room_id)
    db.flush()
    return {**_view(db, s, w, p), "help": code == filter.URGENT}


def remove(db: Session, group_id: str, w: Who, post_id: str) -> None:
    """내 글 지우기는 멈춘 사람도 된다. 모아 보기에서도 바로 빠진다"""
    seat(db, group_id, w)
    blank(db, [_own(db, w, post_id)])


def blank(db: Session, posts: list[CmPost]) -> None:
    now = rows.now()
    for p in posts:
        p.deleted_at = p.updated_at = now
        for column in ("title", *CELLS, "shown_condition", "shown_stage"):
            setattr(p, column, None)
        p.picked_ord = None
    ids = [p.id for p in posts]
    db.execute(sa.delete(CmSave).where(CmSave.target_kind == "post", CmSave.target_id.in_(ids)))
    db.execute(sa.delete(CmDigestPost).where(CmDigestPost.post_id.in_(ids)))
    db.flush()


def mark(db: Session, group_id: str, w: Who, post_id: str, code: str, on: bool) -> dict:
    s = _writer(db, group_id, w)
    p = find(db, s, w, post_id)
    if p.person_id == w.person_id:  # 내 글에는 평가를 하지 않는다
        raise errors.fail(errors.INVALID_REQUEST)
    key = (CmPostMark.post_id == p.id, CmPostMark.person_id == w.person_id, CmPostMark.code == code)
    db.execute(sa.delete(CmPostMark).where(*key))
    if on:
        db.add(CmPostMark(post_id=p.id, person_id=w.person_id, code=code))
    db.flush()
    return _view(db, s, w, p)


def save(db: Session, group_id: str, w: Who, post_id: str, on: bool) -> None:
    s = seat(db, group_id, w)
    p = find(db, s, w, post_id)
    db.execute(sa.delete(CmSave).where(CmSave.person_id == w.person_id, CmSave.target_id == p.id))
    if on:
        db.add(CmSave(person_id=w.person_id, target_kind="post", target_id=p.id))
    db.flush()


def hide_writer(db: Session, group_id: str, w: Who, post_id: str, on: bool) -> None:
    """이 글을 쓴 사람 가리기. 다른 모임 사람일 수 있어 글 번호로 가리킨다"""
    seat(db, group_id, w)
    p = db.get(CmPost, post_id)
    if p is None or p.person_id == w.person_id:
        raise errors.fail(errors.CM_GONE)
    db.execute(sa.delete(CmHide).where(CmHide.person_id == w.person_id, CmHide.hidden_id == p.person_id))
    if on:
        db.add(CmHide(person_id=w.person_id, hidden_id=p.person_id))
    db.flush()


# ── 댓글 ────────────────────────────────────────────────────────


def _comment(db: Session, p: CmPost, comment_id: str) -> CmComment:
    c = db.get(CmComment, comment_id)
    if c is None or c.post_id != p.id or c.deleted_at is not None or c.folded_at is not None:
        raise errors.fail(errors.CM_GONE)
    return c


def reply(db: Session, group_id: str, w: Who, post_id: str, *, comment_id: str, text: str, parent: str | None) -> dict:
    """댓글. 새로 온 사람도 쓸 수 있다. 답글은 한 단계라 답글의 답글은 거절한다"""
    s = _writer(db, group_id, w)
    p = find(db, s, w, post_id)
    text = text.strip()
    again = db.get(CmComment, comment_id)
    if again is not None:
        if again.person_id != w.person_id or again.post_id != p.id:
            raise errors.fail(errors.INVALID_REQUEST)
        return {**_view(db, s, w, p), "help": False}
    if not text or len(text) > COMMENT_MAX:
        raise errors.fail(errors.INVALID_REQUEST)
    if parent is not None and _comment(db, p, parent).parent_id is not None:
        raise errors.fail(errors.INVALID_REQUEST)
    talk.require_pace(db, CmComment, CmComment.person_id == w.person_id)
    code = talk.notice(db, text)
    c = CmComment(id=comment_id, post_id=p.id, parent_id=parent, person_id=w.person_id)
    c.body = crypto.encrypt(crypto.keys_for(db, w.person_id), "cm_comment", "body", c.id, text)
    db.add(c)
    notify.commented(db, p.group_id, p.person_id, w.person_id, p.id)
    talk.urgent(db, code, w.person_id, s.member.room_id)
    db.flush()
    return {**_view(db, s, w, p), "help": code == filter.URGENT}


def drop_reply(db: Session, group_id: str, w: Who, post_id: str, comment_id: str) -> dict:
    s = seat(db, group_id, w)
    p = find(db, s, w, post_id)
    c = _comment(db, p, comment_id)
    if c.person_id != w.person_id:
        raise errors.fail(errors.CM_GONE)
    c.deleted_at = c.updated_at = rows.now()
    c.body = None
    db.execute(sa.delete(CmReaction).where(CmReaction.target_kind == "comment", CmReaction.target_id == c.id))
    db.flush()
    return _view(db, s, w, p)


def like(db: Session, group_id: str, w: Who, post_id: str, comment_id: str, on: bool) -> dict:
    s = _writer(db, group_id, w)
    p = find(db, s, w, post_id)
    c = _comment(db, p, comment_id)
    db.execute(sa.delete(CmReaction).where(CmReaction.target_id == c.id, CmReaction.person_id == w.person_id))
    if on:
        db.add(CmReaction(person_id=w.person_id, target_kind="comment", target_id=c.id, code="feel"))
    db.flush()
    return _view(db, s, w, p)


# ── 지우기 · 정기 작업 ──────────────────────────────────────────


def hide_all(db: Session, person_id: str, *, but: list[str], but_comments: list[str]) -> None:
    """초기화 · 탈퇴한 순간: 남기기로 한 것을 뺀 글과 댓글을 비운다"""
    mine = [CmPost.person_id == person_id, CmPost.deleted_at.is_(None), CmPost.id.not_in(but)]
    blank(db, list(db.scalars(sa.select(CmPost).where(*mine))))
    now = rows.now()
    db.execute(
        sa.update(CmComment)
        .where(CmComment.person_id == person_id, CmComment.deleted_at.is_(None), CmComment.id.not_in(but_comments))
        .values(deleted_at=now, updated_at=now, body=None)
    )
    db.execute(sa.delete(CmPostMark).where(CmPostMark.person_id == person_id))


def count_mine(db: Session, group_id: str, person_id: str) -> int:
    """이 모임에서 쓴 내 글 수(CM4o)"""
    return db.scalar(sa.select(sa.func.count()).select_from(CmPost).where(*_mine_in(group_id, person_id))) or 0


def _mine_in(group_id: str, person_id: str) -> list[sa.ColumnElement[bool]]:
    return [CmPost.person_id == person_id, CmPost.group_id == group_id, CmPost.deleted_at.is_(None)]


def remove_mine(db: Session, group_id: str, person_id: str) -> None:
    """모임에서 나가며 '내가 쓴 경험글도 지우기'(CM4o): 이 모임에 쓴 글과, 이 모임 글에 단 내 댓글"""
    blank(db, list(db.scalars(sa.select(CmPost).where(*_mine_in(group_id, person_id)))))
    now = rows.now()
    db.execute(
        sa.update(CmComment)
        .where(
            CmComment.person_id == person_id,
            CmComment.deleted_at.is_(None),
            CmComment.post_id.in_(sa.select(CmPost.id).where(CmPost.group_id == group_id)),
        )
        .values(deleted_at=now, updated_at=now, body=None)
        .execution_options(synchronize_session=False)
    )


def drop(db: Session, ids: list[str]) -> None:
    """글 줄을 지운다: 딸린 댓글 · 평가 · 저장 · 모아 보기까지"""
    if ids:
        drop_comments(db, list(db.scalars(sa.select(CmComment.id).where(CmComment.post_id.in_(ids)))))
        db.execute(sa.delete(CmSave).where(CmSave.target_kind == "post", CmSave.target_id.in_(ids)))
        for model in (CmPostMark, CmDigestPost):
            db.execute(sa.delete(model).where(model.post_id.in_(ids)))
        db.execute(sa.delete(CmPost).where(CmPost.id.in_(ids)))


def drop_comments(db: Session, ids: list[str]) -> None:
    """댓글 줄을 지운다. 남이 단 답글은 남기고 이은 자리만 비운다"""
    if ids:
        db.execute(sa.delete(CmReaction).where(CmReaction.target_kind == "comment", CmReaction.target_id.in_(ids)))
        db.execute(sa.update(CmComment).where(CmComment.parent_id.in_(ids)).values(parent_id=None))
        db.execute(sa.delete(CmComment).where(CmComment.id.in_(ids)))


def purge(db: Session) -> int:
    """지운 지 30일이 지난 글과 댓글"""
    old = rows.now() - KEEP_DELETED
    posts = list(db.scalars(sa.select(CmPost.id).where(CmPost.deleted_at <= old).limit(500)))
    said = list(db.scalars(sa.select(CmComment.id).where(CmComment.deleted_at <= old).limit(500)))
    drop(db, posts)
    drop_comments(db, said)
    return len(posts) + len(said)


def writer_name(db: Session, p: CmPost) -> str:
    """운영팀 화면에 보이는 모임 이름"""
    me = db.scalar(sa.select(CmProfile).where(CmProfile.person_id == p.person_id))
    return profile.read(db, me, "nickname") if me is not None else ""
