"""보호자 쪽 소식·시나리오(B5 N3 · SC03 · SC06 · SC13). 폰이 계산할 수 없는 것만 서버가 한다.

- N3 먹었대요: 아이 폰에서 '먹었어요'를 누르면 기록 없음 알림을 받는 보호자에게 바로(소리 있는 소식).
- S11 보호자 부르기: 본인이 '부르기'를 누르면 같이 보는 가족 모두에게 '찾아요'(아픈 곳 이름 없음).
- SC03 이틀째 같은 때 기록 없음: 어제·그제 같은 일정에 기록이 없으면 그 사람 방에 카드 한 번(소리 없이).
- SC06 하루 요약: 보호자가 켰을 때만(기본 꺼짐) 20시 이후 한 번. 숫자만.
- SC13 초대를 아직 안 열었어요: 보낸 지 이틀(invite_unopened_days)이 지나도 열지 않은 초대를 만든 사람 방에 한 번.
문구에 약 이름·아픈 곳 이름을 넣지 않는다(R22). 같은 일은 subject_key로 한 번만.
"""

import uuid
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import knobs, plan, rows
from .alerts import FROM, SAME_LATER, SLOT, _already, _name, _room, hm, receivers, slot_word
from .josa import josa
from .schema import TABLES


def _card(
    db: Session,
    person_id: str,
    key: str,
    code: str | None,
    body: str,
    device: str,
    *,
    quiet: bool,
    kind: str = "card",
) -> bool:
    room = _room(db, person_id)
    if not room or _already(db, key):
        return False
    rows.insert(
        db,
        "chat_message",
        {
            "id": str(uuid.uuid4()),
            "person_id": person_id,
            "room_id": room,
            "sender_kind": "system",
            "kind": kind,
            "scenario_code": code,
            "subject_key": key,
            "body": body,
            "state": "open" if kind == "card" else None,
            "quiet": quiet,
        },
        actor_person=person_id,
        actor_device=device,
    )
    return True


def _tz(db: Session, pid: str) -> ZoneInfo:
    p = TABLES["person"]
    return ZoneInfo(db.execute(sa.select(p.c.time_zone).where(p.c.id == pid)).scalar() or "Asia/Seoul")


def _watched(db: Session, kind: str) -> set[str]:
    """그 알림을 받는 보호자가 있는 사람들(지운 사람 빼고)"""
    ap, p = TABLES["alert_pref"], TABLES["person"]
    q = (
        sa.select(ap.c.person_id)
        .join(p, p.c.id == ap.c.person_id)
        .where(ap.c.kind == kind, ap.c.enabled.is_(True), ap.c.deleted_at.is_(None), p.c.deleted_at.is_(None))
    )
    return {str(x) for x in db.execute(q).scalars()}


def _status(db: Session, occurrence_id: str) -> str | None:
    occ = TABLES["dose_occurrence"]
    return db.execute(sa.select(occ.c.status).where(occ.c.id == occurrence_id)).scalar()


# ── 바로(동기화·버튼에서) ────────────────────────────────────────────────


def past_day(db: Session, person_id: str, local_date: object, at: object = None) -> bool:
    """지난 날 것을 나중에 적은 것인가(희성님 12/27: 어제 것을 적어도 가족 폰 알림은 안 울림).
    자정을 막 넘겨 답한 것(예정 시각이 '나중에 적음' 기준 안)은 지금 일로 본다."""
    if not local_date:
        return False
    now = datetime.now(UTC)
    if str(local_date)[:10] >= now.astimezone(_tz(db, person_id)).date().isoformat():
        return False
    if at:
        when = at if isinstance(at, datetime) else datetime.fromisoformat(str(at).replace("Z", "+00:00"))
        if now - rows._aware(when) <= timedelta(hours=knobs.value(db, "late_record_hours")):
            return False
    return True


def _twin_told(db: Session, person_id: str, record: dict, slot: str | None) -> bool:
    """D-0101-04: 처방이 달라 같은 시각에 회차가 둘이면 한 번 답해도 기록이 둘이다 → '먹었대요'는 한 번만.
    따로 먹은 것(90초 넘게 차이)은 그대로 알린다"""
    occ, sched, cm = TABLES["dose_occurrence"], TABLES["dose_schedule"], TABLES["chat_message"]
    me = db.execute(sa.select(occ.c.planned_at, occ.c.taken_at).where(occ.c.id == record["id"])).first()
    if me is None or me.planned_at is None or me.taken_at is None:
        return False
    tz = _tz(db, person_id)
    word = slot_word(slot, rows._aware(me.planned_at).astimezone(tz))
    q = (
        sa.select(occ.c.id, occ.c.taken_at, sched.c.slot)
        .join(sched, sched.c.id == occ.c.schedule_id)
        .where(
            occ.c.person_id == person_id,
            occ.c.id != record["id"],
            occ.c.planned_at == me.planned_at,
            occ.c.status == "taken",
            occ.c.deleted_at.is_(None),
        )
    )
    keys = [
        f"news:taken:{r.id}"
        for r in db.execute(q)
        if r.taken_at is not None
        and abs(rows._aware(r.taken_at) - rows._aware(me.taken_at)) <= SAME_LATER
        and slot_word(r.slot, rows._aware(me.planned_at).astimezone(tz)) == word
    ]
    told = sa.select(cm.c.id).where(cm.c.person_id == person_id, cm.c.subject_key.in_(keys)).limit(1)
    return bool(keys) and db.execute(told).first() is not None


