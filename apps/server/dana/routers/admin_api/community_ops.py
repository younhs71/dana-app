"""관리자 웹 '모임' 운영(SRV-COM-16 · 26): 운영 한 장(CMAH) · 모임과 열기 요청(CMA5) · 살펴보기(CMA2) · 검토(CMA1).

- 대화 · 검토 건 · 글을 열면 누가 언제 무엇을 열었는지 접속 기록에 남는다. 본문은 기록에 넣지 않는다.
- 처분은 까닭을 적어야 하고 감사 기록에 남는다. 본인에게 보이는 까닭은 정해 둔 여덟 가지에서 고른다.
- 사람은 모임 이름과 가명 가구로만 보인다.
"""

from datetime import timedelta
from typing import Literal

import sqlalchemy as sa
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import errors, history, knobs, rows
from ...access import bypass
from ...community import board, check, filter, guard, notify, seats, stage, talk
from ...db import get_db
from ...models import (
    AdminAccessLog,
    CmBoard,
    CmBoardCondition,
    CmCase,
    CmCheck,
    CmCondition,
    CmGroup,
    CmMember,
    CmMessage,
    CmReport,
    CmRequest,
    CmRoom,
    CmSignal,
    CmVote,
)
from .auth import Admin, current_admin, record
from .community import _get, change_stage, open_kinds

router = APIRouter(prefix="/community", include_in_schema=False)
SHOWN = Literal["sell", "stop_med", "force_cure", "privacy", "money", "abuse", "flood", "etc"]


class ReasonIn(BaseModel):
    reason: str = Field(max_length=500)


def seen(db: Session, admin: Admin, action: str, target: str) -> None:
    db.add(AdminAccessLog(action=action, target=f"{target[:28]} {admin.alias}"[:40], ip_hash=None))


# ── CMAH 운영 한 장 ──────────────────────────────────────────────


