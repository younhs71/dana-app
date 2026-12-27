"""운영 한 장(SRV-COM-26, FR-COM-012 · 022 · 028 · 029). 관리자 웹이 bypass 안에서 부른다.

하루 요약은 서버가 센 숫자와 급한 낱말이 있었는지만이다. 말의 내용을 간추리지 않는다.
"""

from datetime import timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session, aliased

from .. import knobs, rows
from ..models import (
    AccountPerson,
    CmBoard,
    CmCase,
    CmComment,
    CmCondGroup,
    CmGroup,
    CmMember,
    CmMessage,
    CmNameAsk,
    CmNotice,
    CmPost,
    CmQuestion,
    CmReaction,
    CmReport,
    CmRequest,
    CmRoom,
    CmSignal,
)
from . import daily_card, entry, profile, seats, stage
from .people import TEEN, today

SPOKEN = CmMessage.kind.in_(("text", "sticker", "lived"))


def _nickname(db: Session, person_id: str | None) -> str:
    me = profile.of(db, person_id) if person_id is not None else None
    return profile.read(db, me, "nickname") if me is not None else ""


def room_names(db: Session) -> dict[str, dict]:
    """{방 번호: 모임 이름 · 몇째 방 · 나이대}. 또래 방이 맨 앞, 그다음 모두의 방 · 묶음 차례"""
    q = (
        sa.select(CmRoom, CmGroup)
        .join(CmGroup, CmGroup.id == CmRoom.group_id)
        .join(CmBoard, CmBoard.id == CmGroup.board_id)
        .where(CmGroup.status != "ready")
        .order_by(
            sa.case((CmGroup.age_band == TEEN, 0), else_=1),
            sa.case((CmGroup.kind == "all", 0), else_=1),
            CmBoard.ord,
            CmGroup.name,
            CmRoom.ord,
        )
    )
    return {
        r.id: {"id": r.id, "group_id": g.id, "group": g.name, "no": r.ord + 1, "band": g.age_band, "status": r.status}
        for r, g in db.execute(q)
    }


def _count(db: Session, model: type, *where: sa.ColumnElement[bool]) -> int:
    return db.scalar(sa.select(sa.func.count()).select_from(model).where(*where)) or 0


def yesterday(db: Session) -> list[dict]:
    """방마다 어제 말 수 · 말한 사람 수 · 걸린 말 수 · 급한 낱말이 있었는지"""
    day = today() - timedelta(days=1)
    start, end = daily_card.day_start(day), daily_card.day_start(today())
    q = sa.select(CmMessage.room_id, sa.func.count(), sa.func.count(sa.distinct(CmMessage.person_id))).where(
        CmMessage.sent_at >= start, CmMessage.sent_at < end, SPOKEN
    )
    said = {rid: (n, who) for rid, n, who in db.execute(q.group_by(CmMessage.room_id))}
    marks: dict[tuple[str | None, str], int] = {}
    for rid, kind, n in db.execute(
        sa.select(CmSignal.room_id, CmSignal.kind, sa.func.sum(CmSignal.hits))
        .where(CmSignal.local_date == day)
        .group_by(CmSignal.room_id, CmSignal.kind)
    ):
        marks[(rid, kind)] = int(n)
    return [
        {
            **r,
            "messages": said.get(rid, (0, 0))[0],
            "people": said.get(rid, (0, 0))[1],
            "blocked": marks.get((rid, "blocked"), 0),
            "urgent": marks.get((rid, "urgent"), 0) > 0,
        }
        for rid, r in room_names(db).items()
    ]


def hellos(db: Session) -> list[dict]:
    """하루가 지나도록 답도 공감도 없는 첫 말(지난 사흘 안에 온 것)"""
    now = rows.now()
    first = (
        sa.select(CmMessage.person_id, CmMessage.room_id, sa.func.min(CmMessage.seq).label("seq"))
        .where(SPOKEN, CmMessage.person_id.is_not(None))
        .group_by(CmMessage.person_id, CmMessage.room_id)
        .subquery()
    )
    reply = aliased(CmMessage)
    q = (
        sa.select(CmMessage)
        .join(first, sa.and_(first.c.room_id == CmMessage.room_id, first.c.seq == CmMessage.seq))
        .where(
            CmMessage.sent_at <= now - timedelta(days=1),
            CmMessage.sent_at > now - timedelta(days=4),
            CmMessage.deleted_at.is_(None),
            CmMessage.folded_at.is_(None),
            ~sa.exists().where(reply.reply_to_id == CmMessage.id),
            ~sa.exists().where(CmReaction.target_id == CmMessage.id),
        )
        .order_by(CmMessage.sent_at.desc())
        .limit(20)
    )
    names = room_names(db)
    return [
        {
            "room_id": m.room_id,
            "group": names[m.room_id]["group"],
            "seq": m.seq,
            "nickname": _nickname(db, m.person_id),
            "at": rows.to_json("timestamptz", m.sent_at),
        }
        for m in db.scalars(q)
        if m.room_id in names
    ]


