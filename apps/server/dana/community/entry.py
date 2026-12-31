"""모임에 들어가고 나가기(SRV-COM-04, FR-COM-013 · 016 · 025). 조건은 늘 서버가 판단한다.

- 가입(Google · 카카오) · 어른 · (cm_join_days를 켰으면) 가입한 지 며칠. 보호자는 환우 모임에 못 들어온다.
- 모두의 방(kind all)은 병과 역할을 안 가린다. 또래(age_band teen)는 14살부터 어른 전까지의 환자만이고,
  어른과 또래는 서로의 모임이 보이지도 않고 주소로 불러도 닫힌 것과 같다.
- 동의는 모임마다 한 줄(cm_consent, 더하기만). 판이 오르면 다음에 들어올 때 다시 받는다.
- 내보낸 사람은 돌아오는 날(return_date)부터, 다시 못 들어오게 된 사람은 못 들어온다.
"""

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import errors, knobs, rows
from ..models import CmConsent, CmGroup, CmMember
from . import notify, profile, seats, stage
from .people import ADULT, TEEN, Who, require_ready, today

# 모임 동의 문구 판(동의 문구 v4.13 'CM2'). 건강 정보 동의 dana-1.x와 따로 센다.
# cm-1.1: '탈퇴해도 쓴 말과 글은 모임 이름과 함께 남아요'(keeping.KEEP_VERSIONS)
CONSENT_VERSION = "cm-1.1"
# 옛 화면은 받은 판을 그대로 돌려보낸다. 새 문구를 못 본 채 동의한 것이 되지 않게 옛 판을 준다(join이 거절)
OLD_VERSION = "cm-1.0"
MEMBER = ("active", "muted")


def kinds(db: Session, w: Who) -> tuple[str, ...]:
    """이 사람 나이대에서 열어 둔 모임 종류. 모두의 방과 또래 모임은 스위치가 따로 있다"""
    out: list[str] = []
    if w.sees == ADULT:
        out = ["patient", "family"]
    elif w.sees == TEEN and (w.test or knobs.value(db, "cm_peer")):
        out = ["peer"]
    if out and (w.test or knobs.value(db, "cm_all_open")):
        out.append("all")
    return tuple(out)


def visible(db: Session, group_id: str, w: Who) -> CmGroup:
    """이 사람에게 보이는 모임(아직 안 연 것도)"""
    g = db.get(CmGroup, group_id)
    if g is None or g.status == "closed" or g.age_band != w.sees or g.kind not in kinds(db, w):
        raise errors.fail(errors.CM_CLOSED)
    return g


def open_group(db: Session, group_id: str, w: Who) -> CmGroup:
    """열려 있고 이 사람의 역할에 맞는 모임. 주소로 바로 불러도 여기서 막는다"""
    g = visible(db, group_id, w)
    if g.status != "open":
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


def require_not_removed(m: CmMember | None) -> None:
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
        {"key": "teen" if w.sees == TEEN else ADULT, "ok": w.band is not None, "need_birth_year": w.birth_year is None},
    ]
    if w.linked is not None:
        out.append({"key": "linked", "ok": w.linked})
    days = stage.value(db, "cm_join_days")
    if days:
        day = w.from_day.isoformat() if w.from_day is not None else None
        out.append({"key": "days", "ok": w.from_day is not None and not w.new, "days": days, "date": day})
    return out


def look(db: Session, group: CmGroup, w: Who) -> dict:
    """들어가기 전에(CM2). 부르는 쪽이 bypass 안에서 부른다"""
    from . import guard

    m = member_of(db, group.id, w.person_id)
    checks = conditions(db, w)
    members, now = seats.sizes(db).get(group.id, (0, 0))
    return {
        "group": {"id": group.id, "name": group.name, "kind": group.kind, "band": group.age_band},
        "role": w.role,
        "checks": checks,
        "ready": all(c["ok"] for c in checks),
        "consent": {"version": OLD_VERSION, "text": CONSENT_VERSION, "agreed": agreed(db, group.id, w.person_id)},
        "profile": profile.complete(profile.of(db, w.person_id)),
        "status": "banned" if guard.banned(db, w.person_id) else m.status if m is not None else None,
        "return_date": m.return_date.isoformat() if m is not None and m.return_date is not None else None,
        "members": members,
        "now": now,
        "full": seats.is_full(db, group.id),
        "waiting": len(seats.waiting(db, group.id)),
        "wait_open_max": knobs.value(db, "cm_wait_open_max"),
        # 문구에 채우는 숫자(설정값과 글이 어긋나지 않게)
        "keep_days": knobs.value(db, "cm_keep_days"),
        "kick_votes": knobs.value(db, "cm_kick_votes_max"),
    }


def _seat_view(m: CmMember) -> dict:
    return {"status": m.status, "room_id": m.room_id, "waiting": m.room_id is None and m.wait_at is not None}


def join(db: Session, group: CmGroup, w: Who, consent_version: str) -> dict:
    """이대로 들어가기(CM3p): 조건을 다시 확인하고 자리를 준다. 두 번 눌러도 같은 결과"""
    from . import guard

    seats.lock(db, group.id)  # 같은 사람이 두 번 눌러도 회원 줄은 하나
    m = member_of(db, group.id, w.person_id)
    if m is None or m.status not in MEMBER:  # 단계가 올라 조건이 늘어도 이미 들어온 사람은 막지 않는다
        require_ready(w)
    require_not_removed(m)
    if guard.banned(db, w.person_id):
        raise errors.fail(errors.CM_REMOVED, date=None)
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
    m.role, m.joined_at, m.last_seen_at, m.return_date = w.role, now, now, None
    # 멈춘 채 나갔다 온 사람은 검토가 끝날 때까지 그대로 멈춰 있다
    m.status = "muted" if guard.held(db, group.id, w.person_id) else "active"
    db.flush()
    seats.take(db, m)
    notify.peer_joined(db, group, w.person_id)
    return _seat_view(m)


def leave(db: Session, group_id: str, person_id: str, *, posts_too: bool = False, words_too: bool = False) -> None:
    """나가기(CM4o): 자리를 비우고 동의를 거둔 줄을 남긴다. 소개는 다른 모임에서도 쓰므로 그대로.
    멈춘 사람이 나가도 검토는 이어진다(join이 다시 멈춘 채로 받는다)"""
    seats.lock(db, group_id)
    m = member_of(db, group_id, person_id)
    if m is None or m.status not in MEMBER:
        raise errors.fail(errors.CM_NOT_MEMBER)
    m.status, m.room_id, m.wait_at = "left", None, None
    if posts_too:
        from . import posts

        posts.remove_mine(db, group_id, person_id)
    if words_too:
        from . import talk

        talk.remove_mine(db, group_id, person_id)
    db.add(
        CmConsent(
            person_id=person_id, group_id=group_id, text_version=CONSENT_VERSION, action="withdraw", at=rows.now()
        )
    )
    db.flush()
    seats.fill(db, group_id)
