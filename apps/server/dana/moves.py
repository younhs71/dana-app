"""새 폰으로 옮기기의 두 단계(WDR-2, 명세 v4.106 '옮기기의 순서' · v4.116 · FR-PLT-025 · 033).

- 받기: 새 폰이 그 사람으로 이어지지만 '옮기는 중'(device.moving_until)이다. 받기만 되고 약 알람은 이전 폰에서만 울린다.
- 마치기: 새 폰이 약 알람을 걸고 확인한 다음 부른다. 그때 이전 폰을 풀고 가족 방에 한 줄 남긴다. 여러 번 불러도 같다.
- move_finish_hours(24시간) 안에 마치지 않으면 새 폰만 풀린다(expired). 이전 폰은 그대로다.
- 가족이 어른의 새 폰을 연결해 줄 때는 이전 폰에 먼저 묻는다. 답하기 전에는 새 폰에 아무것도 주지 않는다.
"""

from datetime import date, datetime, timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import alerts, errors, handover, josa, knobs, phone_model, rows
from .access import Actor, bypass
from .models import Device, Transfer
from .schema import TABLES

COUNTS = ("meds", "doses", "symptoms", "visits", "family")
Phones = list[tuple[str, str]]


def _time(t: datetime | None) -> str | None:
    return rows.to_json("timestamptz", t) if t else None


def _late(t: datetime | None, now: datetime) -> bool:
    return t is not None and rows._aware(t) <= now


def phones_of(db: Session, people: set[str], skip: str | None = None) -> Phones:
    with bypass(db):
        return alerts.phones_of(db, people, skip)


# ── 받기 · 마치기 ──────────────────────────────────────────────────────────────


def _of_device(db: Session, device: Device, *status: str) -> Transfer | None:
    """이 새 폰이 마지막으로 받은 옮기기"""
    q = sa.select(Transfer).where(Transfer.to_device_id == str(device.id), Transfer.status.in_(status))
    return db.scalar(q.order_by(Transfer.created_at.desc()).limit(1))


def begin(db: Session, device: Device, t: Transfer, now: datetime) -> Phones:
    """새 폰을 '옮기는 중'으로. 같은 사람을 옮기던 다른 새 폰이 있으면 그 폰은 접는다(한 번에 하나)"""
    phones = fold_others(db, device, str(t.person_id), now)
    device.moving_until = now + timedelta(hours=knobs.value(db, "move_finish_hours"))
    t.status = "received"
    t.received_at = now
    t.to_device_id = str(device.id)
    return phones


def fold_others(db: Session, device: Device, person_id: str, now: datetime) -> Phones:
    """같은 사람을 옮기다 만 다른 새 폰을 접는다"""
    phones: Phones = []
    others = db.scalars(
        sa.select(Device).where(
            Device.person_id == person_id,
            Device.moving_until.is_not(None),
            Device.revoked_at.is_(None),
            Device.id != str(device.id),
        )
    ).all()
    for d in others:
        phones += drop(db, d, "expired", now)
    return phones


def drop(db: Session, device: Device, code: str, now: datetime) -> Phones:
    """마치지 않은 새 폰만 푼다(받은 것을 지움). code = expired(기한) / cancelled(이전 폰에서 멈춤)"""
    t = _of_device(db, device, "received")
    if t is not None:
        t.status = "failed"
        t.fail_step = _stopped_at(device, t)
        t.fail_code = code
    phones = [x for x in phones_of(db, {str(device.person_id)}) if x[0] == str(device.id)]
    device.revoked_at = now
    device.revoke_reason = "expired"
    device.push_token = None
    return phones


def _stopped_at(device: Device, t: Transfer) -> str:
    """어디까지 하고 멈췄나(관리자 웹 '멈춘 단계')"""
    if t.fail_step:
        return t.fail_step
    if device.alarm_checked_at is None:
        return "receive"
    return "finish" if device.notify_ok and device.exact_ok else "alarm"


