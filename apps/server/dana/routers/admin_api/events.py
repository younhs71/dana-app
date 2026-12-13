"""실행 이력: 사건 한 건 따라가기(SRV-ADM-04 · 화면 F1-2).

사건 ID = 물음 subject_key(예: dose:<회차 id>). 서버 단계(event_trace · push_log · device.last_pull_*)를
시간순으로 잇고,
수집하지 않는 폰 단계는 '미확인'으로 둔다(폰 단계 보고는 P1). 기록 내용(이름 · 약 · 증상)은 내보내지 않는다.
열람은 감사에 남는다(무엇을 봤는지가 아니라 '사건 열람 · 기록 내용 열람 없음').
"""

import uuid
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ... import errors, history, rows
from ...access import bypass
from ...db import get_db
from ...models import Device, EventTrace, PushLog
from ...schema import TABLES
from .auth import Admin, current_admin, record
from .status import unsynced_closes

router = APIRouter()
SEOUL = ZoneInfo("Asia/Seoul")
SLOT_WORD = {
    "before_breakfast": "아침 식전",
    "morning": "아침",
    "lunch": "점심",
    "dinner": "저녁",
    "bedtime": "자기 전",
}
STATUS_WORD = {"taken": "먹었어요", "not_taken": "안 먹었어요"}
FROM_WORD = {"status": "상태판 정합성 점검", "household": "가구 연결 상태", "history": "실행 이력"}


def event_alias(event_id: str) -> str:
    kind, _, ident = event_id.partition(":")
    if kind == "studio":  # studio:{코드}:{가구}:{짧은 id} — A2 시험 가구 실행
        code, _, rest = ident.partition(":")
        return f"studio:{code}·{rest.split(':')[0]}"
    letter = {"dose": "O", "prn": "R", "night": "N"}.get(kind, "E")
    return f"{kind}:{history.short(letter, ident, 4)}"


def _hm(t: datetime | None) -> str:
    t = history.aware(t)
    return t.astimezone(SEOUL).strftime("%H:%M") if t else "—"


def _seq_of(ref: str | None) -> int | None:
    if not ref or "seq " not in ref:
        return None
    try:
        return int(ref.rsplit("seq ", 1)[1].split()[0])
    except ValueError:
        return None


def _is_uuid(v: str) -> bool:
    try:
        uuid.UUID(v)
    except ValueError:
        return False
    return True


