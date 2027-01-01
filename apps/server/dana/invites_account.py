"""가족 초대: 수락 → 보낸 쪽 마지막 확인 → 연결. Google 주소 초대(IDN-4, 설계 v4.1 4.4)와
카카오톡 등으로 보낸 링크 · QR · 코드 초대(명세 v4.54)가 수락부터 같은 길을 쓴다.

보낸 쪽이 상대의 Google 주소를 넣음(F2 · OP11 · OF1) → 상대가 다나에서 그 계정을 확인하고 수락(OGA)
→ 보낸 쪽이 마지막으로 확인(ACK) → 그때 처음으로 사람 · 회원 · 관계 줄이 생기고 이어진다.
링크 초대는 링크가 열쇠다: 받은 사람이 이름을 적고 수락(OGL)하면 그 이름을 보낸 쪽이 보고 확인한다.

- 보낸 쪽에는 상대의 가입 여부 · 이름을 알려 주지 않는다(있는 주소든 없는 주소든 같은 답).
- 주소 원문은 DB · 로그에 두지 않는다: 맞춤 값(HMAC)과 가린 주소(암호문)만.
- 마지막 확인 전에는 수락한 폰에 아무 권한도 없다. 수락은 초대 줄에만 적으므로 취소 · 만료되면 남는 것이 없다.
- 초대는 7일(invite_link_days) · 한 번. 마지막 확인도 그 안에 해야 한다.
- 양쪽에 같은 환자의 기록이 따로 있으면(XM) 수락하는 사람이 하나를 고르고 보낸 쪽이 확인한다(XMC).
  갈리면 환자가 고른 쪽. 합치지 않고, 고르지 않은 기록은 지우지 않는다(연결 · 알림만 거둬 보관).
"""

import re
import secrets
from datetime import UTC, datetime, time, timedelta
from typing import Any, NamedTuple, NoReturn

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import alerts, crypto, errors, history, identity, knobs, people, rows
from .access import Actor, bypass, set_session
from .models import AccountPerson, Device
from .schema import TABLES

_EMAIL = re.compile(r"[^@\s]+@[^@\s.]+(\.[^@\s.]+)+")
VIAS = ("account", "link")
SYSTEM_NAME = "보호자"  # 보호자가 이름을 적기 전(OGM 앞)에 서버가 쓰는 이름


def _inv() -> sa.Table:
    return TABLES["invite"]


def _iso(v: datetime) -> str:
    return str(rows.to_json("timestamptz", v))


def _call(relation: str | None, name: str) -> str:
    """'엄마(서연)'. 이름을 아직 안 적었거나 관계와 같으면 관계만"""
    if relation and name and name not in (relation, SYSTEM_NAME):
        return f"{relation}({name})"
    return relation or name


def _live(row: Any, now: datetime) -> bool:
    return row.status in ("open", "accepted") and row.deleted_at is None and rows._aware(row.link_expires_at) > now


def _row(db: Session, invite_id: str) -> Any:
    inv = _inv()
    with bypass(db):
        row = db.execute(sa.select(inv).where(inv.c.id == invite_id, inv.c.via.in_(VIAS))).first()
    if row is None:
        raise errors.fail(errors.INVITE_NOT_FOUND)
    return row


def _set(db: Session, row: Any, actor: Actor, **changes: Any) -> None:
    with bypass(db):
        n = rows.update(
            db,
            "invite",
            str(row.id),
            changes,
            version=row.version,
            actor_person=actor.person_id or row.updated_by,
            actor_device=actor.device_id,
            person_id=str(row.person_id),
        )
    if n == 0:  # 두 폰이 같은 때 눌렀다(취소와 수락 등): 먼저 닿은 쪽이 이긴다
        raise errors.fail(errors.INVITE_NOT_FOUND)


# ── 보내기 (F2 · OP11 · OF1) ─────────────────────────────────────────────────


