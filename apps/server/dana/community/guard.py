"""신고 · 내보내기 추천 · 검토(SRV-COM-12, FR-COM-020). 부르는 쪽이 bypass 안에서 부른다.

- 신고와 추천은 (모임, 사람)마다 하나인 검토 건(cm_case)에 모인다. 누가 했는지는 운영팀만 안다.
- 신고가 정한 수(cm_report_fold_max)가 되면 그 말을 접는다. 판매 · 돈 부탁 · 개인정보는 한 번에.
- 추천이 정한 수(cm_kick_votes_max)가 되면 쓰기를 멈춘다. 내보내는 것은 늘 운영팀이 정한다 — 저절로 내보내는 길은 없다.
- 다시 못 들어오게 한 것은 계정에서 만든 되돌릴 수 없는 값(cm_ban)으로만 남아, 초기화하고 다시 가입해도 이어진다.
"""

import hashlib
import json
from datetime import timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import crypto, errors, knobs, rows
from ..models import (
    AccountIdentity,
    AccountPerson,
    CmBan,
    CmCase,
    CmComment,
    CmGroup,
    CmMember,
    CmMessage,
    CmPost,
    CmReport,
    CmVote,
)
from . import entry, keeping, notify, posts, seats, signals, stage, talk
from .people import Who, today

REASONS = ("sell", "stop_med", "force_cure", "privacy", "money", "abuse", "flood", "etc")
ONCE = ("sell", "money", "privacy")  # cm_report_once를 켜면 한 번에 접는 까닭
BAN_REASONS = ("sell", "fraud", "drug", "child")
NONE, HIDE, REMOVE, BAN = "none", "hide", "remove", "ban"
STORY_MAX = 500
SNAP_MAX = 20  # 사본으로 남기는 말 수

type Said = CmMessage | CmPost | CmComment


# ── 검토 건 ─────────────────────────────────────────────────────


def open_case(db: Session, group_id: str, person_id: str) -> CmCase | None:
    return db.scalar(
        sa.select(CmCase).where(CmCase.group_id == group_id, CmCase.about_id == person_id, CmCase.status == "open")
    )


def _case(db: Session, group_id: str, person_id: str | None) -> CmCase:
    """이 사람의 열린 검토 건. 없으면 만든다. 모임 줄을 잠가 두 사람이 함께 신고해도 하나"""
    seats.lock(db, group_id)
    about = CmCase.about_id.is_(None) if person_id is None else CmCase.about_id == person_id
    c = db.scalar(sa.select(CmCase).where(CmCase.group_id == group_id, about, CmCase.status == "open").limit(1))
    if c is None:
        c = CmCase(group_id=group_id, about_id=person_id)
        db.add(c)
        db.flush()
    return c


def snaps(db: Session, c: CmCase) -> list[dict]:
    if c.snapshot is None or c.about_id is None:
        return []
    keys = crypto.keys_for(db, c.about_id, create=False)
    return json.loads(crypto.decrypt(keys, "cm_case", "snapshot", c.id, c.snapshot))


def _snap(db: Session, c: CmCase, kind: str, x: Said) -> None:
    """신고된 순간의 글을 남긴다: 쓴 사람이 지워도 운영팀이 보고 정할 수 있게"""
    lines = snaps(db, c)
    if c.about_id is None or len(lines) >= SNAP_MAX or any(s["id"] == x.id for s in lines):
        return
    if isinstance(x, CmMessage):
        text, at, room = talk.text_of(db, x), x.sent_at, x.room_id
    elif isinstance(x, CmPost):
        said = [posts.text_of(db, x, column) for column in ("title", *posts.CELLS)]
        text, at, room = "\n".join(t for t in said if t), x.created_at, None
    else:
        text, at, room = posts.text_of(db, x, "body"), x.created_at, None
    lines.append({"kind": kind, "id": x.id, "room_id": room, "text": text, "at": rows.to_json("timestamptz", at)})
    keys = crypto.keys_for(db, c.about_id)
    c.snapshot = crypto.encrypt(keys, "cm_case", "snapshot", c.id, json.dumps(lines, ensure_ascii=False))