def finish(db: Session, actor: Actor, device: Device) -> Phones:
    """[옮기기 마치기]. 답이 끊겨 다시 불러도 아무것도 하지 않고 같은 답을 준다"""
    if device.moving_until is None:
        if _of_device(db, device, "used") is None:
            raise errors.fail(errors.FORBIDDEN)
        return []
    now = rows.now()
    if _late(device.moving_until, now):
        drop(db, device, "expired", now)
        db.commit()
        raise handover.refused(db, device)
    t = _of_device(db, device, "received")
    if t is None:
        raise errors.fail(errors.TRANSFER_NOT_FOUND, db=db)
    if t.fail_code == "mismatch":  # 개수가 다르면 [다시 가져오기]부터
        raise errors.fail(errors.MOVE_MISMATCH)
    device.moving_until = None
    t.status = "used"
    t.used_at = now
    return close(db, device, t, now)


def close(db: Session, device: Device, t: Transfer, now: datetime) -> Phones:
    """이전 폰을 풀고 알릴 곳에 알린다. 한 번에 옮기는 옛 앱과 두 단계의 마치기가 함께 쓴다"""
    from . import transfers

    pid = str(t.person_id)
    if t.method == "account":
        olds = list(
            db.scalars(
                sa.select(Device).where(
                    Device.person_id == pid,
                    Device.role == device.role,
                    Device.revoked_at.is_(None),
                    Device.id != str(device.id),
                    ~Device.token_hash.startswith("server-"),
                )
            )
        )
        phones = handover.release(db, olds, "account", now)
    else:
        old = db.get(Device, t.from_device_id) if t.from_device_id else None
        phones = handover.release(db, [old], "transfer", now) if old is not None and old.revoked_at is None else []
    if t.method == "manual":
        transfers._manual_done(db, t)
    else:
        handover.family_line(db, pid, str(device.id), str(t.id))
    return phones


# ── 새 폰의 확인 화면(O03v) ────────────────────────────────────────────────────


def _target(db: Session, pid: str) -> str:
    """개수를 견줄 사람: 보호자면 챙기는 환자, 아니면 자기"""
    from . import identity

    with bypass(db):
        return identity._cared(db, pid) or pid


def counts(db: Session, person_id: str, since: date) -> dict[str, int]:
    """서버에 있는 개수. 폰은 최근 기록만 갖고 있어 날짜로 쌓이는 것은 since부터 센다"""
    med, occ, sym = TABLES["medication"], TABLES["dose_occurrence"], TABLES["symptom_record"]
    visit, link = TABLES["visit"], TABLES["care_link"]
    mine = {
        "meds": (med, []),
        "doses": (occ, [occ.c.local_date >= since, occ.c.status.in_(("taken", "not_taken"))]),
        "symptoms": (sym, [sym.c.local_date >= since]),
        "visits": (visit, []),
        "family": (link, [link.c.guardian_id != link.c.person_id]),
    }
    out = {}
    with bypass(db):
        for key, (t, more) in mine.items():
            q = sa.select(sa.func.count()).select_from(t).where(t.c.person_id == person_id, t.c.deleted_at.is_(None))
            out[key] = int(db.execute(q.where(*more)).scalar() or 0)
    return out


def check(
    db: Session, actor: Actor, device: Device, since: date, got: dict[str, int], person_id: str | None = None
) -> dict:
    """새 폰이 받은 개수를 서버와 견준다. 이전 폰이 번호를 만들 때 적어 둔 개수와도 같으면 from_old"""
    t = _of_device(db, device, "received")
    if device.moving_until is None or t is None or not actor.person_id:
        raise errors.fail(errors.FORBIDDEN)
    # 챙기는 사람이 여럿이면 폰이 보고 있는 사람으로 센다
    who = person_id if person_id and actor.can_read(person_id) else _target(db, actor.person_id)
    here = counts(db, who, since)
    same = all(got.get(k) == here[k] for k in COUNTS)
    t.fail_step = None if same else "count"
    t.fail_code = None if same else "mismatch"
    return {
        "same": same,
        "counts": here,
        "from_old": bool(t.count_json) and all((t.count_json or {}).get(k) == here[k] for k in COUNTS),
        "until": _time(device.moving_until),
    }