def create(
    db: Session,
    actor: Actor,
    person_id: str,
    role: str,
    email: str,
    relation: str | None = None,
    alert_mode: str | None = None,
) -> dict:
    """답은 주소가 다나에 있든 없든 똑같다(가입 여부 · 이름 조회 금지)"""
    if not actor.can_write(person_id, "invite"):
        raise errors.fail(errors.FORBIDDEN)
    if not _EMAIL.fullmatch(email.strip()):
        raise errors.fail(errors.INVITE_ADDRESS)
    now = rows.now()
    if role == "guardian_phone":
        people.need_patient_inviter(db, actor, person_id)
        people.need_account(db, actor)
        people.need_share(db, person_id, now)
    target = identity.email_hash(email)
    if target == _my_hash(db, actor):
        raise errors.fail(errors.INVITE_SELF)
    inv = _inv()
    zone = alerts._zone(db, str(actor.person_id))
    day = datetime.combine(now.astimezone(zone).date(), time(), zone).astimezone(UTC)
    with bypass(db):
        sent = db.execute(
            sa.select(sa.func.count()).where(
                inv.c.via == "account", inv.c.created_by == actor.person_id, inv.c.created_at >= day
            )
        ).scalar()
    limit = knobs.value(db, "account_invite_daily")
    if int(sent or 0) >= limit:
        raise errors.fail(errors.INVITE_DAILY, limit=limit)
    # 같은 사람에게 다시 보내면 앞의 열린 초대는 닫는다(상대 폰에 같은 초대가 둘 뜨지 않게)
    for old in db.execute(
        sa.select(inv).where(
            inv.c.person_id == person_id, inv.c.role == role, inv.c.target_hash == target, inv.c.status == "open"
        )
    ).all():
        _set(db, old, actor, status="cancelled")
    iid = people._new_id()
    until = now + timedelta(days=people.link_days(db))
    values = {
        "id": iid,
        "person_id": person_id,
        "role": role,
        "permission": "manage" if role == "guardian_phone" else None,
        # 링크로는 열 수 없는 초대. 칸이 비면 안 되어 아무에게도 주지 않는 난수를 둔다
        "link_hash": people._h(secrets.token_urlsafe(32)),
        "link_expires_at": until,
        "status": "open",
        "guardian_name": ((relation or "").strip()[:20] or None) if role == "guardian_phone" else None,
        "kind": "family",
        "via": "account",
        "target_hash": target,
        "target_hint": identity.mask_email(email),
        "alert_mode": (alert_mode or "missed") if role == "guardian_phone" else None,
    }
    rows.check_enums("invite", values)
    rows.insert(db, "invite", values, actor_person=actor.person_id, actor_device=actor.device_id)
    _tell_receiver(db, actor, person_id, iid, target)
    return {"invite_id": iid, "expires_at": _iso(until)}


def _my_hash(db: Session, actor: Actor) -> str | None:
    ap = identity._live_link_of_person(db, actor.person_id) if actor.person_id else None
    ident = identity._identity_of_account(db, ap.account_id) if ap else None
    return ident.email_hash if ident else None


def _tell_receiver(db: Session, actor: Actor, person_id: str, iid: str, target: str) -> None:
    """이미 다나를 쓰는 사람이면 그 사람 방에 소식 한 줄 + 폰 신호. 보낸 쪽 답에는 드러나지 않는다"""
    ident = identity._live_by_email(db, target)
    ap = identity._live_link_of_account(db, ident.account_id) if ident else None
    if ap is None:
        return
    receiver = str(ap.person_id)
    with bypass(db):
        who = alerts._name(db, person_id)
        body = f"{who} 님이 가족으로 초대했어요\n다나를 열면 확인할 수 있어요"
        if alerts._post(db, receiver, f"invite:in:{iid}", body, actor.device_id):
            actor.notify.add(receiver)


# ── 내게 온 초대 · 내가 보낸 초대 ─────────────────────────────────────────────


class Proof(NamedTuple):
    """초대를 받는 쪽이 누구인지 확인한 결과. 카카오는 주소가 없어 ehash · hint가 비어 있다"""

    ehash: str | None = None  # 주소 맞춤 값
    shash: str | None = None  # sub 맞춤 값
    hint: str | None = None  # 토큰으로 확인한 가린 주소
    provider: str | None = None


def _prove(db: Session, actor: Actor, id_token: str | None) -> Proof:
    """토큰을 주면 그 계정으로, 아니면 이 폰의 사람이 가입한 계정으로 확인한다"""
    ident = None
    if actor.person_id:
        ap = identity._live_link_of_person(db, actor.person_id)
        ident = identity._identity_of_account(db, ap.account_id) if ap else None
    if not id_token:
        return Proof(ident.email_hash, ident.subject_hash, None, ident.provider) if ident else Proof()
    claims = identity.check(id_token)
    ehash, shash = identity.claimed_hash(claims), identity.subject_hash(claims)
    if ident is not None and ident.subject_hash == shash:
        ident.email_hash = ehash or ident.email_hash  # 0057 때 가입한 줄은 이때 채워진다
    return Proof(ehash, shash, identity.mask_email(claims.email), claims.provider)