def add_said(db: Session, c: CmCase, m: CmMessage) -> None:
    """운영팀이 살펴보다가 검토로 넘긴 말(CMA2)"""
    _snap(db, c, "message", m)
    db.flush()


def case_for(db: Session, group_id: str, person_id: str) -> CmCase:
    return _case(db, group_id, person_id)


# ── 신고 ────────────────────────────────────────────────────────


def _fold(x: Said, on: bool) -> None:
    x.folded_at = rows.now() if on else None
    x.updated_at = rows.now()  # 대화는 바뀐 말만 다시 받는다


def _group_of(db: Session, about: str, *near: str) -> str:
    """이 사람을 검토할 모임: 가까운 것부터, 그 사람이 들어와 있는 곳"""
    mine = list(
        db.scalars(
            sa.select(CmMember.group_id)
            .where(CmMember.person_id == about, CmMember.status.in_(entry.MEMBER))
            .order_by(CmMember.joined_at)
        )
    )
    return next((g for g in near if g in mine), mine[0] if mine else near[0])


def _target(db: Session, s: talk.Seat, w: Who, kind: str, target_id: str) -> tuple[Said | None, str | None, str]:
    """(신고된 글, 쓴 사람, 검토할 모임). 볼 수 없는 것은 신고할 수도 없다"""
    if kind == "group":
        if target_id != s.group.id:
            raise errors.fail(errors.CM_GONE)
        return None, None, s.group.id
    if kind == "person":
        about = talk.person_by_ref(db, s, target_id).person_id
        return None, about, s.group.id
    if kind == "message":
        if s.room is None:
            raise errors.fail(errors.CM_GONE)
        m = talk.find(db, s.room, target_id)
        return m, m.person_id, s.group.id
    if kind == "post":
        p = posts.find(db, s, w, target_id)
        return p, p.person_id, _group_of(db, p.person_id, p.group_id)
    c = db.get(CmComment, target_id)
    if c is None or c.deleted_at is not None or c.folded_at is not None:
        raise errors.fail(errors.CM_GONE)
    p = posts.find(db, s, w, c.post_id)
    return c, c.person_id, _group_of(db, c.person_id, s.group.id, p.group_id)


def report(db: Session, group_id: str, w: Who, kind: str, target_id: str, reason: str) -> dict:
    """신고하기(CM9p). 멈춘 사람도 신고는 할 수 있다"""
    s = posts.seat(db, group_id, w)
    x, about, where = _target(db, s, w, kind, target_id)
    if about == w.person_id or (about is None and kind != "group"):
        raise errors.fail(errors.INVALID_REQUEST)
    c = _case(db, where, about)
    same = (CmReport.target_kind == kind, CmReport.target_id == target_id)
    if db.scalar(sa.select(CmReport.id).where(CmReport.person_id == w.person_id, *same)) is not None:
        raise errors.fail(errors.CM_ALREADY)
    db.add(
        CmReport(
            person_id=w.person_id, target_kind=kind, target_id=target_id, about_id=about, reason=reason, case_id=c.id
        )
    )
    db.flush()
    folded = False
    if x is not None:
        _snap(db, c, kind, x)
        n = db.scalar(sa.select(sa.func.count()).select_from(CmReport).where(CmReport.case_id == c.id, *same)) or 0
        once = reason in ONCE and bool(knobs.value(db, "cm_report_once"))
        if once or n >= knobs.value(db, "cm_report_fold_max"):
            _fold(x, True)
            folded = True
    if about is not None:
        signals.hit_in(db, signals.REPORTED, about, where)
    db.flush()
    return {"folded": folded}


# ── 내보내기 추천 ───────────────────────────────────────────────