def alarm_state(device: Device, *, notify_ok: bool, exact_ok: bool, next_ok: bool | None) -> None:
    """폰이 읽은 실제 상태(알림 허락 · 정확한 시각 · 다음 알림이 걸렸는지). next_ok None = 걸 약이 없음"""
    device.notify_ok = notify_ok
    device.exact_ok = exact_ok
    device.alarm_next_ok = next_ok
    device.alarm_checked_at = rows.now()


def quiet_people(db: Session, now: datetime) -> set[str]:
    """옮기는 중이라 '기록이 없어요'를 잠시 미룰 사람. 받은 때부터 moving_quiet_minutes까지만"""
    since = now - timedelta(minutes=knobs.value(db, "moving_quiet_minutes"))
    q = sa.select(Transfer.person_id).where(Transfer.status == "received", Transfer.received_at > since)
    return {str(x) for x in db.scalars(q)}


# ── 가족이 연결해 줄 때: 이전 폰의 허락 ─────────────────────────────────────────


def helper_of(t: Transfer) -> str | None:
    """번호를 만든 가족(note = '도움 <사람 id>')"""
    return (t.note or "").removeprefix("도움 ") if t.method == "family" else None


def may_help(db: Session, helper: str, person_id: str) -> bool:
    """환자의 새 폰은 '대신 적기'(manage)가 켜진 보호자만. 환자가 보호자를 돕는 것은 된다"""
    cl = TABLES["care_link"]
    alive = cl.c.deleted_at.is_(None)
    with bypass(db):
        perm = db.execute(
            sa.select(cl.c.permission).where(cl.c.guardian_id == helper, cl.c.person_id == person_id, alive)
        ).scalar()
        if perm is not None:
            return perm == "manage"
        back = sa.select(cl.c.id).where(cl.c.guardian_id == person_id, cl.c.person_id == helper, alive)
        return db.execute(back.limit(1)).first() is not None


def _is_care(db: Session, helper: str, person_id: str) -> bool:
    cl = TABLES["care_link"]
    q = sa.select(cl.c.id).where(
        cl.c.guardian_id == helper,
        cl.c.person_id == person_id,
        cl.c.permission == "manage",
        cl.c.deleted_at.is_(None),
    )
    with bypass(db):
        return db.execute(q.limit(1)).first() is not None


def needs_ask(db: Session, t: Transfer) -> bool:
    """아이 폰은 묻지 않는다(보호자가 이어 준다)"""
    if t.method != "family":
        return False
    p = TABLES["person"]
    with bypass(db):
        return db.execute(sa.select(p.c.phone_kind).where(p.c.id == str(t.person_id))).scalar() != "child"


def ask(db: Session, device: Device, t: Transfer, now: datetime) -> tuple[dict, Phones]:
    """새 폰이 번호를 넣음 → 이전 폰에 묻는다. 새 폰에는 이름도 알려 주지 않는다"""
    if t.asked_at is None:
        t.asked_at = now
        t.to_device_id = str(device.id)
        t.expires_at = now + timedelta(minutes=knobs.value(db, "move_ask_minutes"))
        device.code_fail_count = 0
        device.code_fail_since = None
    phones = [x for x in phones_of(db, {str(t.person_id)}) if x[0] == str(t.from_device_id)]
    return {"ask": str(t.id)}, phones


def _get(db: Session, transfer_id: str) -> Transfer:
    t = db.get(Transfer, transfer_id)
    if t is None:
        raise errors.fail(errors.NOT_FOUND)
    return t


def _state(t: Transfer, now: datetime) -> str:
    """open(번호를 아직 안 넣음) / waiting / allowed / refused / expired / received / done"""
    if t.status in ("received", "used"):
        return "received" if t.status == "received" else "done"
    if t.status == "failed":
        return "refused" if t.fail_code == "cancelled" else "expired"
    if t.status != "open" or _late(t.expires_at, now):
        return "expired"
    if t.asked_at is None:
        return "open"
    return "allowed" if t.allowed_at else "waiting"


def state_for_new(db: Session, device: Device, transfer_id: str) -> dict:
    """O03w가 묻는다"""
    t = _get(db, transfer_id)
    if str(t.to_device_id) != str(device.id):
        raise errors.fail(errors.NOT_FOUND)
    return {"state": _state(t, rows.now())}