def wants(db: Session) -> list[dict]:
    """아직 안 연 모임과 알림 받기 수. 기준에 못 미쳐도 운영팀이 열 수 있어 모두 준다(ripe = 기준에 옴)"""
    need = knobs.value(db, "cm_want_open_max")
    n = sa.func.count(sa.distinct(CmRequest.person_id))
    q = (
        sa.select(CmGroup, n)
        .join(CmRequest, sa.and_(CmRequest.group_id == CmGroup.id, CmRequest.status == "waiting"))
        .where(CmGroup.status == "ready")
        .group_by(CmGroup.id)
        .order_by(n.desc(), CmGroup.name)
    )
    return [
        {"group_id": g.id, "board_id": g.board_id, "kind": g.kind, "name": g.name, "count": c, "ripe": c >= need}
        for g, c in db.execute(q)
    ]


def names(db: Session) -> list[dict]:
    """넣어 달라고 보낸 이름과 보낸 수. 누가 보냈는지는 어디에도 없다"""
    need = knobs.value(db, "cm_name_ask_max")
    near = {gid: name for gid, name in db.execute(sa.select(CmCondGroup.id, CmCondGroup.name))}
    by: dict[str, dict] = {}
    q = sa.select(CmNameAsk).where(CmNameAsk.closed_at.is_(None)).order_by(CmNameAsk.hits.desc(), CmNameAsk.name)
    for a in db.scalars(q):
        one = by.setdefault(a.name_key, {"key": a.name_key, "name": a.name, "near": None, "count": 0})
        one["count"] += a.hits
        one["near"] = one["near"] or near.get(a.cond_group_id or "")
    out = sorted(by.values(), key=lambda x: (-x["count"], x["name"]))
    return [{**x, "ripe": x["count"] >= need} for x in out]


def week(db: Session) -> dict:
    """파일럿 지표 셋(분자 · 분모). 비율은 화면이 만든다"""
    now = rows.now()
    span = timedelta(days=7)
    # 들어온 지 한 주가 지났고 다섯 주는 안 된 사람
    come = [CmMember.joined_at <= now - span, CmMember.joined_at > now - 5 * span]
    spoke = sa.exists().where(
        CmMessage.person_id == CmMember.person_id,
        CmMessage.room_id.in_(sa.select(CmRoom.id).where(CmRoom.group_id == CmMember.group_id)),
        SPOKEN,
        CmMessage.sent_at <= CmMember.joined_at + span,
    )
    asked = [CmQuestion.asked_date.is_not(None), CmQuestion.asked_date > today() - span]
    answered = sa.exists().where(CmMessage.question_id == CmQuestion.id)
    all_in = _count(db, CmMember, *come)
    return {
        "spoke": [_count(db, CmMember, *come, spoke), all_in],
        "answered": [_count(db, CmQuestion, *asked, answered), _count(db, CmQuestion, *asked)],
        "back": [_count(db, CmMember, *come, CmMember.last_seen_at >= CmMember.joined_at + span), all_in],
    }


def recheck(db: Session) -> list[str]:
    """확인한 지 오래된 공식 글(cm_recheck_days)"""
    old = today() - timedelta(days=knobs.value(db, "cm_recheck_days"))
    q = sa.select(CmNotice.id).where(
        CmNotice.place == "guide",
        CmNotice.published_at.is_not(None),
        CmNotice.withdrawn_at.is_(None),
        CmNotice.checked_date <= old,
    )
    return list(db.scalars(q))


def sheet(db: Session) -> dict:
    p = stage.pending(db)
    unseen = [CmSignal.seen_at.is_(None), CmSignal.local_date > today() - timedelta(days=7)]
    kinds = db.execute(
        sa.select(CmSignal.kind, sa.func.sum(CmSignal.hits)).where(*unseen).group_by(CmSignal.kind)
    ).all()
    live = [CmCase.status == "open"]
    return {
        "stage": {
            "now": stage.now(db),
            "notice_days": knobs.value(db, "cm_stage_notice_days"),
            "pending": None
            if p is None
            else {"to": p.to_stage, "at": rows.to_json("timestamptz", p.apply_at), "reason": p.reason},
        },
        "joined": _count(db, AccountPerson, AccountPerson.ended_at.is_(None)),
        "joined_max": knobs.value(db, "cm_all_users_max"),
        "signals": {kind: int(n) for kind, n in kinds},
        "cases": {"open": _count(db, CmCase, *live), "muted": _count(db, CmCase, *live, CmCase.muted_at.is_not(None))},
        "yesterday": yesterday(db),
        "hellos": hellos(db),
        "wants": wants(db),
        "want_max": knobs.value(db, "cm_want_open_max"),
        "names": names(db),
        "name_max": knobs.value(db, "cm_name_ask_max"),
        "week": week(db),
        "recheck": len(recheck(db)),
    }


# ── 모임 · 살펴보기 ─────────────────────────────────────────────


