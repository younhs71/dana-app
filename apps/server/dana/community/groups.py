"""모임 찾기와 요청(SRV-COM-03, FR-COM-012).

- 목록은 열린 모임 전체를 준다. 내 병과 견주는 일은 폰에서 한다 — 누가 어떤 병을 보는지 서버에 남지 않는다.
- 요청에 적은 병 이름만은 사용자가 스스로 보낸 것이라 저장한다(직접 적은 이름은 그 사람 열쇠로 암호화).
"""

import uuid

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import crypto, errors, knobs, rows
from ..models import CmBoardCondition, CmCondition, CmGroup, CmMember, CmRequest
from . import entry, filter, profile, seats
from .people import Who


def listing(db: Session, w: Who) -> dict:
    """C7c · CM1. 부르는 쪽이 bypass 안에서 부른다"""
    out: dict = {
        "role": w.role,
        "profile": profile.complete(profile.of(db, w.person_id)),
        "wait_open_max": knobs.value(db, "cm_wait_open_max"),
        "groups": [],
    }
    if w.too_young:  # 어른이 아니면 모임이 있다는 것도 보이지 않는다
        return out
    kinds = ("patient", "family") if w.role == "patient" else ("family",)
    groups = list(
        db.scalars(
            sa.select(CmGroup)
            .where(CmGroup.status == "open", CmGroup.age_band == "adult", CmGroup.kind.in_(kinds))
            .order_by(CmGroup.name)
        )
    )
    scope: dict[str, list[dict]] = {}
    for b in db.scalars(sa.select(CmBoardCondition)):
        scope.setdefault(b.board_id, []).append({"condition_id": b.condition_id, "care": b.care})
    sizes = dict(
        db.execute(
            sa.select(CmMember.group_id, sa.func.count())
            .where(CmMember.status.in_(entry.MEMBER))
            .group_by(CmMember.group_id)
        )
        .tuples()
        .all()
    )
    mine = {m.group_id: m for m in db.scalars(sa.select(CmMember).where(CmMember.person_id == w.person_id))}
    for g in groups:
        m = mine.get(g.id)
        out["groups"].append(
            {
                "id": g.id,
                "board_id": g.board_id,
                "kind": g.kind,
                "name": g.name,
                "conditions": scope.get(g.board_id, []),
                "members": sizes.get(g.id, 0),
                "full": seats.is_full(db, g.id),
                "waiting": len(seats.waiting(db, g.id)),
                "mine": None
                if m is None or m.status == "left"
                else {
                    "status": m.status,
                    "seated": m.room_id is not None,
                    "return_date": m.return_date.isoformat() if m.return_date is not None else None,
                },
            }
        )
    return out


def _typed(db: Session, r: CmRequest) -> str:
    if r.typed_name is None:
        return ""
    return crypto.decrypt(
        crypto.keys_for(db, r.person_id, create=False), "cm_request", "typed_name", r.id, r.typed_name
    )


def _mine(db: Session, person_id: str) -> list[CmRequest]:
    q = sa.select(CmRequest).where(CmRequest.person_id == person_id, CmRequest.status != "withdrawn")
    return list(db.scalars(q.order_by(CmRequest.created_at)))


def requests(db: Session, person_id: str) -> list[dict]:
    """내 요청과 기다리는 사람 수. 목록의 병이면 같은 병을 요청한 사람 수, 직접 적은 이름은 나 하나로 센다"""
    out = []
    for r in _mine(db, person_id):
        n = 1
        if r.condition_id is not None:
            n = (
                db.scalar(
                    sa.select(sa.func.count(sa.distinct(CmRequest.person_id))).where(
                        CmRequest.condition_id == r.condition_id, CmRequest.status == "waiting"
                    )
                )
                or 0
            )
        out.append(
            {
                "id": r.id,
                "condition_id": r.condition_id,
                "typed_name": _typed(db, r),
                "status": r.status,
                "waiting": n,
                "asked_at": rows.to_json("timestamptz", r.created_at),
            }
        )
    return out


def ask(db: Session, w: Who, *, condition_id: str | None, typed_name: str, nickname: str | None) -> None:
    """모임 요청하기(CM1r). 같은 병은 한 번만"""
    if w.joined_at is None:
        raise errors.fail(errors.CM_NOT_JOINED)
    if not w.adult:
        raise errors.fail(errors.CM_NOT_ADULT)
    typed_name = profile.clean(typed_name)
    if condition_id is not None:
        c = db.get(CmCondition, condition_id)
        while c is not None and c.merged_into is not None:
            c = db.get(CmCondition, c.merged_into)
        if c is None:
            raise errors.fail(errors.INVALID_REQUEST)
        condition_id, typed_name = c.id, ""
    elif len(filter.key(typed_name)) < 2:
        raise errors.fail(errors.INVALID_REQUEST)
    else:
        profile.require_clean(db, typed_name)
    if profile.of(db, w.person_id) is None:
        if not nickname:
            raise errors.fail(errors.INVALID_REQUEST, need="nickname")
        profile.set_name(db, w.person_id, nickname)
    for r in _mine(db, w.person_id):
        if r.status != "waiting":
            continue
        same = r.condition_id == condition_id if condition_id else filter.key(_typed(db, r)) == filter.key(typed_name)
        if same:
            raise errors.fail(errors.CM_REQUEST_ALREADY)
    rid = str(uuid.uuid4())
    blob = None
    if typed_name:
        blob = crypto.encrypt(crypto.keys_for(db, w.person_id), "cm_request", "typed_name", rid, typed_name)
    db.add(CmRequest(id=rid, person_id=w.person_id, condition_id=condition_id, typed_name=blob, role=w.role))
    db.flush()


def withdraw(db: Session, person_id: str, request_id: str) -> None:
    r = db.get(CmRequest, request_id)
    if r is None or r.person_id != person_id:
        raise errors.fail(errors.CM_GONE)
    r.status = "withdrawn"
    db.flush()