def quit_ask(db: Session, device: Device, transfer_id: str) -> None:
    """O03w '그만두기'"""
    t = _get(db, transfer_id)
    if str(t.to_device_id) != str(device.id):
        raise errors.fail(errors.NOT_FOUND)
    if t.status == "open":
        t.status = "cancelled"


def allowed(db: Session, device: Device, transfer_id: str, now: datetime) -> Transfer:
    t = _get(db, transfer_id)
    if str(t.to_device_id) != str(device.id) or _state(t, now) != "allowed":
        raise errors.fail(errors.TRANSFER_NOT_FOUND, db=db)
    return t


def _name_for(db: Session, viewer: str, other: str) -> str:
    """viewer가 other를 부르는 말(보호자면 '엄마', 아니면 이름)"""
    with bypass(db):
        if _is_guardian_of(db, other, viewer):
            return alerts._guardian_name(db, viewer, other)
        return alerts._name(db, other) or "가족"


def _is_guardian_of(db: Session, guardian: str, person: str) -> bool:
    cl = TABLES["care_link"]
    q = sa.select(cl.c.id).where(cl.c.guardian_id == guardian, cl.c.person_id == person, cl.c.deleted_at.is_(None))
    return db.execute(q.limit(1)).first() is not None


def _waiting_on(db: Session, device: Device, now: datetime) -> Transfer | None:
    """이 이전 폰이 답할 것: 아직 묻는 중이거나, 가족이 허락 없이 옮겨 아직 마치지 않은 것"""
    if device.moving_until is not None:
        return None
    t = db.scalar(
        sa.select(Transfer)
        .where(
            Transfer.from_device_id == str(device.id),
            Transfer.asked_at.is_not(None),
            Transfer.status.in_(("open", "received")),
            sa.or_(Transfer.allowed_how.is_(None), Transfer.allowed_how != "old_phone"),
        )
        .order_by(Transfer.created_at.desc())
        .limit(1)
    )
    return None if t is None or (t.status == "open" and _late(t.expires_at, now)) else t


def ask_id(db: Session, device: Device) -> str | None:
    t = _waiting_on(db, device, rows.now()) if device.person_id else None
    return str(t.id) if t is not None else None


def ask_of(db: Session, device: Device) -> dict | None:
    """O00q: 번호를 만든 가족 · 새 폰 이름 · 때"""
    t = _waiting_on(db, device, rows.now()) if device.person_id else None
    if t is None:
        return None
    new = db.get(Device, t.to_device_id) if t.to_device_id else None
    return {
        "id": str(t.id),
        "by": _name_for(db, str(device.person_id), helper_of(t) or ""),
        "phone": phone_model.name_of(db, new.phone_model) if new else None,
        "at": _time(t.asked_at),
    }


def _line(db: Session, t: Transfer, key: str, body: str, device_id: str) -> None:
    """함께 쓰는 방(환자의 방)에 한 줄"""
    pid, helper = str(t.person_id), helper_of(t) or ""
    with bypass(db):
        room_of = pid if _is_guardian_of(db, helper, pid) else helper
        alerts._post(db, room_of, f"transfer:{t.id}:{key}", body, device_id)


def _called(db: Session, t: Transfer, who: str) -> str:
    """방에서 부르는 말: 보호자는 '엄마', 환자는 이름"""
    pid, helper = str(t.person_id), helper_of(t) or ""
    with bypass(db):
        patient = pid if _is_guardian_of(db, helper, pid) else helper
        return (alerts._name(db, who) if who == patient else alerts._guardian_name(db, patient, who)) or "가족"


def _family(db: Session, person_id: str) -> set[str]:
    cl = TABLES["care_link"]
    with bypass(db):
        q = sa.select(cl.c.guardian_id, cl.c.person_id).where(
            cl.c.deleted_at.is_(None), sa.or_(cl.c.person_id == person_id, cl.c.guardian_id == person_id)
        )
        return {str(x) for r in db.execute(q) for x in r} | {person_id}