@router.get("/today")
def today(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    with bypass(db):
        return board.sheet(db)


class StageIn(ReasonIn):
    to: int = Field(ge=1, le=3)
    legal: bool = False


@router.post("/stage")
def set_stage(body: StageIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """올리기는 며칠 뒤로 예약, 내리기는 바로. 누구나 들어오는 단계로 올리려면 법률 검토 확인이 있어야 한다"""
    if body.to > stage.now(db) and not body.legal:
        raise errors.fail(errors.ADMIN_CM_LEGAL)
    change_stage(db, admin, body.to, body.reason)
    with bypass(db):
        out = board.sheet(db)
    db.commit()
    return out


@router.post("/stage/cancel")
def cancel_stage(body: ReasonIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    c = stage.cancel(db)
    record(db, admin, action="cm_stage_cancel", target=f"{c.to_stage}단계", reason=body.reason, ok=True)
    with bypass(db):
        out = board.sheet(db)
    db.commit()
    return out


# ── CMA5 모임 · 열기 요청 ────────────────────────────────────────


def _groups(db: Session) -> dict:
    n = sa.func.count(sa.distinct(CmRequest.person_id))
    asked = (
        sa.select(
            CmCondition.id,
            CmCondition.name,
            n.filter(CmRequest.role == "patient"),
            n.filter(CmRequest.role != "patient"),
            sa.func.min(CmRequest.created_at),
        )
        .join(CmRequest, CmRequest.condition_id == CmCondition.id)
        .where(CmRequest.status == "waiting", CmRequest.group_id.is_(None))
        .group_by(CmCondition.id, CmCondition.name)
        .order_by(sa.func.min(CmRequest.created_at))
    )
    with bypass(db):
        return {
            "groups": board.groups(db),
            "requests": [
                {
                    "condition_id": cid,
                    "name": name,
                    "patients": patients,
                    "families": families,
                    "first": rows.to_json("timestamptz", first),
                }
                for cid, name, patients, families, first in db.execute(asked)
            ],
        }


@router.get("/groups")
def groups(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    return _groups(db)


class GroupIn(ReasonIn):
    open: bool


@router.put("/groups/{gid}")
def set_group(gid: str, body: GroupIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """열기 · 닫기. 닫으면 새로 못 들어오고, 들어와 있던 사람은 읽기만 한다"""
    g = _get(db, CmGroup, gid)
    if body.open:
        b = _get(db, CmBoard, g.board_id)
        open_kinds(db, b, [g.kind])
    elif g.status == "open":
        g.status = "closed"
    said = f"{g.name} {'엶' if body.open else '닫음'}"
    record(db, admin, action="cm_group_set", target=said, reason=body.reason, ok=True)
    out = _groups(db)
    db.commit()
    return out


@router.post("/groups/{gid}/rooms")
def add_room(gid: str, body: ReasonIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """대화방 하나 더. 기다리던 사람이 있으면 차례대로 앉는다"""
    g = _get(db, CmGroup, gid)
    if g.status != "open":
        raise errors.fail(errors.ADMIN_CM_BAD)
    record(db, admin, action="cm_room_set", target=f"{g.name} 방 더함", reason=body.reason, ok=True)
    with bypass(db):
        seats.lock(db, g.id)
        last = seats.rooms(db, g.id)
        db.add(CmRoom(group_id=g.id, ord=last[-1].ord + 1 if last else 0))
        db.flush()
        seats.fill(db, g.id)
    out = _groups(db)
    db.commit()
    return out


class RoomIn(ReasonIn):
    # 비우면 단계가 정한 한도, 0은 제한 없음
    active_max: int | None = Field(default=None, ge=0, le=300)
    total_max: int | None = Field(default=None, ge=0, le=1000)


@router.put("/rooms/{rid}")
def set_room(rid: str, body: RoomIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    r = _get(db, CmRoom, rid)
    r.active_max, r.total_max = body.active_max, body.total_max
    record(db, admin, action="cm_room_set", target="대화방 한도", reason=body.reason, ok=True)
    with bypass(db):
        seats.fill(db, r.group_id)
    out = _groups(db)
    db.commit()
    return out


@router.post("/requests/{cid}/open")
def open_request(
    cid: str, body: ReasonIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    """요청받은 병 하나만의 모임을 연다: 환우 · 환우 가족 둘과 꼬리표 하나. 큰 묶음 모임과 그 글은 그대로"""
    c = _get(db, CmCondition, cid)
    if db.scalar(sa.select(CmBoard.id).where(CmBoard.name == c.name)) is not None:
        raise errors.fail(errors.ADMIN_CM_EXISTS)
    last = db.scalar(sa.select(sa.func.max(CmBoard.ord))) or 0
    b = CmBoard(name=c.name, ord=last + 1)
    db.add(b)
    db.flush()
    db.add(CmBoardCondition(board_id=b.id, condition_id=c.id))
    made = open_kinds(db, b, ["patient", "family"])
    with bypass(db):
        kind_of = {g.kind: g.id for g in db.scalars(sa.select(CmGroup).where(CmGroup.id.in_(made)))}
        asked = sa.select(CmRequest.role, CmRequest.person_id).where(
            CmRequest.condition_id == c.id, CmRequest.group_id.is_(None), CmRequest.status == "waiting"
        )
        for role, pid in list(db.execute(asked)):
            notify.opened(db, kind_of[role], [pid])
        db.execute(
            sa.update(CmRequest)
            .where(CmRequest.condition_id == c.id, CmRequest.group_id.is_(None), CmRequest.status == "waiting")
            .values(status="opened", answered_at=history.now())
        )
    record(db, admin, action="cm_group_open", target=b.name, reason=body.reason, ok=True)
    out = _groups(db)
    db.commit()
    return out


# ── CMA2 살펴보기 ────────────────────────────────────────────────


def _board(db: Session) -> dict:
    return board.watch(db) | {"checks": check.latest(db)}


@router.get("/watch")
def watch(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    with bypass(db):
        out = _board(db)
    db.commit()  # 처음 보는 가명 가구 번호
    return out


@router.post("/checks/{cid}/seen")
def check_seen(cid: str, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """자동 점검 보고를 봤음"""
    c = _get(db, CmCheck, cid)
    c.handled_at = history.now()
    seen(db, admin, "cm_check_seen", cid)
    with bypass(db):
        out = _board(db)
    db.commit()
    return out


def _room_words(db: Session, r: CmRoom, before: int | None) -> dict:
    q = sa.select(CmMessage).where(CmMessage.room_id == r.id)
    if before is not None:
        q = q.where(CmMessage.seq < before)
    lines = list(db.scalars(q.order_by(CmMessage.seq.desc()).limit(talk.PAGE + 1)))
    g = _get(db, CmGroup, r.group_id)
    names = {pid: board.person_line(db, pid)["nickname"] for pid in {m.person_id for m in lines if m.person_id}}
    return {
        "room": {"id": r.id, "group": g.name, "no": r.ord + 1, "status": r.status},
        "more": len(lines) > talk.PAGE,
        "messages": [
            {
                "id": m.id,
                "seq": m.seq,
                "nickname": names.get(m.person_id or "", ""),
                "kind": m.kind,
                "text": "" if m.deleted_at is not None else talk.text_of(db, m),
                "at": rows.to_json("timestamptz", m.sent_at),
                "gone": m.deleted_at is not None,
                "folded": m.folded_at is not None,
                "notice": m.notice_code,
            }
            for m in reversed(lines[: talk.PAGE])
        ],
    }


@router.get("/rooms/{rid}/messages")
def read_room(
    rid: str,
    before: int | None = Query(default=None, ge=1),
    admin: Admin = Depends(current_admin),
    db: Session = Depends(get_db),
) -> dict:
    """대화 보기: 한 번에 100개. 연 것은 접속 기록에 남는다"""
    r = _get(db, CmRoom, rid)
    seen(db, admin, "cm_room_read", rid)
    with bypass(db):
        out = _room_words(db, r, before)
    db.commit()
    return out


class SayIn(BaseModel):
    text: str = Field(min_length=1, max_length=talk.TEXT_MAX)


@router.post("/rooms/{rid}/say")
def say(rid: str, body: SayIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """'다나 운영팀' 이름으로 한마디"""
    r = _get(db, CmRoom, rid)
    text = body.text.strip()
    if not text or any(h.kind == filter.BLOCK and h.by == "word" for h in filter.check(db, text)):
        raise errors.fail(errors.ADMIN_CM_BAD)
    record(db, admin, action="cm_room_say", target=rid, reason=text, ok=True)
    with bypass(db):
        talk.add(db, r, person_id=None, kind="operator", open_text=text)
        out = _room_words(db, r, None)
    db.commit()
    return out


class PauseIn(ReasonIn):
    on: bool


@router.post("/rooms/{rid}/pause")
def pause(rid: str, body: PauseIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """대화방 잠깐 멈춤: 모두 읽기만"""
    r = _get(db, CmRoom, rid)
    r.status = "paused" if body.on else "open"
    said = "대화방 잠깐 멈춤" if body.on else "대화방 다시 엶"
    record(db, admin, action="cm_room_set", target=said, reason=body.reason, ok=True)
    with bypass(db):
        out = _board(db)
    db.commit()
    return out


@router.post("/rooms/{rid}/ok")
def nothing_wrong(rid: str, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """문제 없음: 이 방의 신호를 본 것으로. 새 신호가 오면 다시 뜬다"""
    _get(db, CmRoom, rid)
    record(db, admin, action="cm_room_ok", target=rid, reason="문제 없음", ok=True)
    with bypass(db):
        db.execute(
            sa.update(CmSignal).where(CmSignal.room_id == rid, CmSignal.seen_at.is_(None)).values(seen_at=rows.now())
        )
        out = _board(db)
    db.commit()
    return out


class PassIn(ReasonIn):
    message_id: str


@router.post("/rooms/{rid}/case")
def pass_on(rid: str, body: PassIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """검토로 넘기기: 이 말을 쓴 사람의 검토 건에 말의 사본을 담는다"""
    r = _get(db, CmRoom, rid)
    with bypass(db):
        m = db.get(CmMessage, body.message_id)
        if m is None or m.room_id != r.id or m.person_id is None or m.deleted_at is not None:
            raise errors.fail(errors.NOT_FOUND)
        c = guard.case_for(db, r.group_id, m.person_id)
        guard.add_said(db, c, m)
        case_id = c.id
    record(db, admin, action="cm_case_open", target=case_id, reason=body.reason, ok=True)
    db.commit()
    return {"case_id": case_id}


# ── CMA1 신고 · 추천 검토 ────────────────────────────────────────


def _counts(db: Session, model: type[CmReport] | type[CmVote], ids: list[str]) -> dict[str, int]:
    q = sa.select(model.case_id, sa.func.count()).where(model.case_id.in_(ids)).group_by(model.case_id)
    return {cid: n for cid, n in db.execute(q) if cid is not None}


def _state(c: CmCase) -> str:
    return c.result or "done" if c.status == "closed" else "muted" if c.muted_at is not None else "waiting"


def _cases(db: Session) -> dict:
    with bypass(db):
        order = (sa.case((CmCase.status == "open", 0), else_=1), sa.case((CmCase.muted_at.is_not(None), 0), else_=1))
        lines = list(db.scalars(sa.select(CmCase).order_by(*order, CmCase.created_at.desc()).limit(200)))
        ids = [c.id for c in lines]
        reports, votes = _counts(db, CmReport, ids), _counts(db, CmVote, ids)
        names = dict(db.execute(sa.select(CmGroup.id, CmGroup.name)).tuples().all())
        return {
            "items": [
                {
                    "id": c.id,
                    "at": rows.to_json("timestamptz", c.muted_at or c.created_at),
                    "group": names.get(c.group_id, ""),
                    **(
                        board.person_line(db, c.about_id)
                        if c.about_id is not None
                        else {"nickname": "모임 전체", "alias": None}
                    ),
                    "reason": guard.top_reason(db, c),
                    "reports": reports.get(c.id, 0),
                    "votes": votes.get(c.id, 0),
                    "state": _state(c),
                }
                for c in lines
            ],
            "votes_max": knobs.value(db, "cm_kick_votes_max"),
            "opened": sum(g["status"] == "open" for g in board.groups(db)),
            "asked": len(_groups(db)["requests"]),
            "new": board.new_today(db),
        }


@router.get("/cases")
def cases(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    out = _cases(db)
    db.commit()
    return out


def _case_view(db: Session, c: CmCase) -> dict:
    now = rows.now()
    m = None
    if c.about_id is not None:
        m = db.scalar(sa.select(CmMember).where(CmMember.group_id == c.group_id, CmMember.person_id == c.about_id))
    said = db.execute(
        sa.select(CmReport.target_kind, CmReport.reason, sa.func.count())
        .where(CmReport.case_id == c.id)
        .group_by(CmReport.target_kind, CmReport.reason)
        .order_by(sa.func.count().desc())
    ).all()
    voters = db.scalars(
        sa.select(CmMember.joined_at)
        .join(CmVote, sa.and_(CmVote.voter_id == CmMember.person_id, CmVote.group_id == CmMember.group_id))
        .where(CmVote.case_id == c.id)
    ).all()
    past = []
    if c.about_id is not None:
        q = sa.select(CmCase).where(CmCase.about_id == c.about_id, CmCase.status == "closed", CmCase.id != c.id)
        past = [
            {"result": x.result, "reason": x.result_reason, "at": rows.to_json("timestamptz", x.decided_at)}
            for x in db.scalars(q.order_by(CmCase.decided_at.desc()).limit(10))
        ]
    g = db.get(CmGroup, c.group_id)
    who = board.person_line(db, c.about_id) if c.about_id is not None else {"nickname": "모임 전체", "alias": None}
    return {
        "id": c.id,
        **who,
        "group": g.name if g is not None else "",
        "state": _state(c),
        "result_reason": c.result_reason,
        "days": (now - rows._aware(m.joined_at)).days if m is not None else None,
        "past": past,
        "said": guard.snaps(db, c),
        "reports": [{"kind": kind, "reason": reason, "count": n} for kind, reason, n in said],
        "reason": guard.top_reason(db, c),
        "voters": {
            "count": len(voters),
            "week": sum(rows._aware(at) <= now - timedelta(days=7) for at in voters),
            "together": guard.together(db, c),
        },
        "votes_max": knobs.value(db, "cm_kick_votes_max"),
        "return_days": knobs.value(db, "cm_return_days"),
        "story": guard.story(db, c),
    }


@router.get("/cases/{cid}")
def read_case(cid: str, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    with bypass(db):
        c = _get(db, CmCase, cid)
        seen(db, admin, "cm_case_read", cid)
        out = _case_view(db, c)
    db.commit()
    return out


class DecideIn(ReasonIn):
    result: Literal["none", "hide", "remove", "ban"]
    # 본인에게 보이는 까닭
    shown: SHOWN | None = None
    ban: Literal["sell", "fraud", "drug", "child"] | None = None


@router.post("/cases/{cid}/decide")
def decide(cid: str, body: DecideIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    word = {"none": "잘못 없음", "hide": "글만 가리기", "remove": "내보내기", "ban": "다시 못 들어오게"}[body.result]
    with bypass(db):
        c = _get(db, CmCase, cid)
        record(db, admin, action="cm_case_decide", target=f"{word} {cid}", reason=body.reason, ok=True)
        guard.decide(db, c, result=body.result, shown=body.shown, ban_reason=body.ban, admin_id=admin.id)
    out = _cases(db)
    db.commit()
    return out