def groups(db: Session) -> list[dict]:
    """CMA5: 모임마다 사람 · 방 · 기다림"""
    sizes = seats.sizes(db)
    want = {w["group_id"]: w["count"] for w in wants(db)}
    q = sa.select(CmGroup).join(CmBoard, CmBoard.id == CmGroup.board_id)
    order = (sa.case((CmGroup.kind == "all", 0), else_=1), CmBoard.ord, CmGroup.name)
    out = []
    for g in db.scalars(q.order_by(*order)):
        lines = []
        for r in seats.rooms(db, g.id):
            active, total = seats.counts(db, r.id, rows.now())
            lines.append(
                {
                    "id": r.id,
                    "no": r.ord + 1,
                    "status": r.status,
                    "people": total,
                    "active": active,
                    "active_max": r.active_max,
                    "total_max": r.total_max,
                }
            )
        members, now = sizes.get(g.id, (0, 0))
        out.append(
            {
                "id": g.id,
                "board_id": g.board_id,
                "name": g.name,
                "kind": g.kind,
                "band": g.age_band,
                "status": g.status,
                "members": members,
                "now": now,
                "waiting": len(seats.waiting(db, g.id)),
                "want": want.get(g.id, 0),
                "rooms": lines,
            }
        )
    return out


def watch(db: Session) -> dict:
    """CMA2: 방마다 오늘 숫자와 살펴볼 사람. 급함 = 급한 낱말이나 멈춘 사람, 살펴보기 = 다른 신호나 열린 신고"""
    start = daily_card.day_start(today())
    said = {
        rid: n
        for rid, n in db.execute(
            sa.select(CmMessage.room_id, sa.func.count())
            .where(CmMessage.sent_at >= start, SPOKEN)
            .group_by(CmMessage.room_id)
        )
    }
    people = {
        rid: n
        for rid, n in db.execute(
            sa.select(CmMember.room_id, sa.func.count())
            .where(CmMember.status.in_(entry.MEMBER), CmMember.room_id.is_not(None))
            .group_by(CmMember.room_id)
        )
    }
    blocked: dict[str | None, int] = {}
    open_kinds: dict[str | None, set[str]] = {}
    who: dict[str, dict] = {}
    for x in db.scalars(sa.select(CmSignal).where(CmSignal.local_date > today() - timedelta(days=7))):
        if x.kind == "blocked" and x.local_date == today():
            blocked[x.room_id] = blocked.get(x.room_id, 0) + x.hits
        if x.seen_at is None:
            open_kinds.setdefault(x.room_id, set()).add(x.kind)
            if x.person_id is not None:
                one = who.setdefault(x.person_id, {"room_id": x.room_id, "kinds": {}})
                one["kinds"][x.kind] = one["kinds"].get(x.kind, 0) + x.hits
    names = room_names(db)
    reports: dict[str, int] = {}
    muted: set[str] = set()
    q = (
        sa.select(CmCase, CmMember.room_id, sa.func.count(CmReport.id))
        .join(CmMember, sa.and_(CmMember.group_id == CmCase.group_id, CmMember.person_id == CmCase.about_id))
        .outerjoin(CmReport, CmReport.case_id == CmCase.id)
        .where(CmCase.status == "open", CmMember.room_id.is_not(None))
        .group_by(CmCase.id, CmMember.room_id)
    )
    for c, rid, n in db.execute(q):
        reports[rid] = reports.get(rid, 0) + n
        if c.muted_at is not None:
            muted.add(rid)
    lines = []
    for rid, r in names.items():
        kinds = open_kinds.get(rid, set())
        state = "urgent" if "urgent" in kinds or rid in muted else "look" if kinds or reports.get(rid) else "quiet"
        lines.append(
            {
                **r,
                "people": people.get(rid, 0),
                "messages": said.get(rid, 0),
                "blocked": blocked.get(rid, 0),
                "reports": reports.get(rid, 0),
                "state": state,
            }
        )
    seen = {rid: r["group"] for rid, r in names.items()}
    return {
        "rooms": lines,
        "people": [
            {**person_line(db, pid), "group": seen.get(x["room_id"] or ""), "kinds": x["kinds"]}
            for pid, x in sorted(who.items(), key=lambda p: -sum(p[1]["kinds"].values()))[:30]
        ],
        "autocheck": bool(knobs.value(db, "cm_autocheck")),
    }


def person_line(db: Session, person_id: str) -> dict:
    """운영팀 화면의 사람: 모임 이름과 가명 가구만. 진짜 이름은 없다"""
    from .. import history

    return {"nickname": _nickname(db, person_id), "alias": history.household(db, person_id)}


def new_today(db: Session) -> dict:
    start = daily_card.day_start(today())
    return {
        "posts": _count(db, CmPost, CmPost.created_at >= start, CmPost.deleted_at.is_(None)),
        "comments": _count(db, CmComment, CmComment.created_at >= start, CmComment.deleted_at.is_(None)),
        "messages": _count(db, CmMessage, CmMessage.sent_at >= start, SPOKEN),
    }