def answer(db: Session, device: Device, transfer_id: str, allow: bool) -> Phones:
    """이전 폰의 답(O00q). 새 폰이 마치기 전까지는 '아니요'로 멈출 수 있다. 신호 보낼 폰을 돌려준다"""
    now = rows.now()
    t = _get(db, transfer_id)
    if str(t.from_device_id) != str(device.id) or t.asked_at is None or device.moving_until is not None:
        raise errors.fail(errors.NOT_FOUND)
    if t.status not in ("open", "received") or (t.status == "open" and _late(t.expires_at, now)):
        raise errors.fail(errors.TRANSFER_NOT_FOUND, db=db)
    if allow:
        t.allowed_how = "old_phone"
        t.allowed_at = t.allowed_at or now
        t.expires_at = max(rows._aware(t.expires_at), now + timedelta(minutes=knobs.value(db, "move_ask_minutes")))
        return []
    new = db.get(Device, t.to_device_id) if t.to_device_id else None
    phones: Phones = []
    if t.status == "received" and new is not None:
        phones = drop(db, new, "cancelled", now)
    else:
        t.status, t.fail_step, t.fail_code = "failed", "receive", "cancelled"
    who = _called(db, t, str(t.person_id))
    _line(db, t, "no", f"{josa.josa(who, '가')} 이전 폰에서 옮기지 않기로 했어요", str(device.id))
    return phones + phones_of(db, {helper_of(t) or ""})


def state_for_helper(db: Session, actor: Actor, transfer_id: str) -> dict:
    """X3w: 어디까지 왔나 · '이전 폰을 쓸 수 없어요'를 보일 때인가"""
    now = rows.now()
    t = _get(db, transfer_id)
    if not actor.person_id or helper_of(t) != actor.person_id:
        raise errors.fail(errors.NOT_FOUND)
    state = _state(t, now)
    return {"state": state, "can_force": state == "waiting" and _force_ready(db, t, now)}


def _force_ready(db: Session, t: Transfer, now: datetime) -> bool:
    wait = timedelta(minutes=knobs.value(db, "move_ask_wait_minutes"))
    if t.asked_at is None or rows._aware(t.asked_at) + wait > now:
        return False
    return _is_care(db, helper_of(t) or "", str(t.person_id))


def force(db: Session, actor: Actor, device: Device, transfer_id: str) -> Phones:
    """X3x [허락 없이 옮기기]: 이어진 가족 모두와 이전 폰에 알린다"""
    now = rows.now()
    t = _get(db, transfer_id)
    if not actor.person_id or helper_of(t) != actor.person_id:
        raise errors.fail(errors.NOT_FOUND)
    if _state(t, now) != "waiting" or not _force_ready(db, t, now):
        raise errors.fail(errors.FORBIDDEN)
    t.allowed_how = "family"
    t.allowed_at = now
    t.expires_at = max(rows._aware(t.expires_at), now + timedelta(minutes=knobs.value(db, "move_ask_minutes")))
    helper, who = _called(db, t, actor.person_id), _called(db, t, str(t.person_id))
    _line(
        db, t, "force", f"{josa.josa(helper, '가')} 이전 폰의 허락 없이 {who}의 새 폰을 연결하고 있어요", str(device.id)
    )
    return phones_of(db, _family(db, str(t.person_id)), str(device.id))


# ── 정리(주기 작업) ────────────────────────────────────────────────────────────


def tick(db: Session, now: datetime | None = None) -> tuple[int, Phones]:
    """기한이 지난 새 폰은 받은 것을 지우게 하고, 답이 없던 물음은 닫는다. 이전 폰은 건드리지 않는다"""
    now = now or rows.now()
    phones: Phones = []
    late = db.scalars(sa.select(Device).where(Device.moving_until <= now, Device.revoked_at.is_(None))).all()
    for d in late:
        phones += drop(db, d, "expired", now)
    db.execute(
        sa.update(Transfer)
        .where(Transfer.status == "open", Transfer.asked_at.is_not(None), Transfer.expires_at <= now)
        .values(status="failed", fail_step="receive", fail_code="expired")
    )
    return len(late), phones