def inbox(db: Session, actor: Actor, id_token: str | None = None) -> dict:
    """앱을 열 때 · 연결 관리(X7L)에서 한 번에 받는다.
    incoming = 내게 온 초대(OGA), waiting = 내가 수락하고 보낸 쪽 확인을 기다리는 초대, sent = 내가 보낸 초대(ACK).
    need_token = 가입은 했지만 맞춤 값이 아직 없어 Google 확인을 한 번 더 해야 받은 초대를 찾을 수 있음"""
    inv = _inv()
    now = rows.now()
    who = _prove(db, actor, id_token)
    ehash = who.ehash
    alive = sa.and_(inv.c.via.in_(VIAS), inv.c.deleted_at.is_(None), inv.c.link_expires_at > now)
    with bypass(db):
        incoming = (
            db.execute(
                sa.select(inv)
                .where(alive, inv.c.via == "account", inv.c.target_hash == ehash, inv.c.status == "open")
                .order_by(inv.c.created_at.desc())
            ).all()
            if ehash
            else []
        )
        waiting = db.execute(
            sa.select(inv).where(alive, inv.c.status == "accepted", _by_me(actor)).order_by(inv.c.created_at.desc())
        ).all()
        mine = [p for p in actor.allowed if actor.can_write(p, "invite")]
        sent = db.execute(
            sa.select(inv)
            .where(alive, inv.c.status.in_(("open", "accepted")), inv.c.person_id.in_(mine))
            .order_by(inv.c.created_at)
        ).all()
        return {
            "incoming": [_shown(db, r) for r in incoming],
            "waiting": [_shown(db, r) for r in waiting],
            "sent": [_sent(db, r) for r in sent],
            "need_token": who.provider == identity.GOOGLE and not ehash,
        }


def _by_me(actor: Actor) -> Any:
    """이 폰(또는 이 폰의 사람)이 수락한 초대"""
    inv = _inv()
    mine = inv.c.used_device == actor.device_id
    return sa.or_(mine, inv.c.accepted_person == actor.person_id) if actor.person_id else mine


def _inviter(db: Session, r: Any) -> str:
    """받는 쪽에 보이는 보낸 사람. 보호자 초대는 환자 이름, 환자 폰 초대는 등록한 보호자 '엄마(서연)'"""
    pid, by = str(r.person_id), str(r.created_by or "")
    if r.role == "guardian_phone":
        return alerts._name(db, pid)
    return _call(alerts._guardian_name(db, pid, by), alerts._name(db, by)) if by else "가족"


def _shown(db: Session, r: Any) -> dict:
    """OGA: 연결 전이라 이름 · 부르는 말 · 할 수 있는 일만(약 · 병 · 기록은 없음)"""
    return {
        "invite_id": str(r.id),
        "role": str(r.role),
        "from": _inviter(db, r),
        "person_name": alerts._name(db, str(r.person_id)),
        "relation": r.guardian_name or "",
        "alert_mode": r.alert_mode or "missed",
        "expires_at": _iso(rows._aware(r.link_expires_at)),
    }


def _sent(db: Session, r: Any) -> dict:
    """X7L 줄 · ACK · XMC(보낸 쪽). hint는 보낸 사람이 직접 넣은 주소(링크 초대는 수락할 때 확인한 주소)를 가린 것"""
    opened = rows.open_row(db, "invite", r)
    out: dict[str, Any] = {
        "invite_id": str(r.id),
        "via": str(r.via),
        "person_id": str(r.person_id),
        "role": str(r.role),
        "state": "confirm" if r.status == "accepted" else "waiting",
        "relation": r.guardian_name or "",
        "person_name": alerts._name(db, str(r.person_id)),
        "hint": opened.get("target_hint"),
        "expires_at": _iso(rows._aware(r.link_expires_at)),
    }
    if r.status == "accepted":
        name = opened.get("accepted_name") or (alerts._name(db, str(r.accepted_person)) if r.accepted_person else "")
        out["provider"] = r.accepted_provider
        out["accepted_name"] = "" if name == SYSTEM_NAME else name
        theirs = summary(db, str(r.other_person)) if r.other_person else None
        if theirs and _has_record(theirs):
            out["choice"] = {
                "pick": "mine" if str(r.pick_person) == str(r.person_id) else "theirs",
                "mine": summary(db, str(r.person_id)),
                "theirs": theirs,
                # 갈리면 환자가 고른 쪽: 보낸 쪽이 환자일 때만 바꿀 수 있다
                "can_change": r.role == "guardian_phone",
            }
    return out