def _may_vote(db: Session, s: talk.Seat, w: Who) -> None:
    now = rows.now()
    blocked = now - timedelta(days=knobs.value(db, "cm_vote_ban_days"))
    wrong = (
        sa.select(CmVote.id)
        .join(CmCase, CmCase.id == CmVote.case_id)
        .where(CmVote.voter_id == w.person_id, CmCase.result == NONE, CmCase.decided_at > blocked)
    )
    if db.scalar(wrong.limit(1)) is not None:
        raise errors.fail(errors.CM_VOTE_NO, why="blocked")
    days = stage.value(db, "cm_vote_member_days")
    if days and now < rows._aware(s.member.joined_at) + timedelta(days=days):
        raise errors.fail(errors.CM_VOTE_NO, why="days", days=days)
    limit = stage.value(db, "cm_vote_daily_max")
    if limit:
        from . import daily_card

        since = daily_card.day_start(today())
        n = db.scalar(
            sa.select(sa.func.count())
            .select_from(CmVote)
            .where(CmVote.voter_id == w.person_id, CmVote.created_at >= since)
        )
        if (n or 0) >= limit:
            raise errors.fail(errors.CM_VOTE_NO, why="daily", limit=limit)


def vote(db: Session, group_id: str, w: Who, ref: str, reason: str) -> dict:
    """내보내기 추천(CM10). 5명째에 쓰기를 멈추고 운영팀에 바로 알린다"""
    s = talk.seat(db, group_id, w)
    talk.require_write(db, s, w)
    about = talk.person_by_ref(db, s, ref).person_id
    if keeping.left(db, about):
        raise errors.fail(errors.CM_GONE)
    m = entry.member_of(db, group_id, about)
    if about == w.person_id:
        raise errors.fail(errors.INVALID_REQUEST)
    if m is None or m.status not in entry.MEMBER:
        raise errors.fail(errors.CM_GONE)
    c = _case(db, group_id, about)
    old = sa.select(CmVote.id).where(
        CmVote.group_id == group_id, CmVote.voter_id == w.person_id, CmVote.about_id == about
    )
    if db.scalar(old) is not None:
        raise errors.fail(errors.CM_ALREADY)
    _may_vote(db, s, w)
    db.add(CmVote(group_id=group_id, voter_id=w.person_id, about_id=about, reason=reason, case_id=c.id))
    db.flush()
    n = db.scalar(sa.select(sa.func.count()).select_from(CmVote).where(CmVote.case_id == c.id)) or 0
    if n >= knobs.value(db, "cm_kick_votes_max") and c.muted_at is None:
        m.status = "muted"
        c.muted_at = rows.now()
        notify.judged(db, group_id, about)
        if together(db, c):
            signals.hit(db, signals.TOGETHER, about, m.room_id)
        signals.alert(db)
    db.flush()
    return {"ok": True}


def together(db: Session, c: CmCase) -> int:
    """이 건을 추천한 사람 가운데 셋 이상이 함께 추천한 다른 건의 수"""
    here = sa.select(CmVote.voter_id).where(CmVote.case_id == c.id)
    q = (
        sa.select(CmVote.case_id)
        .where(CmVote.voter_id.in_(here), CmVote.case_id.is_not(None), CmVote.case_id != c.id)
        .group_by(CmVote.case_id)
        .having(sa.func.count() >= 3)
    )
    return len(list(db.scalars(q)))


# ── 멈춘 사람 · 내보내진 사람 ────────────────────────────────────


def held(db: Session, group_id: str, person_id: str) -> bool:
    """멈춘 채 나갔다 다시 들어와도 검토는 이어진다(CM4o)"""
    c = open_case(db, group_id, person_id)
    return c is not None and c.muted_at is not None


def top_reason(db: Session, c: CmCase) -> str | None:
    """알려진 까닭: 추천에서 가장 많은 것, 추천이 없으면 신고에서"""
    for model in (CmVote, CmReport):
        q = sa.select(model.reason).where(model.case_id == c.id).group_by(model.reason)
        top = db.scalar(q.order_by(sa.func.count().desc(), model.reason).limit(1))
        if top is not None:
            return top
    return None