def taken_news(db: Session, person_id: str, record: dict, device: str) -> set[str]:
    """N3: 환자(아이 폰 · 본인 폰)가 먹었어요 → '알림 받기'가 매번(on_time)인 보호자에게 '먹었대요'(약 이름 없이 때만).

    방 구조 · 보호자 역할 설계 v4.0 2장: '약을 안 먹었을 때만'(기본)이면 먹었을 때는 오지 않는다(B4 v4.11 N3)."""
    if record.get("status") != "taken" or record.get("entered_via") not in ("child_phone", "self"):
        return set()
    if past_day(db, person_id, record.get("local_date"), record.get("planned_at")):
        return set()
    recv = [g for g, _ in receivers(db, person_id, "on_time")]
    if not recv:
        return set()
    sched = TABLES["dose_schedule"]
    slot = db.execute(sa.select(sched.c.slot).where(sched.c.id == record.get("schedule_id"))).scalar()
    body = f"{josa(_name(db, person_id), '가')} {SLOT.get(slot or '', '')} 약을 먹었어요".replace("  ", " ")
    # N3(B4 v4.5) 둘째 줄: '8:41 · 아이 폰에서'
    where = FROM.get(str(record.get("entered_via")))
    when = hm(record.get("taken_at"), _tz(db, person_id))
    body += f"\n{when} · {where}" if where else f"\n{when}"
    if _twin_told(db, person_id, record, slot):
        return set()
    if _card(db, person_id, f"news:taken:{record['id']}", None, body, device, quiet=False, kind="news"):
        return set(recv)
    return set()


# ── 주기 작업(tick) ─────────────────────────────────────────────────────


def two_days_missing(db: Session, now: datetime, device: str) -> int:
    """SC03: 어제·그제 같은 일정의 기록이 둘 다 없으면 카드 한 번(일정·어제 날짜로 한 번)."""
    made = 0
    for pid in _watched(db, "no_record"):
        tz = _tz(db, pid)
        today = now.astimezone(tz).date()
        d1, d2 = today - timedelta(days=1), today - timedelta(days=2)
        by_sched: dict[str, list] = {}
        for d in (d1, d2):
            for o in plan.plan(db, pid, d, tz):
                by_sched.setdefault(o.schedule_id, []).append(o)
        for sid, occs in by_sched.items():
            if len(occs) < 2 or any(_status(db, o.id) in ("taken", "not_taken") for o in occs):
                continue
            slot = SLOT.get(occs[0].slot or "", "") or occs[0].at.strftime("%H:%M")
            body = f"{_name(db, pid)} · {slot} 약 기록이 이틀째 없어요"
            if _card(db, pid, f"SC03:{sid}:{d1.isoformat()}", "SC03", body, device, quiet=True):
                made += 1
    return made


def daily_summary(db: Session, now: datetime, device: str) -> set[str]:
    """SC06: 켠 보호자가 있는 사람만, 그 사람 시간 저녁(설정 evening_hour, 20시) 이후 하루 한 번.
    약 횟수·아픈 곳 횟수만."""
    notify: set[str] = set()
    evening = knobs.value(db, "evening_hour")
    sr, nd = TABLES["symptom_record"], TABLES["no_symptom_day"]
    for pid in _watched(db, "daily_summary"):
        tz = _tz(db, pid)
        local = now.astimezone(tz)
        if local.hour < evening:
            continue
        today: date = local.date()
        occs = plan.plan(db, pid, today, tz)
        taken = sum(1 for o in occs if _status(db, o.id) == "taken")
        pains = db.execute(
            sa.select(sa.func.count())
            .select_from(sr)
            .where(sr.c.person_id == pid, sr.c.local_date == today, sr.c.deleted_at.is_(None))
        ).scalar_one()
        none_day = db.execute(
            sa.select(nd.c.id).where(nd.c.person_id == pid, nd.c.local_date == today, nd.c.deleted_at.is_(None))
        ).first()
        pain_txt = f"아픈 곳 {pains}번" if pains else ("아픈 곳 없었어요" if none_day else "아픈 곳 기록 없음")
        body = f"{_name(db, pid)} 오늘 · 약 {len(occs)}번 중 {taken}번 기록 · {pain_txt}"
        if _card(db, pid, f"SC06:{today.isoformat()}", "SC06", body, device, quiet=True):
            notify |= {g for g, _ in receivers(db, pid, "daily_summary")}
    return notify


def invite_unopened(db: Session, now: datetime, device: str) -> int:
    """SC13: 보낸 지 이틀(설정 키 invite_unopened_days) 지난 열린 초대(링크 유효 안).
    초대를 만든 사람 방에 한 번."""
    inv, p = TABLES["invite"], TABLES["person"]
    made = 0
    for r in db.execute(
        sa.select(inv).where(
            inv.c.status == "open",
            inv.c.via == "link",  # Google 주소 초대는 링크가 없고 연결 관리에 '수락 기다리는 중'으로 보인다
            inv.c.opened_at.is_(None),
            inv.c.created_at <= now - timedelta(days=knobs.value(db, "invite_unopened_days")),
            inv.c.link_expires_at > now,
        )
    ):
        owner = str(r.updated_by)
        alive = db.execute(sa.select(p.c.id).where(p.c.id == owner, p.c.deleted_at.is_(None))).first()
        if not alive:
            continue
        who = "아이 폰" if r.role == "patient_phone" else "가족"
        left = max(0, (rows._aware(r.link_expires_at) - now).days)
        body = f"{who}이 아직 초대를 열지 않았어요 · 초대 링크는 {left}일 더 쓸 수 있어요"
        if _card(db, owner, f"SC13:{r.id}", "SC13", body, device, quiet=True):
            made += 1
    return made