# ── 두 기록 견주기 (XM) ───────────────────────────────────────────────────────


def summary(db: Session, person_id: str) -> dict:
    """XM 칸: 먹는 약 수 · 기록한 날 수 · 마지막 기록 날(이름은 없음)"""
    m, b = TABLES["medication"], TABLES["med_bundle"]
    occ, sym, ok = TABLES["dose_occurrence"], TABLES["symptom_record"], TABLES["no_symptom_day"]
    with bypass(db):
        meds = db.execute(
            sa.select(sa.func.count())
            .select_from(m.join(b, m.c.bundle_id == b.c.id))
            .where(m.c.person_id == person_id, m.c.deleted_at.is_(None), b.c.status == "active")
        ).scalar()
        days: set[Any] = set()
        for t, cond in ((occ, occ.c.status.in_(("taken", "not_taken"))), (sym, sa.true()), (ok, sa.true())):
            days |= set(
                db.execute(
                    sa.select(t.c.local_date)
                    .where(t.c.person_id == person_id, t.c.deleted_at.is_(None), cond)
                    .distinct()
                ).scalars()
            )
    return {"meds": int(meds or 0), "days": len(days), "last": max(days).isoformat() if days else None}


def _has_record(s: dict) -> bool:
    return bool(s["meds"] or s["days"])


def _is_virtual(db: Session, person_id: str) -> bool:
    """보호자가 등록만 해 둔 환자(본인 폰이 이어진 적 없음)"""
    p = TABLES["person"]
    with bypass(db):
        return db.execute(sa.select(p.c.phone_kind).where(p.c.id == person_id)).scalar() == "none"


def _role_conflict(db: Session, word: str, cared: str | None = None) -> NoReturn:
    """X3 · X4: 한 사람은 한 역할, 보호자는 환자 한 명. 초대는 열린 채 둔다"""
    with bypass(db):
        name = alerts._name(db, cared) if cared else ""
    raise errors.fail(errors.ROLE_FIXED, role=word, **({"cared_name": name} if name else {}))


def _other_record(db: Session, actor: Actor, row: Any) -> tuple[str | None, bool]:
    """수락하는 사람이 따로 가진 기록 (사람 id, 같은 사람인지 먼저 물어야 하나). 이을 수 없는 역할이면 멈춘다"""
    me, target = actor.person_id, str(row.person_id)
    if me is None:
        return None, False
    if actor.is_child_phone:
        raise errors.fail(errors.IDN_CHILD_PHONE)
    cared = identity._cared(db, me)
    if row.role == "patient_phone":
        if cared:
            _role_conflict(db, "보호자", cared)
        if me == target:
            _role_conflict(db, "환자")
        return me, False
    if cared:
        if cared == target or not _is_virtual(db, cared):
            _role_conflict(db, "보호자", cared)
        return cared, True
    if me == target or people.is_patient(db, me):
        _role_conflict(db, "환자")
    return None, False


# ── 수락 (OGA · XM) ───────────────────────────────────────────────────────────


def _to_me(db: Session, actor: Actor, invite_id: str, id_token: str | None) -> tuple[Any, Proof]:
    """내 주소로 온 초대인지 확인. 남의 초대 · 이미 쓴 초대 · 취소된 초대는 모두 '없는 초대'"""
    who = _prove(db, actor, id_token)
    row = _row(db, invite_id)
    if who.ehash is None or row.target_hash != who.ehash or row.status != "open" or row.deleted_at is not None:
        raise errors.fail(errors.INVITE_NOT_FOUND)
    if rows._aware(row.link_expires_at) <= rows.now():
        raise errors.fail(errors.INVITE_EXPIRED)
    return row, who


def accept(
    db: Session,
    actor: Actor,
    invite_id: str,
    *,
    id_token: str | None = None,
    same_person: bool | None = None,
    pick: str | None = None,
) -> dict:
    """수락하면 '보낸 쪽 확인 기다림'이 될 뿐, 아직 아무 기록도 열리지 않는다.
    답 state: waiting / ask_same(등록해 둔 환자와 같은 사람인지) / choose(XM: 두 기록 중 고르기)"""
    row, who = _to_me(db, actor, invite_id, id_token)
    return _accept(db, actor, row, who, same_person=same_person, pick=pick)