def build(db: Session, event_id: str, at: datetime) -> dict:
    kind, _, ident = event_id.partition(":")
    traces = list(db.scalars(sa.select(EventTrace).where(EventTrace.event_id == event_id).order_by(EventTrace.at)))
    pushes = {p.id[:8]: p for p in db.scalars(sa.select(PushLog).where(PushLog.event_id == event_id))}
    occ = rows.get(db, "dose_occurrence", ident) if kind == "dose" and _is_uuid(ident) else None
    cm = TABLES["chat_message"]
    person = str(occ.person_id) if occ is not None else None
    if person is None:
        person = db.execute(sa.select(cm.c.person_id).where(cm.c.subject_key == event_id).limit(1)).scalar()
        person = str(person) if person else None
    if person is None and not traces:
        raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)

    steps: list[dict] = []
    planned = history.aware(occ.planned_at) if occ is not None else None
    slot = None
    if occ is not None:
        sched = TABLES["dose_schedule"]
        slot = db.execute(sa.select(sched.c.slot).where(sched.c.id == occ.schedule_id)).scalar()
        steps.append(
            {
                "at": planned,
                "title": "회차 예정 생성",
                "sub": f"서버 · dose_occurrence · 예정 {_hm(planned)}",
                "state": "ok",
                "side": "server",
            }
        )
        steps.append(
            {
                "at": planned,
                "title": "환자 폰 잠금 화면 알람(K2L)",
                "sub": "폰 · 알람 울림 보고 없음 (파일럿 전 event_trace)",
                "state": "unknown",
                "side": "phone",
            }
        )

    patients = (
        list(db.scalars(sa.select(Device).where(Device.person_id == person, Device.revoked_at.is_(None))))
        if person
        else []
    )
    closed_seq, closed_at, by_guardian, alerted = None, None, False, False
    for t in traces:
        dalias = history.short("D", t.device_id, 2) if t.device_id else ""
        if t.step == "guardian_alert":
            alerted = True
            late = t.late_min if t.late_min is not None else 0
            title = f"tick: 기록 없음 → 보호자 알림 S7 · 예정보다 늦게 알림 {late}분"
            steps.append(
                {
                    "at": t.at,
                    "title": title,
                    "note": "D1: tick 20분마다, 최대 20분 늦을 수 있음",
                    "sub": f"서버 · {t.ref or 'job_run'}",
                    "state": "ok",
                    "side": "server",
                }
            )
        elif t.step in ("push_guardian", "push_patient", "resync"):
            p = pushes.get((t.ref or "")[-8:])
            who = "보호자 폰" if t.step == "push_guardian" else "환자 폰"
            title = (
                f"FCM 접수 → {who} {dalias}"
                if t.step == "push_guardian"
                else f"FCM {'재신호' if t.step == 'resync' else '동기화 신호'} → {dalias}"
            )
            reason = (p.reason if p else None) or ("ok" if t.result == "ok" else "fail")
            steps.append(
                {
                    "at": t.at,
                    "title": title,
                    "sub": f"서버 · push_log {reason} (접수까지만 보임)",
                    "state": "ok" if t.result == "ok" else "break",
                    "side": "server",
                }
            )
        elif t.step == "studio_sent":  # A2 대화 스튜디오: 시험 가구에 실제로 보냄(운영자)
            steps.append(
                {
                    "at": t.at,
                    "title": "대화 스튜디오 시험 물음 보냄(운영자)",
                    "sub": f"서버 · chat_message {t.ref or ''}",
                    "state": "ok",
                    "side": "server",
                }
            )
            if closed_seq is None and t.ref and "seq " in t.ref:
                closed_seq, closed_at = _seq_of(t.ref), t.at  # 아직 안 닫혔으면 '보낸 순번을 받아 갔나'로 본다
        elif t.step == "record_saved":
            by_guardian = "entered_via=guardian" in (t.ref or "")
            word = STATUS_WORD.get(occ.status, "") if occ is not None else ""
            if by_guardian:
                word = {"먹었어요": "먹였어요"}.get(word, word)
            title = ("보호자 대신 적기 저장" if by_guardian else "기록 저장") + (f" ({word})" if word else "")
            steps.append({"at": t.at, "title": title, "sub": f"서버 · {t.ref}", "state": "ok", "side": "server"})
        elif t.step == "question_closed":
            closed_seq, closed_at = _seq_of(t.ref), t.at
            silent = "closed_silent" in (t.ref or "")
            title = "환자 쪽 열린 물음 조용히 닫음 + SC10 한 줄" if silent else "열린 물음 답으로 닫힘"
            steps.append(
                {
                    "at": t.at,
                    "title": title,
                    "sub": f"서버 · after_write · chat_message {t.ref}",
                    "state": "ok",
                    "side": "server",
                }
            )

    # 폰이 받아 갔나: 닫힌 순번을 그 사람 폰이 받아 갔는지(받아 간 순번 · 때로 판단)
    for dev in patients:
        alias = history.short("D", dev.id, 2)
        role = "환자 폰" if dev.role == "patient_phone" else "폰"
        last = int(dev.last_pull_seq) if dev.last_pull_seq is not None else None
        if closed_seq is None:
            if dev.last_pull_at is not None:
                steps.append(
                    {
                        "at": history.aware(dev.last_pull_at),
                        "title": f"{role}({alias})이 마지막으로 받아 감",
                        "sub": f"서버 · last_pull_seq {last}",
                        "state": "ok",
                        "side": "server",
                    }
                )
            continue
        if last is not None and last >= closed_seq:
            steps.append(
                {
                    "at": history.aware(dev.last_pull_at),
                    "title": f"{role}({alias})이 seq {closed_seq}을 받아 감",
                    "sub": f"서버 · last_pull_seq {last}",
                    "state": "ok",
                    "side": "server",
                }
            )
        else:
            steps.append(
                {
                    "at": None,
                    "after": history.aware(closed_at),
                    "title": f"{role}({alias})이 seq {closed_seq}을 받아 감",
                    "sub": f"서버 · {_hm(at)} 현재 last_pull_seq {last if last is not None else '없음'}에 멈춤",
                    "state": "break",
                    "side": "server",
                    "device_id": str(dev.id),
                }
            )

    def key(s: dict) -> tuple:
        t = history.aware(s.get("at")) or history.aware(s.get("after")) or at
        return (t, 1 if s.get("at") is None else 0)

    steps.sort(key=key)
    counts = {k: sum(1 for s in steps if s["state"] == k) for k in ("ok", "break", "unknown")}
    broken = next((s for s in steps if s["state"] == "break"), None)
    judgement, causes = _judge(db, person, steps, broken)
    target_device = (broken or {}).get("device_id") or (str(patients[0].id) if patients else None)
    when = planned or (history.aware(traces[0].at) if traces else None) or at
    local = when.astimezone(SEOUL)
    scenario = " → ".join(x for x in ("S7" if alerted else "", "SC10" if by_guardian else "") if x)
    return {
        "event_id": event_id,
        "alias": event_alias(event_id),
        "household": history.household(db, person) if person else None,
        "date": f"{local.month}/{local.day}",
        "slot_word": SLOT_WORD.get(slot or "", ""),
        "person": history.short("P", person, 3) if person else None,
        "scenario": scenario or None,
        "counts": counts,
        "steps": [
            {k: (history.as_iso(v) if k == "at" else v) for k, v in s.items() if k not in ("after", "device_id")}
            for s in steps
        ],
        "judgement": judgement,
        "causes": causes,
        "device_id": target_device,
        "device": history.short("D", target_device, 2) if target_device else None,
    }