def mine(db: Session, group_id: str, w: Who) -> dict:
    """CM11 · CM11b에 보일 것. 누가 신고 · 추천했는지는 없다"""
    g = db.get(CmGroup, group_id)
    m = entry.member_of(db, group_id, w.person_id)
    status = m.status if m is not None else ""
    if status != "muted" and banned(db, w.person_id):  # 들어온 적 없는 모임도 같은 안내를 본다
        status = "banned"
    if g is None or status not in ("muted", "removed", "banned"):
        raise errors.fail(errors.CM_NOT_MEMBER)
    out: dict = {"group": {"id": g.id, "name": g.name}, "status": status, "reason": None, "told": False, "date": None}
    if status == "muted":
        c = open_case(db, group_id, w.person_id)
        if c is not None:
            out |= {"reason": top_reason(db, c), "told": c.told_at is not None}
        return out
    last = db.scalar(
        sa.select(CmCase)
        .where(CmCase.about_id == w.person_id, CmCase.result.in_((REMOVE, BAN)))
        .order_by(sa.case((CmCase.group_id == group_id, 0), else_=1), CmCase.decided_at.desc())
        .limit(1)
    )
    out["reason"] = last.result_reason if last is not None else None
    if m is not None and status == "removed" and m.return_date is not None:
        out["date"] = m.return_date.isoformat()
    return out


def tell(db: Session, group_id: str, w: Who, text: str) -> dict:
    """내 이야기 보내기: 한 번만"""
    text = text.strip()
    if not text or len(text) > STORY_MAX:
        raise errors.fail(errors.INVALID_REQUEST)
    seats.lock(db, group_id)
    m = entry.member_of(db, group_id, w.person_id)
    c = open_case(db, group_id, w.person_id)
    if m is None or m.status != "muted" or c is None:
        raise errors.fail(errors.CM_NOT_MEMBER)
    if c.told_at is not None:
        raise errors.fail(errors.CM_REQUEST_ALREADY)
    c.own_story = crypto.encrypt(crypto.keys_for(db, w.person_id), "cm_case", "own_story", c.id, text)
    c.told_at = rows.now()
    db.flush()
    return mine(db, group_id, w)


def story(db: Session, c: CmCase) -> str:
    if c.own_story is None or c.about_id is None:
        return ""
    return crypto.decrypt(crypto.keys_for(db, c.about_id, create=False), "cm_case", "own_story", c.id, c.own_story)


# ── 처분(관리자 CMA1) ───────────────────────────────────────────


def _said(db: Session, c: CmCase) -> list[Said]:
    """이 건에서 신고된 말 · 글 · 댓글"""
    q = sa.select(CmReport.target_kind, CmReport.target_id).where(CmReport.case_id == c.id).distinct()
    wanted = {(kind, tid) for kind, tid in db.execute(q)} | {(s["kind"], s["id"]) for s in snaps(db, c)}
    out: list[Said] = []
    for kind, tid in sorted(wanted):
        x: Said | None = None
        if kind == "message":
            x = db.get(CmMessage, tid)
        elif kind == "post":
            x = db.get(CmPost, tid)
        elif kind == "comment":
            x = db.get(CmComment, tid)
        if x is not None and x.deleted_at is None:
            out.append(x)
    return out


def decide(
    db: Session, c: CmCase, *, result: str, shown: str | None, ban_reason: str | None, admin_id: str | None
) -> None:
    """처분 넷. shown은 본인에게 보이는 까닭"""
    if c.status != "open" or (c.about_id is None and result != NONE):
        raise errors.fail(errors.ADMIN_CM_BAD)
    if (result == BAN) != (ban_reason in BAN_REASONS) or (result in (REMOVE, BAN) and shown not in REASONS):
        raise errors.fail(errors.ADMIN_CM_BAD)
    now = rows.now()
    for x in _said(db, c):
        if result == NONE or x.folded_at is None:
            _fold(x, result != NONE)
    m = entry.member_of(db, c.group_id, c.about_id) if c.about_id is not None else None
    if c.about_id is not None and (
        result != NONE or c.muted_at is not None
    ):  # 잘못 없는 신고는 있었다는 것도 알리지 않는다
        notify.judged(db, c.group_id, c.about_id)
    if result in (NONE, HIDE):
        if m is not None and m.status == "muted":
            m.status = "active"
    elif result == REMOVE and m is not None:
        m.status, m.room_id, m.wait_at = "removed", None, None
        m.return_date = today() + timedelta(days=knobs.value(db, "cm_return_days"))
    elif result == BAN and c.about_id is not None and ban_reason is not None:
        _ban(db, c.about_id, ban_reason)
    c.status, c.result, c.result_reason = "closed", result, shown if result != NONE else None
    c.decided_at, c.decided_by = now, admin_id
    db.flush()
    if result == REMOVE:
        seats.fill(db, c.group_id)