def accept_link(
    db: Session,
    actor: Actor,
    row: Any,
    *,
    name: str | None,
    id_token: str | None = None,
    same_person: bool | None = None,
    pick: str | None = None,
) -> dict:
    """OGL [수락]: 카카오톡 링크 · QR · 코드로 받은 초대. row는 people.find_invite가 찾은 열린 초대.
    답은 accept와 같고, 기다리는 화면(OGAw)이 쓸 invite_id를 더한다"""
    if row.role == "guardian_phone":
        # R-08: 환자의 가족과 나누기 동의가 살아 있을 때만(동의 없이 연결만 되는 길 없음)
        with bypass(db):
            shared = people._patient_consent_ok(db, str(row.person_id))
        if not shared:
            raise errors.fail(errors.NEED_SHARE_CONSENT)
    who = _prove(db, actor, id_token)
    # 아이 폰은 가입을 묻지 않고 아래에서 막는다
    if who.shash is None and not actor.is_child_phone and knobs.value(db, "family_requires_account") == 1:
        raise errors.fail(errors.NEED_ACCOUNT)
    typed = (name or "").strip()
    if not actor.person_id and not typed:
        raise errors.fail(errors.INVALID_REQUEST)
    proof = {"target_hash": who.ehash, "target_hint": who.hint} if id_token else {}
    out = _accept(db, actor, row, who, same_person=same_person, pick=pick, accepted_name=typed or None, **proof)
    return {**out, "invite_id": str(row.id)}


def _accept(
    db: Session,
    actor: Actor,
    row: Any,
    proof: Proof,
    *,
    same_person: bool | None,
    pick: str | None,
    **more: Any,
) -> dict:
    # 이 계정이 이미 다른 기록의 것이면 그 기록으로 들어가야 한다(사람 없는 폰 · 다른 계정으로 확인한 폰)
    ident = identity._live_identity(db, proof.shash or "")
    owner = identity._live_link_of_account(db, ident.account_id) if ident else None
    if owner is not None and str(owner.person_id) != actor.person_id:
        raise errors.fail(errors.IDN_TAKEN, can_return=False)
    target = str(row.person_id)
    other, ask = _other_record(db, actor, row)
    picked = None
    if other is not None:
        mine = summary(db, other)
        if ask and not same_person:
            with bypass(db):
                return {"state": "ask_same", "cared_name": alerts._name(db, other)}
        if row.role == "patient_phone" and not _has_record(mine) and not identity._family_count(db, other):
            picked = target  # 이 폰에 적은 것이 없으면 고를 것도 없다
        elif pick not in ("mine", "theirs"):
            return {"state": "choose", "mine": mine, "theirs": summary(db, target)}
        else:
            picked = other if pick == "mine" else target
        # 내 기록을 가족과 같이 쓰기로 했으면 ④ 동의가 먼저(I-024 · R-08)
        if row.role == "patient_phone" and picked == other:
            people.need_share(db, other, rows.now())
    _set(
        db,
        row,
        actor,
        status="accepted",
        used_device=actor.device_id,
        accepted_person=actor.person_id,
        accepted_subject=proof.shash,
        accepted_provider=proof.provider,
        other_person=other,
        pick_person=picked,
        opened_at=rows.now(),
        **more,
    )
    history.trace(db, f"invite:{row.id}", "invite_accept", device_id=actor.device_id)
    with bypass(db):
        who = row.guardian_name or "가족" if row.role == "guardian_phone" else alerts._name(db, target)
        body = f"{who} 님이 초대를 수락했어요\n확인하면 연결돼요"
        if alerts._post(db, target, f"invite:ack:{row.id}", body, actor.device_id) and row.created_by:
            actor.notify.add(str(row.created_by))
    return {"state": "waiting"}


def decline(db: Session, actor: Actor, invite_id: str, id_token: str | None = None) -> None:
    """'모르는 사람이에요': 초대가 닫히고 다시 뜨지 않는다. 보낸 쪽 목록에서도 사라진다"""
    row, _ = _to_me(db, actor, invite_id, id_token)
    _set(db, row, actor, status="declined")


def decline_link(db: Session, actor: Actor, row: Any) -> None:
    """OGL [모르는 사람이에요]"""
    _set(db, row, actor, status="declined")


