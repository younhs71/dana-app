"""모임에 들어가고 나가기(SRV-COM-04, FR-COM-013 · 016 · 025). 조건은 늘 서버가 판단한다.

- 가입(Google · 카카오) · 어른 · (cm_join_days를 켰으면) 가입한 지 며칠. 보호자는 환우 모임에 못 들어온다.
- 동의는 모임마다 한 줄(cm_consent, 더하기만). 판이 오르면 다음에 들어올 때 다시 받는다.
- 내보낸 사람은 돌아오는 날(return_date)부터, 다시 못 들어오게 된 사람은 못 들어온다.
"""

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import errors, knobs, rows
from ..models import CmConsent, CmGroup, CmMember
from . import profile, seats
from .people import Who, require_ready, today

# 모임 동의 문구 판(동의 문구 v4.10 'CM2'). 건강 정보 동의 dana-1.x와 따로 센다
CONSENT_VERSION = "cm-1.0"
MEMBER = ("active", "muted")


def open_group(db: Session, group_id: str, w: Who) -> CmGroup:
    """열려 있고 이 사람의 역할에 맞는 모임. 주소로 바로 불러도 여기서 막는다"""
    g = db.get(CmGroup, group_id)
    if g is None or g.status != "open" or g.age_band != "adult" or g.kind not in ("patient", "family"):
        raise errors.fail(errors.CM_CLOSED)
    if g.kind == "patient" and w.role != "patient":
        raise errors.fail(errors.CM_WRONG_ROLE)
    return g


def member_of(db: Session, group_id: str, person_id: str) -> CmMember | None:
    return db.scalar(sa.select(CmMember).where(CmMember.group_id == group_id, CmMember.person_id == person_id))


def agreed(db: Session, group_id: str, person_id: str) -> bool:
    """마지막 동의 줄이 지금 판의 '동의'인가"""
    last = db.execute(
        sa.select(CmConsent.action, CmConsent.text_version)
        .where(CmConsent.group_id == group_id, CmConsent.person_id == person_id)
        .order_by(CmConsent.at.desc())
        .limit(1)
    ).first()
    return last is not None and last.action == "agree" and last.text_version == CONSENT_VERSION


def _require_not_removed(m: CmMember | None) -> None:
    if m is None:
        return
    if m.status == "banned":
        raise errors.fail(errors.CM_REMOVED, date=None)
    if m.status == "removed" and (m.return_date is None or today() < m.return_date):
        raise errors.fail(errors.CM_REMOVED, date=m.return_date.isoformat() if m.return_date else None)


def conditions(db: Session, w: Who) -> list[dict]:
    """CM2 · CM2x · CM2b의 조건 줄. 며칠 조건은 켰을 때만 나온다"""
    out: list[dict] = [
        {"key": "account", "ok": w.joined_at is not None},
        {"key": "adult", "ok": w.adult, "need_birth_year": w.birth_year is None},
    ]
    days = knobs.value(db, "cm_join_days")
    if days:
        day = w.from_day.isoformat() if w.from_day is not None else None
        out.append({"key": "days", "ok": w.from_day is not None and not w.new, "days": days, "date": day})
    return out


def look(db: Session, group: CmGroup, w: Who) -> dict:
    """들어가기 전에(CM2). 부르는 쪽이 bypass 안에서 부른다"""
    m = member_of(db, group.id, w.person_id)
    checks = conditions(db, w)
    return {
        "group": {"id": group.id, "name": group.name, "kind": group.kind},
        "role": w.role,
        "checks": checks,
        "ready": all(c["ok"] for c in checks),
        "consent": {"version": CONSENT_VERSION, "agreed": agreed(db, group.id, w.person_id)},
        "profile": profile.complete(profile.of(db, w.person_id)),
        "status": m.status if m is not None else None,
        "return_date": m.return_date.isoformat() if m is not None and m.return_date is not None else None,
        "full": seats.is_full(db, group.id),
        "waiting": len(seats.waiting(db, group.id)),
        "wait_open_max": knobs.value(db, "cm_wait_open_max"),
    }


def _seat_view(m: CmMember) -> dict:
    return {"status": m.status, "room_id": m.room_id, "waiting": m.room_id is None and m.wait_at is not None}


def join(db: Session, group: CmGroup, w: Who, consent_version: str) -> dict:
    """이대로 들어가기(CM3p): 조건을 다시 확인하고 자리를 준다. 두 번 눌러도 같은 결과"""
    require_ready(w)
    seats.lock(db, group.id)  # 같은 사람이 두 번 눌러도 회원 줄은 하나
    m = member_of(db, group.id, w.person_id)
    _require_not_removed(m)
    if consent_version != CONSENT_VERSION:
        raise errors.fail(errors.CM_CONSENT_NEEDED, version=CONSENT_VERSION)
    if not profile.complete(profile.of(db, w.person_id)):
        raise errors.fail(errors.INVALID_REQUEST, need="profile")
    now = rows.now()
    if not agreed(db, group.id, w.person_id):
        db.add(
            CmConsent(person_id=w.person_id, group_id=group.id, text_version=consent_version, action="agree", at=now)
        )
    if m is not None and m.status in MEMBER:
        m.last_seen_at = now
        if m.room_id is None and m.wait_at is None:  # 오래 안 와서 자리만 비운 회원
            seats.take(db, m)
        elif m.room_id is None:  # 기다리는 사이 자리가 났으면 줄 순서대로
            seats.fill(db, group.id)
        db.flush()
        return _seat_view(m)
    if m is None:
        m = CmMember(group_id=group.id, person_id=w.person_id)
        db.add(m)
    m.role, m.status, m.joined_at, m.last_seen_at, m.return_date = w.role, "active", now, now, None
    db.flush()
    seats.take(db, m)
    return _seat_view(m)


def leave(db: Session, group_id: str, person_id: str) -> None:
    """나가기(CM4o): 자리를 비우고 동의를 거둔 줄을 남긴다. 소개는 다른 모임에서도 쓰므로 그대로"""
    seats.lock(db, group_id)
    m = member_of(db, group_id, person_id)
    if m is None or m.status not in MEMBER:
        raise errors.fail(errors.CM_NOT_MEMBER)
    if m.status == "muted":  # 멈춘 채 나갔다 다시 들어와 멈춤을 푸는 길을 막는다
        raise errors.fail(errors.CM_MUTED)
    m.status, m.room_id, m.wait_at = "left", None, None
    db.add(
        CmConsent(
            person_id=person_id, group_id=group_id, text_version=CONSENT_VERSION, action="withdraw", at=rows.now()
        )
    )
    db.flush()
    seats.fill(db, group_id)
