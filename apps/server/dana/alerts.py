"""보호자 알림(B5 S7 · S5n, FR-NTF-009 · FR-SYE-007).

알림은 그 사람의 여남이 방에 '소식' 말풍선으로 남기고(보호자도 그 방을 같이 본다),
받을 보호자 폰에는 '소식 있음' 신호만 푸시한다. 폰이 받아 와서 이름을 앞에 붙인 문구로 알린다.
- S7 기록이 아직 없어요: 예정(미뤘으면 미룬 시각) + 보호자가 정한 간격(기본 30분)이 지나도 결과가 없을 때.
  그 사이 기록이 생기면 만들지 않는다(= 알림 취소, R19). 같은 회차·같은 보호자에게 한 번만.
  처방이 달라 같은 시각에 회차가 둘이면 한 번만(D-0101-04, 대화방 D-1231-03과 같은 규칙).
- S5n 많이 아파요: 아이 척도는 '많이' 이상(세기 3 이상), 어른과 어르신은 설정 키 risk_adult_from 이상(기본 4)이면 바로.
  어르신 화면에서 본인이 적으면 중요 증상으로 정한 곳은 세기와 상관없이 바로(어르신 화면에는 시간 재기 버튼이 없다).
  중요 증상은 시간을 재기 시작하면 척도 · 세기와 관계없이 바로(FR-SYE-007, D-1226-11).
문구에는 약 이름·아픈 곳 이름을 넣지 않는다(R22). 사람 이름은 넣는다(B5 2.2 '보호자에게는 이름을 앞에').
문구는 와이어프레임 B4 v4.5 S7 · S5n · N3 알림 두 줄: '큰 글\n작은 줄(시각 · 어디서)'.
폰은 첫 줄을 제목, 둘째 줄을 본문으로 쓴다.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import crypto, history, knobs, plan, push, rows
from .access import bypass
from .josa import josa
from .models import Device
from .schema import TABLES

SLOT = {"before_breakfast": "아침 식전", "morning": "아침", "lunch": "점심", "dinner": "저녁", "bedtime": "자기 전"}
WORD = {
    "c_much": "많이",
    "c_very": "아주 많이",
    "e_quite": "꽤",
    "e_much": "많이",
}
# 어른 5단계 말(희성님 12/25 결정, 앱 time.ts WORD5와 같은 말)
ADULT_WORD = {3: "심함", 4: "매우 심함", 5: "극심"}
FROM = {"child_phone": "아이 폰에서"}  # 알림 둘째 줄 '어디서'(보호자가 대신 적은 것은 첫 줄에 이미 누가 있음)


def _zone(db: Session, person_id: str) -> ZoneInfo:
    p = TABLES["person"]
    return ZoneInfo(db.execute(sa.select(p.c.time_zone).where(p.c.id == person_id)).scalar() or "Asia/Seoul")


def hm(at: object, tz: ZoneInfo) -> str:
    """알림 둘째 줄의 시각 'H:MM'(그 사람 시간, 앞 0 없음 — 8:30 · 14:20). 못 읽으면 지금"""
    when: datetime | None = None
    if isinstance(at, datetime):
        when = at
    elif isinstance(at, str) and at:
        try:
            when = datetime.fromisoformat(at.replace("Z", "+00:00"))
        except ValueError:
            when = None
    local = rows._aware(when or datetime.now(UTC)).astimezone(tz)
    return f"{local.hour}:{local.minute:02d}"


def _after(minutes: int) -> str:
    """S7 '30분이 지났어요' · '1시간이 지났어요' · '1시간 30분이 지났어요'"""
    h, m = divmod(max(0, minutes), 60)
    text = " ".join(x for x in (f"{h}시간" if h else "", f"{m}분" if m or not h else "") if x)
    return f"{text}이 지났어요"


def _name(db: Session, person_id: str) -> str:
    p = TABLES["person"]
    row = db.execute(sa.select(p).where(p.c.id == person_id)).first()
    return rows.open_row(db, "person", row)["display_name"] if row else ""


def _guardian_name(db: Session, person_id: str, guardian_id: str) -> str:
    """그 사람이 보호자를 부르는 말(care_link.guardian_name), 없으면 보호자 이름"""
    cl = TABLES["care_link"]
    row = db.execute(
        sa.select(cl).where(cl.c.person_id == person_id, cl.c.guardian_id == guardian_id, cl.c.deleted_at.is_(None))
    ).first()
    if row:
        v = rows.open_row(db, "care_link", row).get("guardian_name")
        if v:
            return str(v)
    return _name(db, guardian_id) or "가족"


def _room(db: Session, person_id: str) -> str | None:
    r = TABLES["chat_room"]
    v = db.execute(sa.select(r.c.id).where(r.c.person_id == person_id, r.c.kind == "yeonami")).scalar()
    return str(v) if v else None


def _already(db: Session, key: str) -> bool:
    cm = TABLES["chat_message"]
    return db.execute(sa.select(cm.c.id).where(cm.c.subject_key == key)).first() is not None


def _post(db: Session, person_id: str, key: str, body: str, actor_device: str) -> bool:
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
            "kind": "news",
            "subject_key": key,
            "body": body,
            "quiet": False,
        },
        actor_person=person_id,
        actor_device=actor_device,
    )
    return True


def receivers(db: Session, person_id: str, kind: str) -> list[tuple[str, int | None]]:
    ap = TABLES["alert_pref"]
    return [
        (str(r.receiver_id), r.delay_min)
        for r in db.execute(
            sa.select(ap).where(
                ap.c.person_id == person_id, ap.c.kind == kind, ap.c.enabled.is_(True), ap.c.deleted_at.is_(None)
            )
        )
    ]


def _linked_at(db: Session, person_id: str) -> dict[str, datetime]:
    """D-1226-49: 보호자마다 이어진 때. 다시 이은 줄은 created_at이 옛 값이라 updated_at(폰과 같음)"""
    cl = TABLES["care_link"]
    return {
        str(r.guardian_id): rows._aware(r.updated_at)
        for r in db.execute(
            sa.select(cl.c.guardian_id, cl.c.updated_at).where(cl.c.person_id == person_id, cl.c.deleted_at.is_(None))
        )
    }


def _before_link(linked: dict[str, datetime], guardian: str, when: datetime) -> bool:
    """알릴 때가 이어지기 전에 이미 지났으면 알리지 않는다(연결 뒤의 소식만, D-1226-12)"""
    at = linked.get(guardian)
    return at is not None and when <= at


DONE = ("taken", "not_taken", "no_record")
# 한 번에 미뤄도 회차마다 따로 적혀 미룬 시각이 조금 어긋난다(화면 twins.ts SAME_LATER_MS와 같은 값)
SAME_LATER = timedelta(seconds=90)


@dataclass(frozen=True)
class _Dose:
    """회차 하나와 지금 상태. due = 예정(미뤘으면 미룬 시각)"""

    id: str
    slot: str | None
    at: datetime
    due: datetime
    status: str | None
    made: datetime | None


def slot_word(slot: str | None, at: datetime) -> str:
    """같은 때인지 보는 말(화면 twins.ts slotName과 같은 규칙: 직접 정한 시각은 그 때의 이름으로)"""
    if slot:
        return SLOT.get(slot, slot)
    h = at.hour
    return "새벽" if h < 5 else "아침" if h < 11 else "낮" if h < 17 else "저녁" if h < 21 else "밤"


def _same_time(db: Session, pid: str, day: date, tz: ZoneInfo) -> list[list[_Dose]]:
    """D-0101-04: 처방이 달라 같은 때 · 같은 시각에 회차가 여럿이면 한 묶음으로. 하나만 미뤘으면 나눈다"""
    occ = TABLES["dose_occurrence"]
    groups: list[list[_Dose]] = []
    for d in plan.plan(db, pid, day, tz):
        st = db.execute(sa.select(occ.c.status, occ.c.moved_at).where(occ.c.id == d.id)).first()
        moved = rows._aware(st.moved_at) if st and st.status == "postponed" and st.moved_at else None
        x = _Dose(d.id, d.slot, d.at, moved or d.at, st.status if st else None, d.made)
        for g in groups:
            o = g[0]
            same = o.at == x.at and slot_word(o.slot, o.at) == slot_word(x.slot, x.at)
            if same and abs(o.due - x.due) <= SAME_LATER:
                g.append(x)
                break
        else:
            groups.append([x])
    return groups


def _waiting(group: list[_Dose]) -> list[_Dose]:
    """아직 결과가 없는 회차. 약을 넣기 전 시각의 회차는 폰 화면에도 없다(I-030)"""
    return [
        d
        for d in group
        if d.status not in DONE and not (d.status is None and d.made is not None and d.at < rows._aware(d.made))
    ]


def _group_slot(group: list[_Dose]) -> str:
    return next((SLOT[d.slot] for d in group if d.slot in SLOT), "")


def _told(db: Session, person_id: str, kind: str, dose: str, guardian: str) -> bool:
    """이 보호자에게 이 회차를 이미 알렸나(다른 회차와 함께 알린 것도)"""
    cm = TABLES["chat_message"]
    like = cm.c.subject_key.like(f"alert:{kind}:%{dose}%:{guardian}")
    return db.execute(sa.select(cm.c.id).where(cm.c.person_id == person_id, like).limit(1)).first() is not None


def _post_group(
    db: Session, pid: str, kind: str, group: list[_Dose], guardian: str, body: str, device: str
) -> list[_Dose]:
    """묶음에 한 줄만. 열쇠에 회차를 모두 적는다(alert:<종류>:<회차>,<회차>:<보호자>). 새로 알린 회차들을 돌려준다"""
    fresh = [d for d in _waiting(group) if not _told(db, pid, kind, d.id, guardian)]
    ids = ",".join(sorted(d.id for d in group))
    return fresh if fresh and _post(db, pid, f"alert:{kind}:{ids}:{guardian}", body, device) else []


def no_record(db: Session, now: datetime, system_device: str) -> set[str]:
    """S7. 알림을 받을 보호자 id들을 돌려준다(푸시용)."""
    ap = TABLES["alert_pref"]
    people = {
        str(r.person_id)
        for r in db.execute(
            sa.select(ap.c.person_id).where(ap.c.kind == "no_record", ap.c.enabled.is_(True), ap.c.deleted_at.is_(None))
        )
    }
    notify: set[str] = set()
    from .sync import consent_ok  # sync가 alerts를 부른다(순환 피하기)

    # 오래된 회차는 거슬러 알리지 않는다(설정 키 alert_lookback_hours, 기본 6시간 · S3)
    lookback = timedelta(hours=knobs.value(db, "alert_lookback_hours"))
    from . import moves

    # 폰을 옮기는 동안은 미룬다(최대 moving_quiet_minutes). 지나도 기록이 없으면 그때 알린다
    for pid in people - moves.quiet_people(db, now):
        if not consent_ok(db, pid):  # 동의를 거둔 사람: 기록이 오지 않으니 '기록 없음'도 보내지 않는다
            continue
        tz = _zone(db, pid)
        local = now.astimezone(tz)
        recv = receivers(db, pid, "no_record")
        linked = _linked_at(db, pid)
        for day in {local.date(), (local - lookback).date()}:
            for group in _same_time(db, pid, day, tz):
                waiting = _waiting(group)
                if not waiting:
                    continue
                due = min(d.due for d in waiting)
                if due < now - lookback:
                    continue
                for guardian, delay in recv:
                    if delay is None or now < due + timedelta(minutes=delay):
                        continue
                    if _before_link(linked, guardian, due + timedelta(minutes=delay)):
                        continue
                    # S7(B4 v4.5): '하늘이의 아침 약 기록이 아직 없어요' / '8:30 약 · 30분이 지났어요'
                    body = (
                        f"{_name(db, pid)}의 {_group_slot(group)} 약 기록이 아직 없어요".replace("  ", " ")
                        + f"\n{hm(due, tz)} 약 · {_after(delay)}"
                    )
                    for d in _post_group(db, pid, "no_record", group, guardian, body, system_device):
                        notify.add(guardian)
                        _alert_traced(db, f"dose:{d.id}", now, due + timedelta(minutes=delay), guardian)
    return notify


def on_time(db: Session, now: datetime, system_device: str) -> set[str]:
    """'알림 받기 · 매번'(on_time, 방 구조 · 보호자 역할 설계 v4.0 2장): 환자와 같게 약 시간마다 보호자에게.
    그 사이 기록이 생겼으면 보내지 않는다. 같은 회차 · 같은 보호자에게 한 번. 문구에 약 이름 없음(R22)."""
    from .sync import consent_ok

    ap = TABLES["alert_pref"]
    people = {
        str(r.person_id)
        for r in db.execute(
            sa.select(ap.c.person_id).where(ap.c.kind == "on_time", ap.c.enabled.is_(True), ap.c.deleted_at.is_(None))
        )
    }
    notify: set[str] = set()
    # 정시 알림 허용 폭(설정 키 on_time_window_min, 기본 40분 · S3). 주기 작업이 20분마다 — 한 번 거르더라도
    # 약 시각 알림을 한 번은 보낸다(그래서 최소 20분)
    window = timedelta(minutes=knobs.value(db, "on_time_window_min"))
    for pid in people:
        if not consent_ok(db, pid):
            continue
        tz = _zone(db, pid)
        recv = [g for g, _ in receivers(db, pid, "on_time")]
        linked = _linked_at(db, pid)
        for group in _same_time(db, pid, now.astimezone(tz).date(), tz):
            at = group[0].at
            if not (at <= now < at + window) or not _waiting(group):
                continue
            body = f"{_name(db, pid)}의 {_group_slot(group)} 약 시간이에요".replace("  ", " ") + f"\n{hm(at, tz)} 약"
            for guardian in recv:
                if _before_link(linked, guardian, at):
                    continue
                if _post_group(db, pid, "on_time", group, guardian, body, system_device):
                    notify.add(guardian)
    return notify


END_AT = (9, 0)  # 약 끝나기 며칠 전(설정 med_end_days_before) · 전날 · 당일 09:00부터


def _people_with(db: Session, kind: str) -> set[str]:
    ap = TABLES["alert_pref"]
    return {
        str(r.person_id)
        for r in db.execute(
            sa.select(ap.c.person_id).where(ap.c.kind == kind, ap.c.enabled.is_(True), ap.c.deleted_at.is_(None))
        )
    }


def visit_eve(db: Session, now: datetime, system_device: str) -> set[str]:
    """K-03(알림 비교검토 v4.0): 보호자 GM8 '진료 전날'. 전날 저녁(설정 evening_hour, 폰 CareRules와 같은 값)이
    되면 한 번(진료마다 · 보호자마다).
    문구에 병원 · 과 이름 없음(R22)."""
    from .sync import consent_ok

    v = TABLES["visit"]
    evening = knobs.value(db, "evening_hour")
    notify: set[str] = set()
    for pid in _people_with(db, "visit"):
        if not consent_ok(db, pid):
            continue
        tz = _zone(db, pid)
        local = now.astimezone(tz)
        if local.hour < evening:
            continue
        tomorrow = local.date() + timedelta(days=1)
        start = datetime.combine(tomorrow, datetime.min.time(), tz)
        for r in db.execute(
            sa.select(v.c.id, v.c.starts_at).where(
                v.c.person_id == pid,
                v.c.deleted_at.is_(None),
                v.c.starts_at >= start,
                v.c.starts_at < start + timedelta(days=1),
            )
        ):
            body = f"{_name(db, pid)}의 진료가 내일이에요\n{hm(r.starts_at, tz)} 진료"
            for guardian, _ in receivers(db, pid, "visit"):
                if _post(db, pid, f"alert:visit:{r.id}:{guardian}", body, system_device):
                    notify.add(guardian)
    return notify


def endings(db: Session, pid: str, today: date) -> dict[str, date]:
    """먹는 중인 묶음마다 가장 이른 끝나는 날(앱 scenarioRun endings · 폰 DoseRepo.endings와 같은 규칙):
    끝나기 전 알림을 켠 약만, 필요할 때 약 · 일정 줄이 모두 끝난 약(약 하나 그만 먹기)은 뺀다."""
    m, b, si = TABLES["medication"], TABLES["med_bundle"], TABLES["schedule_item"]
    items: dict[str, list[date | None]] = {}
    for r in db.execute(
        sa.select(si.c.medication_id, si.c.ends_date).where(si.c.person_id == pid, si.c.deleted_at.is_(None))
    ):
        items.setdefault(str(r.medication_id), []).append(r.ends_date)
    stopped = {k for k, ends in items.items() if all(e is not None and e < today for e in ends)}
    out: dict[str, date] = {}
    q = (
        sa.select(m.c.id, m.c.bundle_id, m.c.ends_date, m.c.prescribed_date, m.c.days_supply)
        .join(b, b.c.id == m.c.bundle_id)
        .where(
            m.c.person_id == pid,
            m.c.deleted_at.is_(None),
            b.c.deleted_at.is_(None),
            b.c.status == "active",
            m.c.is_prn.is_(False),
            m.c.remind_before_end.is_(True),
        )
    )
    for r in db.execute(q):
        if str(r.id) in stopped:
            continue
        ends = r.ends_date
        if ends is None and r.prescribed_date is not None and r.days_supply:
            ends = r.prescribed_date + timedelta(days=int(r.days_supply) - 1)
        if ends is None:
            continue
        key = str(r.bundle_id)
        if key not in out or ends < out[key]:
            out[key] = ends
    return out


def end_when(db: Session) -> dict[int, str]:
    """약 끝나기 전 알리는 날: 며칠 전(설정 med_end_days_before, 폰 CareRules와 같은 값) · 전날 · 당일"""
    before = knobs.value(db, "med_end_days_before")
    return {before: f"{before}일 뒤", 1: "내일", 0: "오늘"}


def end_soon(db: Session, now: datetime, system_device: str) -> set[str]:
    """K-03: 보호자 GM8 '약 끝나기 전'. 끝나는 날 며칠 전(end_when) · 전날 · 당일 9시가 지나면
    한 번씩(묶음마다). 약 이름 없음."""
    from .sync import consent_ok

    when = end_when(db)
    notify: set[str] = set()
    for pid in _people_with(db, "end_soon"):
        if not consent_ok(db, pid):
            continue
        tz = _zone(db, pid)
        local = now.astimezone(tz)
        if (local.hour, local.minute) < END_AT:
            continue
        today = local.date()
        for bundle, ends in endings(db, pid, today).items():
            left = (ends - today).days
            if left not in when:
                continue
            body = f"{_name(db, pid)}의 약이 {when[left]} 떨어져요\n약을 더 받을지 확인해요"
            for guardian, _ in receivers(db, pid, "end_soon"):
                if _post(db, pid, f"alert:end_soon:{bundle}:{ends}:{left}:{guardian}", body, system_device):
                    notify.add(guardian)
    return notify


def _alert_traced(db: Session, event_id: str, now: datetime, should: datetime, guardian: str) -> None:
    """A1 사건 단계 'tick: 기록 없음 → 보호자 알림 S7'. 예정보다 늦게 알린 분(D1)과 이 tick의 job_run을 남긴다"""
    late = max(0, int((now - should).total_seconds() // 60))
    job = history.CURRENT_JOB.get()
    history.trace(db, event_id, "guardian_alert", ref=f"job_run {job[:8]}" if job else "tick", late_min=late, at=now)
    history.pending_add(guardian, event_id)


def elder_screen(db: Session, person_id: str) -> bool:
    """이 사람 폰이 어르신 화면인가: 스위치 elder_ui가 켜졌고(시험 가구는 늘) 폰을 스스로 쓰는 사람이 크게 보기를 켬"""
    from .support import switches_for

    p = TABLES["person"]
    row = db.execute(sa.select(p.c.large_text, p.c.phone_kind).where(p.c.id == person_id)).first()
    return bool(row and row.large_text and row.phone_kind == "own" and switches_for(db, person_id)["elder_ui"])


def _elder_important(db: Session, person_id: str, record: dict) -> bool:
    if record.get("entered_via") != "self" or not record.get("place_id"):
        return False
    sp = TABLES["symptom_place"]
    place = sp.c.id == record["place_id"], sp.c.person_id == person_id
    return bool(db.execute(sa.select(sp.c.important).where(*place)).scalar()) and elder_screen(db, person_id)


def risk(db: Session, person_id: str, record: dict, actor_device: str) -> set[str]:
    """S5n. 많이 아프거나 중요 증상을 재기 시작하면 바로. 아픈 곳 이름은 넣지 않는다."""
    word = record.get("severity_word") or ""
    level = int(record.get("severity") or 0)
    by_word = word.startswith(("c_", "e_"))
    # S1 '중요 증상으로 기록하기'만 timer_started_at을 넣는다
    important = bool(record.get("timer_started_at")) or _elder_important(db, person_id, record)
    if not important and level < (3 if word.startswith("c_") else knobs.value(db, "risk_adult_from")):
        return set()
    if important:
        said, did = "중요 증상", "을 기록했어요"
    elif by_word:
        said, did = f"'{WORD.get(word, '')} 아파요'", "를 눌렀어요"
    else:
        said, did = f"아픈 정도 '{ADULT_WORD[level]} {level}/5'", "를 기록했어요"
    notify = set()
    name = _name(db, person_id)
    by = str(record.get("entered_by") or "")
    if record.get("entered_via") == "guardian" and by and by != person_id:
        # D-032: 보호자가 대신 적은 기록 — 아이가 누른 것처럼 쓰지 않는다
        body = f"{josa(_guardian_name(db, person_id, by), '가')} {name} 대신 적었어요 · {said}"
    else:
        body = f"{josa(name, '가')} {said}{did}"
    # S5n(B4 v4.5) 둘째 줄: '14:20 · 아이 폰에서'
    when = hm(record.get("started_at") or record.get("created_at"), _zone(db, person_id))
    where = FROM.get(str(record.get("entered_via") or ""))
    body += f"\n{when} · {where}" if where else f"\n{when}"
    for guardian, _ in receivers(db, person_id, "risk_card"):
        if guardian == by:  # 적은 사람에게는 다시 알리지 않는다
            continue
        if _post(db, person_id, f"alert:risk:{record['id']}:{guardian}", body, actor_device):
            notify.add(guardian)
    return notify


def _quiet_now(db: Session, dev: Device) -> bool:
    """이 폰의 조용한 시간인가(아이폰 푸시만 쓴다. 안드로이드는 폰이 정한다)"""
    s = TABLES["device_setting"]
    with bypass(db):
        row = db.execute(
            sa.select(s.c.quiet_start, s.c.quiet_end).where(s.c.device_id == str(dev.id), s.c.deleted_at.is_(None))
        ).first()
    if row is None:
        return False
    now = rows.now().astimezone(_zone(db, str(dev.person_id))).time()
    start, end = row
    return start <= now < end if start <= end else now >= start or now < end


def ping(db: Session, guardians: set[str]) -> int:
    """받을 보호자 폰들에 '소식 있음' 신호. 설정이 없으면 0"""
    send = push.sender()
    if not send or not guardians:
        return 0
    sent = 0
    for dev in db.query(Device).filter(
        Device.person_id.in_(guardians), Device.push_token.is_not(None), Device.revoked_at.is_(None)
    ):
        try:
            keys = crypto.keys_for(db, str(dev.person_id), create=False)
            token = crypto.decrypt(keys, "device", "push_token", str(dev.id), bytes(dev.push_token or b""))
        except Exception:  # noqa: BLE001, S112 — 키가 없으면(파기됨) 보내지 않는다
            continue
        ok = push.news(send, token, _quiet_now(db, dev))
        sent += 1 if ok else 0
        _logged(db, str(dev.id), str(dev.person_id), ok, push.reason_of(send))
    return sent


def phones_of(db: Session, people: set[str], skip_device: str | None = None) -> list[tuple[str, str]]:
    """이 사람들 폰의 (기기, 푸시 주소). 지우기는 폰을 먼저 풀고 주소를 비우므로 그 전에 모아 둔다"""
    out = []
    for dev in db.query(Device).filter(
        Device.person_id.in_(people), Device.push_token.is_not(None), Device.revoked_at.is_(None)
    ):
        if str(dev.id) == skip_device:
            continue
        try:
            keys = crypto.keys_for(db, str(dev.person_id), create=False)
            token = crypto.decrypt(keys, "device", "push_token", str(dev.id), bytes(dev.push_token or b""))
        except Exception:  # noqa: BLE001, S112 — 키가 없으면(파기됨) 보내지 않는다
            continue
        out.append((str(dev.id), token))
    return out


def signal(db: Session, phones: list[tuple[str, str]]) -> int:
    """모아 둔 폰들에 '받아 가라' 신호(내용 없음). 지운 뒤 커밋하고 부른다"""
    send = push.sender()
    if not send:
        return 0
    sent = 0
    for device_id, token in phones:
        ok = bool(send(token))
        sent += 1 if ok else 0
        history.push_logged(db, device_id, "sync", ok, push.reason_of(send) or ("ok" if ok else "fail"))
    return sent


def ping_closed(db: Session, closed: dict[str, list[str]], skip_device: str) -> int:
    """⑧(A3, 와이어프레임 F1-2): 보호자가 대신 적어 닫은 물음 · 보낸 응원(D-1226-10)을 그 사람 폰에 바로 알린다.

    신호에는 내용이 없고(토큰만) 폰은 받으면 동기화한다. 결과는 push_log(kind=sync)와 사건 단계 'push_patient'.
    """
    send = push.sender()
    if not send or not closed:
        return 0
    sent = 0
    for dev in db.query(Device).filter(
        Device.person_id.in_(list(closed)),
        Device.push_token.is_not(None),
        Device.revoked_at.is_(None),
        Device.id != skip_device,
    ):
        try:
            keys = crypto.keys_for(db, str(dev.person_id), create=False)
            token = crypto.decrypt(keys, "device", "push_token", str(dev.id), bytes(dev.push_token or b""))
        except Exception:  # noqa: BLE001, S112 — 키가 없으면(파기됨) 보내지 않는다
            continue
        ok = bool(send(token))
        sent += 1 if ok else 0
        events = closed.get(str(dev.person_id), [])
        try:
            with db.begin_nested():
                row = history.push_logged(
                    db,
                    str(dev.id),
                    "sync",
                    ok,
                    push.reason_of(send) or ("ok" if ok else "fail"),
                    events[0] if events else None,
                )
                for ev in events:
                    history.trace(db, ev, "push_patient", device_id=str(dev.id), ok=ok, ref=f"push_log {row.id[:8]}")
        except Exception:  # noqa: BLE001 — 이력이 실패해도 신호는 이미 갔다
            history.log.warning("push_log 남기기 실패")
    return sent


def _logged(db: Session, device_id: str, guardian: str, ok: bool, reason: str | None) -> None:
    """A1: 푸시 결과를 push_log에, 이 보호자에게 알린 사건이 있으면 사건 단계 '보호자 폰 FCM 접수'로 잇는다"""
    try:
        with db.begin_nested():
            events = history.pending_for(guardian)
            row = history.push_logged(
                db, device_id, "sync", ok, reason or ("ok" if ok else "fail"), events[0] if events else None
            )
            for ev in events:
                history.trace(db, ev, "push_guardian", device_id=device_id, ok=ok, ref=f"push_log {row.id[:8]}")
    except Exception:  # noqa: BLE001 — 이력이 실패해도 알림은 이미 갔다
        history.log.warning("push_log 남기기 실패")


def backfill(db: Session, system_device: str) -> int:
    """이어진 보호자에게 없는 알림 종류 줄을 기본값으로 채운다(초대로 들어온 보호자 12/5 고침 전,
    0050 '매번'(on_time) 줄이 생기기 전에 이은 보호자). 지운 줄(그만 보기 등)은 되살리지 않는다. 채운 줄 수"""
    from .people import ALERT_DEFAULTS

    cl, ap = TABLES["care_link"], TABLES["alert_pref"]
    made = 0
    for kind, on in ALERT_DEFAULTS:
        missing = db.execute(
            sa.select(cl.c.person_id, cl.c.guardian_id).where(
                cl.c.deleted_at.is_(None),
                cl.c.guardian_id != cl.c.person_id,
                ~sa.exists().where(
                    ap.c.person_id == cl.c.person_id, ap.c.receiver_id == cl.c.guardian_id, ap.c.kind == kind
                ),
            )
        ).all()
        for person_id, guardian_id in missing:
            rows.insert(
                db,
                "alert_pref",
                {
                    "id": str(uuid.uuid4()),
                    "person_id": str(person_id),
                    "receiver_id": str(guardian_id),
                    "kind": kind,
                    "enabled": on,
                },
                actor_person=str(guardian_id),
                actor_device=system_device,
            )
            made += 1
    return made


def tick(db: Session, now: datetime | None = None) -> dict:
    """서버 자신의 일이라 RLS를 건너뛴다. 커밋하면 연결이 풀로 돌아가 설정이 지워지므로 한 트랜잭션 안에서 끝낸다"""
    now = now or datetime.now(UTC)
    with bypass(db):
        dev = system_device(db)
        backfill(db, dev)
        backfill_guardian_names(db, dev)
        notify = no_record(db, now, dev)
        notify |= on_time(db, now, dev)
        # K-03 보호자 '진료 전날' · '약 끝나기 전'(GM8 줄이 실제로 가게)
        notify |= visit_eve(db, now, dev)
        notify |= end_soon(db, now, dev)
        from . import guardian  # guardian이 alerts를 쓴다(순환 피하기)

        sc03 = guardian.two_days_missing(db, now, dev)
        summary = guardian.daily_summary(db, now, dev)
        sc13 = guardian.invite_unopened(db, now, dev)
        pushed = ping(db, notify | summary)
    db.commit()
    return {"no_record": len(notify), "sc03": sc03, "summary": len(summary), "sc13": sc13, "pushed": pushed}


def backfill_guardian_names(db: Session, system_device: str, person_id: str | None = None) -> int:
    """F4: 부르는 말 칸이 생기기 전에 이은 챙김 관계에 보호자 부르는 말을 채운다(아이 폰 '엄마에게 알렸어요').
    person_id를 주면 그 사람의 관계만(아이 폰을 이을 때 바로 — 보호자 이름을 아이를 만든 뒤에 적은 경우)"""
    cl = TABLES["care_link"]
    q = sa.select(cl).where(cl.c.deleted_at.is_(None), cl.c.guardian_name.is_(None))
    if person_id:
        q = q.where(cl.c.person_id == person_id)
    todo = db.execute(q).all()
    for r in todo:
        name = _name(db, str(r.guardian_id))
        if name:
            rows.update(
                db,
                "care_link",
                str(r.id),
                {"guardian_name": name},
                version=r.version,
                actor_person=str(r.guardian_id),
                actor_device=system_device,
                person_id=str(r.person_id),
            )
    return len(todo)


def system_device(db: Session) -> str:
    """서버가 쓴 줄의 updated_device. 고정 UUID의 '서버' 기기 한 줄"""
    sid = "00000000-0000-4000-8000-000000000001"
    if db.get(Device, sid) is None:
        db.add(Device(id=sid, token_hash="server-" + "0" * 57, app_version="server"))
        db.flush()
    return sid