def preview(db: Session, row: Any) -> dict:
    """OGL: 받아들이기 전 초대 내용(읽기만). 링크 · 코드를 가진 사람만 본다"""
    at_once = people.joins_at_once(db, row)
    with bypass(db):
        return {**_shown(db, row), "permission": row.permission or "", "at_once": at_once}


def waiting_here(db: Session, actor: Actor, link_token: str | None) -> dict | None:
    """이 폰이 이미 수락하고 확인을 기다리는 링크를 다시 열었거나 [수락]을 두 번 눌렀다 → 기다리는 화면 그대로"""
    if not link_token:
        return None
    inv = _inv()
    with bypass(db):
        row = db.execute(
            sa.select(inv).where(inv.c.link_hash == people._h(link_token), inv.c.status == "accepted", _by_me(actor))
        ).first()
        if row is None or not _live(row, rows.now()):
            return None
        return {**_shown(db, row), "state": "waiting"}


# ── 보낸 쪽: 취소 · 마지막 확인 (X7L · ACK · XMC) ─────────────────────────────


def _mine(db: Session, actor: Actor, invite_id: str) -> Any:
    row = _row(db, invite_id)
    if not actor.can_write(str(row.person_id), "invite"):
        raise errors.fail(errors.INVITE_NOT_FOUND)
    return row


def cancel(db: Session, actor: Actor, invite_id: str, *, unaccepted: bool = False) -> None:
    """X7L [취소] · ACK [아니에요]. 이미 끝난 초대면 '없는 초대'.
    unaccepted = X7L [취소]: 화면 목록이 낡아 그새 수락된 초대면 지우지 않는다(마지막 확인에서 고른다, D-1226-20)"""
    row = _mine(db, actor, invite_id)
    if row.status not in (("open",) if unaccepted else ("open", "accepted")):
        raise errors.fail(errors.INVITE_NOT_FOUND)
    _set(db, row, actor, status="cancelled", accepted_name=None)
    _trace_cancel(db, row, actor, "list" if unaccepted else "ack" if row.status == "accepted" else "open")


def _trace_cancel(db: Session, row: Any, actor: Actor, where: str) -> None:
    """언제 · 어디서 취소됐는지(list = 연결 관리, ack = 마지막 확인, gone = 수락한 폰이 없어짐)"""
    history.trace(db, f"invite:{row.id}", "invite_cancel", device_id=actor.device_id, ref=where)


def confirm(db: Session, actor: Actor, invite_id: str, pick: str | None = None) -> dict:
    """ACK [맞아요, 연결해요] · XMC. 여기서 처음으로 상대 폰에 권한이 생긴다.
    pick(mine = 내가 부른 쪽 기록 · theirs)은 환자가 '다른 기록으로 할게요'를 눌렀을 때만"""
    row = _mine(db, actor, invite_id)
    now = rows.now()
    if row.status != "accepted":
        raise errors.fail(errors.INVITE_NOT_FOUND)
    if not _live(row, now):
        raise errors.fail(errors.INVITE_EXPIRED)
    target = str(row.person_id)
    other = str(row.other_person) if row.other_person else None
    kept = str(row.pick_person) if row.pick_person else target
    if pick and other and row.role == "guardian_phone":
        kept = target if pick == "mine" else other
    drop = None if other is None else (other if kept == target else target)

    with bypass(db):
        dev = db.get(Device, row.used_device)
        guest = _guest(db, row, dev)
        if guest is None or dev is None:
            _set(db, row, actor, status="cancelled", accepted_name=None)
            _trace_cancel(db, row, actor, "gone")
            db.commit()
            raise errors.fail(errors.INVITE_NOT_FOUND)
        # 환자 본인 폰을 등록해 둔 기록에 잇는 것은 나누기가 아니다(예전 코드 · 링크 연결과 같게)
        shares = row.role == "guardian_phone" or other is not None
        if shares and not people._patient_consent_ok(db, kept):
            raise errors.fail(errors.NEED_SHARE_CONSENT)
        guardian: str | None
        if row.role == "guardian_phone":
            typed = rows.open_row(db, "invite", row).get("accepted_name")
            me_ = {"display_name": typed} if typed else None
            guardian = guest.person_id or people.new_guardian(db, guest, dev, me_, row.guardian_name)
            if kept == target or other is None:
                people.link_guardian(db, guest, target, row.permission or "manage", row.guardian_name)
                _alert_mode(db, guest, target, guardian, row.alert_mode)
        else:
            guardian = str(row.created_by) if row.created_by else None
            if guest.person_id is None:
                people.join_patient(db, guest, dev, target)
        if drop is not None:
            _keep_one(db, actor, kept, drop, patient=target if row.role == "guardian_phone" else str(other))
        owner = guardian if row.role == "guardian_phone" else kept
        _own_account(db, row, str(owner), str(dev.id))
        _set(db, row, actor, status="used", used_at=now, confirmed_at=now, kept_person=kept, accepted_name=None)
        history.trace(db, f"invite:{row.id}", "invite_confirm", device_id=actor.device_id)
        actor.notify.update({p for p in (guest.person_id, guardian, kept) if p and p != actor.person_id})
        me = db.scalar(sa.select(Device.person_id).where(Device.id == actor.device_id))
        # 만든 줄의 '누가'를 쓰느라 바꾼 세션 값을 이 요청의 사람으로 되돌린다
        set_session(db, person_ids=set(actor.allowed), me=str(me), device=actor.device_id)
        return {"state": "linked", "person_id": kept, "me": str(me), "person_name": alerts._name(db, kept)}