def _judge(db: Session, person: str | None, steps: list[dict], broken: dict | None) -> tuple[str, list[str]]:
    if broken is None:
        return "서버 처리에서 끊긴 곳이 없어요.", []
    n = steps.index(broken) + 1
    text = f"서버 처리(①~{_circled(n - 1)})는 정상이에요. {_circled(n)} {broken['title']}에서 끊겼어요."
    causes = ["FCM은 접수됐지만 폰이 깨지 않음: 배터리 제한"]
    st = TABLES["scenario_state"]
    sc12 = (
        db.execute(sa.select(st.c.last_sent_at).where(st.c.person_id == person, st.c.scenario_code == "SC12")).scalar()
        if person
        else None
    )
    if sc12 is not None:
        d = (history.aware(sc12) or datetime.now(UTC)).astimezone(SEOUL)
        causes[0] += f". 이 사람에게 SC12 카드가 {d.month}/{d.day}에 나갔어요"
    causes += ["폰 인터넷 끊김 (확인할 데이터 없음)", "설계 빈틈: 예약 알람이 울리기 전에 서버를 확인하지 않음"]
    return text, causes


def _circled(n: int) -> str:
    return chr(0x2460 + n - 1) if 1 <= n <= 20 else str(n)


@router.get("/history")
def overview(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """실행 이력 첫 화면(희성님 12/13 개선 ①·②): 최근 7일 사건 목록(끊김 먼저) ·
    작업 실행 · 푸시 실패 · 서버 오류(시간별)"""
    from ...models import ErrorTally, JobRun

    at = datetime.now(UTC)
    week = at - timedelta(days=7)
    day = at - timedelta(hours=24)
    with bypass(db):
        broken = {c["event_id"] for c in unsynced_closes(db, at)}
        agg = db.execute(
            sa.select(EventTrace.event_id, sa.func.min(EventTrace.at), sa.func.max(EventTrace.at), sa.func.count())
            .where(EventTrace.at >= week)
            .group_by(EventTrace.event_id)
        ).all()
        cm = TABLES["chat_message"]
        events = []
        for eid, first, last, n in agg:
            pid = db.execute(sa.select(cm.c.person_id).where(cm.c.subject_key == eid).limit(1)).scalar()
            events.append(
                {
                    "event_id": eid,
                    "alias": event_alias(eid),
                    "household": history.household(db, str(pid)) if pid else None,
                    "first_at": history.as_iso(first),
                    "last_at": history.as_iso(last),
                    "steps": int(n),
                    "broken": eid in broken,
                }
            )
        events.sort(key=lambda e: e["last_at"] or "", reverse=True)  # 최근 먼저(ISO 글자 순 = 시각 순)
        events.sort(key=lambda e: not e["broken"])  # 끊긴 것을 맨 위로(안정 정렬)
        jobs = [
            {
                "id": r.id,
                "job": r.job,
                "source": r.source,
                "started_at": history.as_iso(r.started_at),
                "result": r.result,
                "error": r.error_code,
                "run_by": r.run_by,
                "summary": history.job_summary(r) if r.job == "tick" else {},
            }
            for r in db.scalars(
                sa.select(JobRun).where(JobRun.job.in_(("tick", "drugs"))).order_by(JobRun.started_at.desc()).limit(20)
            )
        ]
        pushes = [
            {
                "at": history.as_iso(p.at),
                "device": history.short("D", p.device_id, 2),
                "kind": p.kind,
                "reason": p.reason,
                "event": event_alias(p.event_id) if p.event_id else None,
            }
            for p in db.scalars(
                sa.select(PushLog).where(PushLog.at >= day, PushLog.ok.is_(False)).order_by(PushLog.at.desc()).limit(50)
            )
        ]
        errs = [
            {"hour": history.as_iso(e.hour), "code": e.code, "route": e.route, "count": e.count}
            for e in db.scalars(
                sa.select(ErrorTally)
                .where(ErrorTally.hour >= day, ErrorTally.code.like("5%"))
                .order_by(ErrorTally.hour.desc())
                .limit(50)
            )
        ]
        db.commit()
    return {"now": history.as_iso(at), "events": events[:50], "jobs": jobs, "push_failures": pushes, "errors": errs}


@router.get("/events/{event_id}")
def event(
    event_id: str,
    src: str = Query("history", alias="from", pattern="^(status|household|history)$"),
    admin: Admin = Depends(current_admin),
    db: Session = Depends(get_db),
) -> dict:
    if ":" not in event_id or len(event_id) > 80:
        raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
    at = datetime.now(UTC)
    with bypass(db):
        out = build(db, event_id, at)
    record(db, admin, action="event_view", target=out["alias"], reason=FROM_WORD[src], ok=True)
    db.commit()
    return out