# ── 다시 못 들어오게 ─────────────────────────────────────────────


def _hashes(db: Session, person_id: str) -> list[str]:
    """이 사람 계정들의 값. 가입 표의 값을 한 번 더 섞어, 두 표를 나란히 놓아도 이어지지 않는다"""
    q = (
        sa.select(AccountIdentity.subject_hash)
        .join(AccountPerson, AccountPerson.account_id == AccountIdentity.account_id)
        .where(
            AccountPerson.person_id == person_id, AccountPerson.ended_at.is_(None), AccountIdentity.revoked_at.is_(None)
        )
    )
    return [hashlib.sha256(f"cm-ban:{h}".encode()).hexdigest() for h in db.scalars(q)]


def _ban(db: Session, person_id: str, reason: str) -> None:
    until = rows.now() + timedelta(days=knobs.value(db, "cm_ban_keep_days"))
    for h in _hashes(db, person_id):
        old = db.scalar(sa.select(CmBan).where(CmBan.account_hash == h))
        if old is None:
            db.add(CmBan(account_hash=h, case_reason=reason, expires_at=until))
        else:
            old.case_reason, old.expires_at = reason, until
    lines = list(db.scalars(sa.select(CmMember).where(CmMember.person_id == person_id)))
    for m in lines:
        m.status, m.room_id, m.wait_at, m.return_date = "banned", None, None, None
    db.flush()
    for gid in sorted({m.group_id for m in lines}):
        seats.fill(db, gid)


def banned(db: Session, person_id: str) -> bool:
    q = sa.select(CmBan.id).where(CmBan.account_hash.in_(_hashes(db, person_id)), CmBan.expires_at > rows.now())
    return db.scalar(q.limit(1)) is not None


# ── 정기 작업 ───────────────────────────────────────────────────


def tick(db: Session) -> dict:
    now = rows.now()
    back = db.execute(  # 돌아올 날이 된 사람은 다시 들어올 수 있는 모임으로 보인다
        sa.update(CmMember)
        .where(CmMember.status == "removed", CmMember.return_date <= today())
        .values(status="left", return_date=None, updated_at=now)
    ).rowcount
    every = timedelta(hours=knobs.value(db, "cm_remind_hours"))
    late = list(
        db.scalars(
            sa.select(CmCase).where(
                CmCase.status == "open",
                CmCase.muted_at.is_not(None),
                sa.func.coalesce(CmCase.reminded_at, CmCase.muted_at) <= now - every,
            )
        )
    )
    for c in late:
        c.reminded_at = now
    if late:
        signals.alert(db)
    db.execute(sa.delete(CmBan).where(CmBan.expires_at <= now))
    old = now - timedelta(days=knobs.value(db, "cm_keep_days"))  # 끝난 건의 말 사본도 대화와 같은 기간만
    db.execute(
        sa.update(CmCase)
        .where(CmCase.decided_at <= old, sa.or_(CmCase.snapshot.is_not(None), CmCase.own_story.is_not(None)))
        .values(snapshot=None, own_story=None)
    )
    db.flush()
    return {"cm_back": back, "cm_reminded": len(late)}


def drop(db: Session, person_id: str) -> None:
    """초기화 · 탈퇴 30일 뒤: 이 사람이 한 것과 이 사람에 대한 것. cm_ban은 남는다"""
    cases = list(db.scalars(sa.select(CmCase.id).where(CmCase.about_id == person_id)))
    for model, owner in ((CmReport, CmReport.person_id), (CmVote, CmVote.voter_id)):
        db.execute(
            sa.delete(model).where(sa.or_(owner == person_id, model.about_id == person_id, model.case_id.in_(cases)))
        )
    db.execute(sa.delete(CmCase).where(CmCase.id.in_(cases)))