def _guest(db: Session, row: Any, dev: Device | None) -> Actor | None:
    """수락한 폰. 그새 해제됐거나 다른 사람 폰이 됐거나 다른 가족과 이어졌으면 None(수락부터 다시)"""
    if dev is None:
        return None
    was = str(row.accepted_person) if row.accepted_person else None
    if was is None:
        if dev.revoked_at is not None or dev.person_id is not None:
            return None
        return Actor(str(dev.id), None, None)
    if not identity._alive(db, was):
        return None
    cared = identity._cared(db, was)
    if row.role == "guardian_phone":
        want = str(row.other_person) if row.other_person else None
        if cared != want or (cared is None and people.is_patient(db, was)):
            return None
    elif cared is not None:
        return None
    return Actor(str(dev.id), was, None, {was: "self"})


def _alert_mode(db: Session, guest: Actor, target: str, guardian: str, mode: str | None) -> None:
    """F2 '약 알림'에서 고른 처음 값. '약을 안 먹었을 때만'은 기본값 그대로"""
    want = {"every": {"on_time": True}, "off": {"on_time": False, "no_record": False}}.get(mode or "", {})
    ap = TABLES["alert_pref"]
    for kind, on in want.items():
        for r in db.execute(
            sa.select(ap).where(
                ap.c.person_id == target, ap.c.receiver_id == guardian, ap.c.kind == kind, ap.c.deleted_at.is_(None)
            )
        ).all():
            _touch(db, "alert_pref", r, guest, enabled=on)


def _touch(db: Session, table: str, r: Any, by: Actor, **changes: Any) -> None:
    rows.update(
        db,
        table,
        str(r.id),
        changes,
        version=r.version,
        actor_person=by.person_id,
        actor_device=by.device_id,
        person_id=str(r.person_id),
    )


def _own_account(db: Session, row: Any, person_id: str, device_id: str) -> None:
    """수락할 때 확인한 계정을 이은 사람의 것으로. 이미 이어져 있으면 그대로"""
    if identity._live_link_of_person(db, person_id) is not None or not row.accepted_subject:
        return
    if identity._live_identity(db, row.accepted_subject) is not None:
        return
    hint = rows.open_row(db, "invite", row).get("target_hint")
    provider = row.accepted_provider or identity.GOOGLE
    identity.open_account(db, person_id, row.accepted_subject, row.target_hash, hint, device_id, provider=provider)


def _keep_one(db: Session, actor: Actor, kept: str, drop: str, *, patient: str) -> None:
    """XM: 두 기록 가운데 kept만 같이 쓰고 drop은 보관한다(지우지 않음).
    - drop을 같이 보던 보호자는 kept로 옮긴다(부르는 말 · 권한 · 알림 설정 그대로).
    - drop의 연결 · 알림 줄은 거둔다 → 서버 알림이 멈추고, 폰은 사본을 비워 알람도 울리지 않는다.
    - 환자 본인 폰이 drop의 것이었으면 kept의 본인 폰이 된다(patient = 환자 본인 쪽 기록)."""
    cl, ap, p = TABLES["care_link"], TABLES["alert_pref"], TABLES["person"]
    now = rows.now()
    for link in db.execute(
        sa.select(cl).where(cl.c.person_id == drop, cl.c.guardian_id != drop, cl.c.deleted_at.is_(None))
    ).all():
        gid = str(link.guardian_id)
        prefs = db.execute(
            sa.select(ap).where(ap.c.person_id == drop, ap.c.receiver_id == gid, ap.c.deleted_at.is_(None))
        ).all()
        there = db.execute(
            sa.select(cl.c.id).where(cl.c.person_id == kept, cl.c.guardian_id == gid, cl.c.deleted_at.is_(None))
        ).first()
        if there is None:
            call = rows.open_row(db, "care_link", link).get("guardian_name")
            people.link_guardian(db, Actor(actor.device_id, gid, None), kept, link.permission, call)
            for old in prefs:
                new = db.execute(
                    sa.select(ap).where(ap.c.person_id == kept, ap.c.receiver_id == gid, ap.c.kind == old.kind)
                ).first()
                if new is not None:
                    same = {"enabled": old.enabled, "delay_min": old.delay_min, "at_time": old.at_time}
                    _touch(db, "alert_pref", new, actor, style=old.style, **same)
        for r in prefs:
            _touch(db, "alert_pref", r, actor, deleted_at=now)
        _touch(db, "care_link", link, actor, deleted_at=now)
    if drop == patient:
        for dev in db.scalars(
            sa.select(Device).where(
                Device.person_id == drop, Device.revoked_at.is_(None), ~Device.token_hash.startswith("server-")
            )
        ).all():
            people.attach_device(db, dev, kept, "patient_phone")
        person = db.execute(sa.select(p).where(p.c.id == kept)).first()
        if person is not None and person.phone_kind == "none":
            _touch_person(db, person, actor)
        link_ = identity._live_link_of_person(db, drop)
        if link_ is not None:  # 환자의 계정은 살아 있는 기록을 따라간다
            ident = identity._identity_of_account(db, link_.account_id)
            hint = identity._open_hint(db, drop, ident) if ident else None
            link_.ended_at = now
            db.flush()
            db.add(AccountPerson(account_id=link_.account_id, person_id=kept))
            if ident and hint:  # 가린 주소는 사람 열쇠로 잠겨 있어 새 사람 열쇠로 다시 잠근다
                ident.email_hint = crypto.encrypt(
                    crypto.keys_for(db, kept), "account_identity", "email_hint", ident.id, hint
                )
            db.flush()
    history.trace(db, f"person:{drop}", "record_kept_aside", device_id=actor.device_id, ref=history.short("P", kept, 3))


def _touch_person(db: Session, person: Any, by: Actor) -> None:
    rows.update(
        db,
        "person",
        str(person.id),
        {"phone_kind": "own"},
        version=person.version,
        actor_person=by.person_id,
        actor_device=by.device_id,
        person_id=str(person.id),
    )


# ── 수락한 쪽이 기다리는 동안 ─────────────────────────────────────────────────


def state(db: Session, actor: Actor, invite_id: str) -> dict:
    """수락한 폰이 보낸 쪽 확인을 기다리며 묻는다: waiting / linked / cancelled / expired"""
    inv = _inv()
    with bypass(db):
        row = db.execute(sa.select(inv).where(inv.c.id == invite_id, inv.c.via.in_(VIAS), _by_me(actor))).first()
        if row is None:
            raise errors.fail(errors.INVITE_NOT_FOUND)
        if row.status == "accepted":
            return {"state": "waiting" if _live(row, rows.now()) else "expired"}
        if row.status != "used":
            return {"state": "cancelled"}
        kept = str(row.kept_person)
        mine = alerts._name(db, str(actor.person_id))
        return {
            "state": "linked",
            "role": str(row.role),
            "person_id": kept,
            "me": actor.person_id,
            "person_name": alerts._name(db, kept),
            "relation": row.guardian_name or "",
            # 수락할 때 이름을 적었으면 OGM(이름 적기)을 건너뛴다
            "my_name": "" if mine == SYSTEM_NAME or (row.via == "account" and mine == row.guardian_name) else mine,
            # 내가 고른 기록과 다르게 환자가 정했다 → '하늘이 님이 ○○ 기록으로 정했어요' [확인]
            "changed": bool(row.pick_person) and str(row.pick_person) != kept,
            "kept": None if not row.other_person else ("mine" if str(row.other_person) == kept else "theirs"),
        }
