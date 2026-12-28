"""동기화(아키텍처 6장 · 데이터모델 1·8장).

보내기(push): 폰이 바꾼 줄을 한 줄씩 받는다. 줄마다 결과(ok·conflict·forbidden·invalid)를 돌려주고,
한 줄의 실패가 다른 줄을 막지 않는다(줄마다 SAVEPOINT).
- 새 줄: id로 넣는다. 같은 id·같은 회차(일정+날)가 이미 있으면 conflict + 서버 줄 → '먼저 온 것이 이김'.
- 고침·지움: base_version이 서버 version과 같을 때만. 다르면 conflict(409 성격) + 서버 줄.
받기(pull): seq > since 인 줄을 seq 순서로. 지운 줄(deleted_at)도 보낸다.
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import access, alerts, guardian, history, knobs, rows
from . import schema_spec as spec
from .access import CHILD_IF_SHOWN, Actor
from .schema import INFO, SYNC_COUNTER, SYNC_TABLES, TABLES

MAX_PUSH = 500
# 같은 자리에 id가 하나로 정해진 줄(uuid5): 지운 뒤 다시 만들면 되살림(D-095)
REVIVE_DELETED = {"dose_exception"}
FUTURE_SLACK = timedelta(minutes=1)
_NS = uuid.UUID(spec.DOSE_NAMESPACE)

# 폰이 sync로 만들 수 없는 표(전용 API가 있거나 서버만 씀)
NO_CLIENT_INSERT = {"person", "care_link", "scenario_def"}
NO_CLIENT_UPDATE = {"care_link", "scenario_def", "med_change", *spec.INSERT_ONLY}
# 사람 줄에서 서버만 정하는 칸(사람 만들기 · 초대 받기 · 지우기 API). 폰이 보내면 그 칸만 버리고 나머지는 받는다
SERVER_ONLY_PERSON = ("phone_kind", "deleted_at")
FUTURE_COLUMNS = {
    ("dose_occurrence", "taken_at"),
    ("prn_dose", "taken_at"),
    ("symptom_record", "started_at"),
    ("visit_sheet_record", "added_at"),
    ("visit_sheet_question", "added_at"),
}
PAST_DATES = {("med_bundle", "received_date"), ("medication", "prescribed_date")}


def written_at(raw: dict) -> datetime:
    """말풍선 보낸 때(0048) · 아픈 곳 적은 때(0079): 폰의 created_at. 없거나 틀리거나 미래면 서버 시각."""
    now = rows.now()
    try:
        at = rows.to_db("chat_message", "created_at", "timestamptz", raw.get("created_at"))
    except rows.InvalidValueError:
        return now
    return at if at is not None and at <= now + FUTURE_SLACK else now


def occurrence_id(schedule_id: str, local_date: str) -> str:
    return str(uuid.uuid5(_NS, f"{schedule_id}:{local_date}"))


class Reject(Exception):  # noqa: N818
    def __init__(self, status: str, message: str = "") -> None:
        super().__init__(message)
        self.status = status
        self.message = message


# ── 검사 ─────────────────────────────────────────────────────────────────────


def _person(db: Session, pid: str) -> Any:
    p = TABLES["person"]
    return db.execute(sa.select(p).where(p.c.id == pid)).first()


def _today(db: Session, pid: str) -> date:
    row = _person(db, pid)
    tz = ZoneInfo(row.time_zone if row else "Asia/Seoul")
    return datetime.now(tz).date()


def consent_ok(db: Session, pid: str) -> bool:
    """같이 보기·민감정보 동의가 살아 있어야(14세 미만·14세 되는 해는 법정대리인까지) 건강 기록을 받는다.
    IT-R-139E: 국외 이전(②) 동의를 거두면(마지막 줄이 거둠) 새 기록도 받지 않는다 — 동의 문구 ② '동의하지 않으면
    서버에 저장하지 않고 이 폰에서만'. 국외 이전 줄이 아예 없는 옛 가입자는 거둔 적이 없으니 막지 않는다
    (실사용 보호)."""
    c = TABLES["consent"]
    latest: dict[str, bool] = {}
    for kind, granted in db.execute(
        sa.select(c.c.kind, c.c.granted).where(c.c.person_id == pid).order_by(c.c.at, c.c.seq)
    ):
        latest[kind] = granted
    need = {"share", "sensitive"}
    person = _person(db, pid)
    # DEC-019 ①(I-038): 태어난 해만 알므로 14세가 되는 해(생일 전이면 만 13세)도 법정대리인 확인
    if person is not None and person.birth_year and _today(db, pid).year - person.birth_year <= 14:
        need.add("legal_rep")
    if "overseas" in latest and not latest["overseas"]:
        return False
    return all(latest.get(k) for k in need)


def validate(db: Session, table: str, v: dict, pid: str) -> None:
    now = rows.now()
    for t, c in FUTURE_COLUMNS:
        if t == table and v.get(c) is not None and v[c] > now + FUTURE_SLACK:
            raise Reject("invalid", f"{table}.{c} 미래 시각")
    for t, c in PAST_DATES:
        if t == table and v.get(c) is not None and v[c] > _today(db, pid):
            raise Reject("invalid", f"{table}.{c} 미래 날짜")
    if table == "dose_schedule" and "slot" in v and (v.get("slot") is None) == (v.get("fixed_time") is None):
        raise Reject("invalid", "dose_schedule: slot과 fixed_time 중 하나만")
    if table == "med_pause_time" and "slot" in v and (v.get("slot") is None) == (v.get("fixed_time") is None):
        raise Reject("invalid", "med_pause_time: slot과 fixed_time 중 하나만")
    if table == "dose_occurrence" and v.get("status") == "taken" and v.get("taken_at") is None:
        raise Reject("invalid", "dose_occurrence.taken_at 필요")
    if table == "symptom_record" and ("severity" in v or "severity_word" in v):
        person = _person(db, pid)
        words = spec.SEVERITY_WORDS.get(person.severity_scale if person else "adult5", {})
        both_none = v.get("severity_word") is None and v.get("severity") is None  # 세기 모름(중요 증상 바로 S3)
        if not both_none and words.get(v.get("severity_word") or "") != v.get("severity"):
            raise Reject("invalid", "symptom_record: 세기와 고른 말이 척도에 맞지 않음")
    if table == "visit_sheet_record" and v.get("record_id"):
        # X9 ③: 다른 사람의 몸 기록을 이 사람 한 장에 넣지 못한다
        rec = rows.get(db, "symptom_record", v["record_id"])
        if rec is None or str(rec.person_id) != pid:
            raise Reject("invalid", "visit_sheet_record.record_id")
    if table == "visit_sheet_question" and "body" in v and not (v["body"] or b""):
        raise Reject("invalid", "visit_sheet_question.body 빈 글")


def derive(db: Session, table: str, v: dict, actor: Actor, *, new: bool) -> dict:
    """서버가 계산해 넣는 값."""
    out = dict(v)
    if new and "entered_by" in {c.name for c in INFO[table].cols}:
        out["entered_by"] = actor.person_id  # 폰 값을 믿지 않는다(R17)
    if table == "phrase" and new and out.get("kind") == "cheer":
        out["guardian_id"] = actor.person_id  # C-2(12/13 재결정): 응원 문구는 보호자마다 따로 — 주인은 쓴 사람
    if table == "dose_occurrence" and out.get("taken_at") is not None and out.get("planned_at") is not None:
        # '나중에 적음': 예정과 n시간 넘게 차이(설정 키 late_record_hours, 기본 2시간 · S3)
        late_after = timedelta(hours=knobs.value(db, "late_record_hours"))
        out["late_entry"] = abs(out["taken_at"] - out["planned_at"]) > late_after
    if table == "medication" and out.get("prescribed_date") and out.get("days_supply"):
        # D-083: 폰이 끝날을 함께 보내면(앞 약 끝난 다음 날부터 이어서 · 오래된 봉투는 오늘부터) 그 날을 쓴다
        computed = out["prescribed_date"] + timedelta(days=out["days_supply"] - 1)
        given = out.get("ends_date")
        # A-2(희성님 12/13 '나'): 그만 먹기 · 새 처방으로 바꾸기는 schedule_item.ends_date에 둔다.
        # medication.ends_date는 '약이 떨어지는 날'(계산값)로만 쓰므로 더 이른 날은 받지 않는다
        out["ends_date"] = given if given and given >= computed else computed
    if table == "symptom_record" and new and "place_id" in out:
        sp = TABLES["symptom_place"]
        src = db.execute(sa.select(sp).where(sp.c.id == out["place_id"])).first()
        if src is None:
            raise Reject("invalid", "symptom_record.place_id")
        out["place_name"] = rows.open_row(db, "symptom_place", src)["name"]  # 기록 당시 이름(R15)
    return out


# ── 뒤따르는 일 ───────────────────────────────────────────────────────────────


def _subject_keys(table: str, v: dict) -> list[str]:
    if table == "dose_occurrence" and v.get("status") in ("taken", "not_taken"):
        return [f"dose:{v['id']}"]
    if table in ("symptom_record", "no_symptom_day") and v.get("local_date"):
        return [f"night:{rows.to_json('date', v['local_date'])}"]
    if table == "prn_dose":
        return [f"prn:{v['id']}"]
    return []


def after_write(db: Session, actor: Actor, table: str, v: dict, pid: str) -> None:
    """답 = 기록(R20). 보호자가 대신 적으면 그 사람의 열린 물음을 조용히 닫고 한 줄 남김(R18)."""
    keys = _subject_keys(table, v)
    if not keys:
        return
    by_guardian = v.get("entered_via") == "guardian"
    cm = TABLES["chat_message"]
    opened = db.execute(
        sa.select(cm).where(cm.c.person_id == pid, cm.c.subject_key.in_(keys), cm.c.state == "open")
    ).all()
    for q in opened:
        rows.update(
            db,
            "chat_message",
            str(q.id),
            {"state": "closed_silent" if by_guardian else "answered", "answer_type": table, "answer_id": v["id"]},
            version=q.version,
            actor_person=actor.person_id,
            actor_device=actor.device_id,
            person_id=pid,
        )
    if opened:
        _traced(db, actor, table, v, keys, opened, by_guardian)
    if by_guardian and opened and pid != actor.person_id:
        actor.closed.setdefault(pid, []).extend(keys)
    if by_guardian and opened:
        rooms = TABLES["chat_room"]
        room = db.execute(sa.select(rooms.c.id).where(rooms.c.person_id == pid, rooms.c.kind == "yeonami")).scalar()
        if room:
            rows.insert(
                db,
                "chat_message",
                {
                    "id": str(uuid.uuid4()),
                    "person_id": pid,
                    "room_id": str(room),
                    "sender_kind": "system",
                    "sender_id": actor.person_id,
                    "kind": "recorded_line",
                    "body": "recorded_by_guardian",
                },
                actor_person=actor.person_id,
                actor_device=actor.device_id,
            )


def _traced(
    db: Session, actor: Actor, table: str, v: dict, keys: list[str], opened: Sequence[Any], by_guardian: bool
) -> None:
    """A1 사건 단계(서버): 기록 저장(누가 · 어디서 · 순번)과 열린 물음 닫힘(순번). 내용은 남기지 않는다"""
    try:
        saved = rows.get(db, table, v["id"])
        cm = TABLES["chat_message"]
        closed_seq = db.execute(
            sa.select(sa.func.max(cm.c.seq)).where(cm.c.id.in_([str(q.id) for q in opened]))
        ).scalar()
        via = v.get("entered_via") or "self"
        for key in keys:
            history.trace(
                db,
                key,
                "record_saved",
                device_id=actor.device_id,
                ref=f"entered_via={via} · seq {saved.seq if saved is not None else '?'}",
            )
            history.trace(
                db,
                key,
                "question_closed",
                device_id=actor.device_id,
                ref=f"{'closed_silent' if by_guardian else 'answered'} · seq {closed_seq}",
            )
    except Exception:  # noqa: BLE001 — 이력이 실패해도 기록은 그대로
        history.log.warning("event_trace 남기기 실패")


def _time_only(table: str, changes: dict, current: Any) -> bool:
    """적은 사람(entered_by)을 그대로 둘 고치기.
    I-031: '먹었어요' 회차의 먹은 시각만 고치면 결과는 그대로 — 처음 적은 사람(entered_by·entered_via)을 둔다.
    고친 사람은 updated_by에 남는다."""
    if table == "symptom_record":
        return True  # DEC-018 ①(I-035): 아픈 곳은 고쳐도 처음 적은 사람 유지, 고친 사람은 updated_by
    return table == "dose_occurrence" and current.status == "taken" and set(changes) <= {"taken_at"}


def _continues(db: Session, v: dict) -> bool:
    """새 일정이 같은 묶음의 앞 일정이 끝난 다음 날부터 이어지는지(일정 나누기 = 시각 바뀜)"""
    starts = v.get("starts_date")
    if not starts or not v.get("bundle_id"):
        return False
    t = TABLES["dose_schedule"]
    day_before = starts - timedelta(days=1) if isinstance(starts, date) else None
    if day_before is None:
        return False
    hit = db.execute(
        sa.select(t.c.id)
        .where(
            t.c.bundle_id == v["bundle_id"],
            t.c.ends_date == day_before,
            t.c.id != v.get("id"),
            t.c.deleted_at.is_(None),
        )
        .limit(1)
    ).first()
    return hit is not None


def _snapshot(db: Session, medication_id: str | None) -> dict:
    """B3 M11: 그때 한 번 양 · 하루 횟수(그 약이 든 지금 일정 수)를 이력 줄에 같이 남긴다"""
    if not medication_id:
        return {}
    med = rows.get(db, "medication", medication_id)
    if med is None:
        return {}
    t = TABLES["schedule_item"]
    n = db.execute(
        sa.select(sa.func.count())
        .select_from(t)
        .where(t.c.medication_id == medication_id, t.c.deleted_at.is_(None), t.c.ends_date.is_(None))
    ).scalar_one()
    return {"amount": med.amount, "per_day": n or None}


def _item_stopped(changes: dict, current: Any) -> bool:
    end = changes.get("ends_date")
    return bool(end) and (current.ends_date is None or end < current.ends_date)


def _med_stop_news(db: Session, actor: Actor, pid: str, medication_id: str) -> None:
    t, mc = TABLES["schedule_item"], TABLES["med_change"]
    open_left = db.execute(
        sa.select(sa.func.count())
        .select_from(t)
        .where(t.c.medication_id == medication_id, t.c.deleted_at.is_(None), t.c.ends_date.is_(None))
    ).scalar_one()
    if open_left:
        return
    today = _today(db, pid)
    dup = db.execute(
        sa.select(mc.c.id)
        .where(
            mc.c.medication_id == medication_id, mc.c.kind == "end", mc.c.on_date == today, mc.c.deleted_at.is_(None)
        )
        .limit(1)
    ).first()
    med = rows.get(db, "medication", medication_id)
    if dup is None and med is not None:
        med_change(db, actor, pid, "end", medication_id, str(med.bundle_id))


def med_change(
    db: Session, actor: Actor, pid: str, kind: str, medication_id: str | None, bundle_id: str | None
) -> None:
    rows.insert(
        db,
        "med_change",
        {
            "id": str(uuid.uuid4()),
            "person_id": pid,
            "on_date": _today(db, pid),
            "kind": kind,
            "medication_id": medication_id,
            "bundle_id": bundle_id,
            **_snapshot(db, medication_id),
        },
        actor_person=actor.person_id,
        actor_device=actor.device_id,
    )


# ── 보내기 ───────────────────────────────────────────────────────────────────


def _person_for(db: Session, table: str, v: dict, current: Any) -> str | None:
    if table == "device_setting":
        return None
    if current is not None:
        return str(rows.person_of(table, dict(current._mapping)))
    return rows.person_of(table, v)


def _own_alert(actor: Actor, v: dict, current: Any) -> bool:
    """고치는 알림 설정의 받는 사람이 나이고, 그 사람을 볼 수 있을 때(새 줄은 만들지 못한다: 기본값은 서버가 만든다)"""
    if current is None:
        return False
    receiver = str(current.receiver_id)
    keeps = v.get("receiver_id") in (None, receiver)
    return receiver == actor.person_id and keeps and actor.can_read(str(current.person_id))


def _own_face(actor: Actor, v: dict, current: Any, op: str) -> bool:
    """X7c 내 캐릭터: 보호자가 자기 관계 줄(guardian_id가 나)의 face 칸만 고칠 때(보기만 가족도 자기 얼굴은 고른다)"""
    if current is None or op == "delete":
        return False
    # R-03 OGM: 보호자가 자기 관계(엄마 · 아빠 …)도 고친다
    return str(current.guardian_id) == actor.person_id and set(v) - {"id"} <= {"face", "guardian_name"}


def _own_read(actor: Actor, v: dict, current: Any, pid: str | None) -> bool:
    """읽은 사람이 나이고 그 사람의 방을 볼 수 있을 때. 남의 읽음 줄은 고치지 못한다"""
    reader = str(current.reader_id) if current is not None else v.get("reader_id")
    keeps = v.get("reader_id") in (None, reader)
    return reader == actor.person_id and keeps and bool(pid) and actor.can_read(str(pid))


def _own_talk(actor: Actor, v: dict, current: Any, op: str, pid: str | None) -> bool:
    """대신 적기가 꺼진 보호자(보기만)도 하는 대화(설계 v4.3 역할 표: 응원 · 알림 받기, D-1226-28).

    새 줄은 내가 보내는 응원만, 있던 줄은 나에게 온 가족 알림(alert:…:<나>)을 '확인했어요'로 닫는 것만.
    """
    if op == "delete" or not pid or not actor.can_read(pid):
        return False
    if current is None:
        return (v.get("kind"), v.get("sender_kind"), v.get("sender_id")) == ("cheer", "guardian", actor.person_id)
    key = str(current.subject_key or "").split(":")
    mine = len(key) >= 4 and key[0] == "alert" and key[-1] == actor.person_id
    return mine and set(v) - {"id"} <= {"state"} and v.get("state") == "answered"


def _risk_seen(actor: Actor, row: dict, current: Any, pid: str | None) -> bool:
    """가족이 '많이 아파요' 알림에 '확인했어요'를 누른 순간인가"""
    asked = str(current.subject_key or "").startswith("alert:risk:")
    return asked and pid != actor.person_id and row.get("state") == "answered" and current.state != "answered"


def _worse(db: Session, actor: Actor, row: dict, current: Any, pid: str | None) -> bool:
    """본인이 오늘 적은 아픈 곳의 세기를 올렸는가(어르신 화면 E5 '고치기'). 이미 알린 기록은 다시 보내지 않는다"""
    if pid != actor.person_id or guardian.past_day(db, pid or "", row.get("local_date"), row.get("started_at")):
        return False
    return int(row.get("severity") or 0) > int(current.severity or 0)


# 아이 폰이 고치지 못하는 사람 설정 칸(보호자 F5에서만)
GUARDIAN_ONLY_SETTINGS = (
    "recheck_interval_min",
    "snooze_options",
    "child_show_settings",
    "child_lock_alarm",
    "child_free_text",
    "fullscreen_alarm",
    "body_ask",
    "text_size",
)


def child_extra(db: Session, table: str, v: dict, current: Any, pid: str) -> None:
    """아이 폰 K10(F-05, 희성님 12/12: 늘 열림): '보낼 말'(send)과 여남이 목소리만 고친다.

    보호자가 켜야 하던 조건(child_show_settings)은 없앴다. 응원 · 답장 문구와 다른 설정 칸은 보호자 폰에서만.
    """
    if table == "person_setting":
        if current is None:
            raise Reject("forbidden")
        if any(k in v and v[k] != getattr(current, k) for k in GUARDIAN_ONLY_SETTINGS):
            raise Reject("forbidden")
        return
    kind = current.kind if current is not None else v.get("kind")
    if kind != "send" or v.get("kind", kind) != "send":
        raise Reject("forbidden")


def _restore(db: Session, actor: Actor, change: dict) -> dict:
    """D-072 · D-076: 권한이 없어 거절한 줄은 폰이 되돌리게 — 있던 줄이면 서버 줄(볼 수 있을 때), 새 줄이면 missing"""
    try:
        table = change.get("table")
        rid = (change.get("row") or {}).get("id")
        if table not in SYNC_TABLES or not rid:
            return {}
        current = rows.get(db, table, rid)
        if current is None:
            return {"missing": True}
        pid = _person_for(db, table, {}, current)
        if pid and actor.can_read(str(pid)):
            return {"row": rows.open_row(db, table, current)}
    except Exception:  # noqa: BLE001 — 되돌리기 도움은 없어도 거절 결과는 그대로
        return {}
    return {}


def _left_guardian(db: Session, actor: Actor) -> bool:
    """챙기던 환자가 없어진 보호자 폰인가(G5e). 요청 안에서 한 번만 본다"""
    if actor.left is None:
        actor.left = access.PAIR_RULE and actor.person_id is not None and access.was_guardian(db, actor.person_id)
    return actor.left


def apply(db: Session, actor: Actor, change: dict, consent_cache: dict[str, bool]) -> dict:
    table, op, raw = change.get("table"), change.get("op", "upsert"), change.get("row") or {}
    if table not in SYNC_TABLES:
        raise Reject("invalid", "모르는 표")
    v = rows.parse_client_row(table, raw)
    row_id = v.get("id")
    if not row_id:
        raise Reject("invalid", "id 필요")
    if table == "person":
        for k in SERVER_ONLY_PERSON:
            v.pop(k, None)
    current = rows.get(db, table, row_id)
    pid = _person_for(db, table, v, current)
    # D-112: 서버에 없는 줄을 일부 칸만 고쳐 보낸 것(이 폰에서만 쓰는 사람 · 동의 전 기록) — 사람을 알 수 없다.
    # 거절하되 '되돌리기(missing)'는 주지 않는다(폰이 그 줄을 지우지 않게)
    if current is None and pid is None and table != "device_setting":
        raise Reject("forbidden", "not_on_server")

    if table == "device_setting":
        dev = str(current.device_id) if current is not None else v.get("device_id")
        if dev != actor.device_id:
            raise Reject("forbidden")
    elif table == "alert_pref" and _own_alert(actor, v, current):
        pass  # 받는 사람(보기만 가족 포함)은 자기 알림 설정을 고칠 수 있다(GM8)
    elif table == "room_read" and _own_read(actor, v, current, pid):
        pass  # 방 읽음(C7 안 읽은 수): 보기만 가족도 '내가 읽은 줄'은 쓴다
    elif table == "care_link" and _own_face(actor, v, current, op):
        pass  # X7c: 내 캐릭터(관계 줄의 face만)
    elif table == "chat_message" and _own_talk(actor, v, current, op, pid):
        pass  # F4 응원 · 나에게 온 소식 확인: 보기만 가족도 한다
    elif not actor.can_write(pid, table):
        raise Reject("forbidden")
    if table in spec.HEALTH and pid == actor.person_id and (actor.is_guardian or _left_guardian(db, actor)):
        # 설계 v4.1 R-01: 보호자 폰에는 보호자 본인의 환자 자리가 없다 — 본인 약 · 기록을 받지 않는다
        raise Reject("forbidden", "guardian_self")
    if table == "phrase" and current is not None and current.kind == "cheer":
        # C-2: 다른 보호자의 응원 문구는 고치거나 지우지 못한다 · 주인은 바꾸지 못한다
        if current.guardian_id is not None and str(current.guardian_id) != actor.person_id:
            raise Reject("forbidden")
        if "guardian_id" in v and v["guardian_id"] not in (None, str(current.guardian_id)):
            raise Reject("invalid", "phrase.guardian_id는 바꿀 수 없음")
        v.pop("guardian_id", None)
    if actor.is_child_phone and table in CHILD_IF_SHOWN:
        child_extra(db, table, v, current, pid or "")
    if current is None and "person_id" in v and pid != v["person_id"]:
        raise Reject("forbidden")
    if current is not None and "person_id" in v and str(current.person_id) != v["person_id"]:
        raise Reject("invalid", "person_id는 바꿀 수 없음")
    if pid and table in spec.HEALTH:
        if pid not in consent_cache:
            consent_cache[pid] = consent_ok(db, pid)
        if not consent_cache[pid]:
            raise Reject("consent_required")

    if current is None:
        if op == "delete":
            return {"status": "ok"}
        if table in NO_CLIENT_INSERT:
            raise Reject("forbidden")
        if table == "med_change" and v.get("kind") != "note":
            # B3 M11: 폰은 '바뀐 내용 더하기'(note)만, 나머지 이력은 서버가 남긴다
            raise Reject("forbidden")
        if table == "dose_occurrence":
            want = occurrence_id(str(v.get("schedule_id")), rows.to_json("date", v.get("local_date")))
            if row_id != want:
                raise Reject("invalid", "dose_occurrence.id = uuid5(일정, 날)")
        if table == "device_setting":
            v["device_id"] = actor.device_id
        validate(db, table, v, pid or "")
        v = derive(db, table, v, actor, new=True)
        if table == "chat_message":
            v["sent_at"] = written_at(raw)
        if table == "symptom_record":
            v["recorded_at"] = written_at(raw)
        try:
            with db.begin_nested():
                rows.insert(db, table, v, actor_person=actor.person_id, actor_device=actor.device_id)
        except IntegrityError:
            if table == "life_time":
                # 생활 시간이 기본값으로 돌아감(12/20 하늘이 폰): 서버가 사람을 만들 때 5칸을 만드는데, 폰이 그 줄을
                # 받기 전에 새 id로 저장하면 UNIQUE(person_id, slot)에 걸려 거절됐다 → 폰에만 남고 서버는 기본값 그대로,
                # 폰 사본을 비우는 새 APK에서 기본값으로 돌아감. 같은 칸 줄이 있으면 폰 값으로 그 줄을 고치고 돌려준다
                same = _life_time_same_slot(db, actor, v)
                if same is not None:
                    return {"status": "conflict", "row": same}
            # 같은 회차를 다른 폰이 먼저 적었거나(UNIQUE), 같은 id가 방금 들어왔다
            existing = _existing_for_conflict(db, table, v)
            if existing is None:
                raise Reject("invalid", "제약 조건") from None
            return {"status": "conflict", "row": rows.open_row(db, table, existing)}
        if table == "medication":
            med_change(db, actor, pid or "", "start", row_id, v.get("bundle_id"))
        if table == "dose_schedule" and _continues(db, v):
            # D-056: '이후 모두'로 일정을 나누면(앞 일정은 어제·오늘까지, 새 일정은 다음 날부터) 바뀐 이력에 '시각 바뀜'
            med_change(db, actor, pid or "", "time", None, str(v.get("bundle_id")))
        after_write(db, actor, table, v, pid or "")
        # 지난 날 것을 나중에 적은 아픔은 '많이 아파요'를 보내지 않는다(v4.91)
        if table == "symptom_record" and not guardian.past_day(db, pid or "", v.get("local_date"), v.get("started_at")):
            actor.notify |= alerts.risk(db, pid or "", v, actor.device_id)
        if table == "dose_occurrence":
            actor.notify |= guardian.taken_news(db, pid or "", v, actor.device_id)
        if table == "chat_message" and v.get("kind") == "cheer" and pid and pid != actor.person_id:
            actor.closed.setdefault(pid, [])  # F4 '폰에 말풍선과 소리로 가요'(D-1226-10): 닫힌 환자 폰도 바로 받아 오게
        return {"status": "ok", "version": 1}

    base = change.get("base_version")
    if table in REVIVE_DELETED and op != "delete" and base is None and current.deleted_at is not None:
        # D-095: 고정 id 줄(회차 · 약마다 하나)은 폰이 지운 뒤(폰에서는 줄이 사라짐) 다시 만들면 base 없이 온다 —
        # 지운 채 남은 서버 줄을 되살린다(충돌로 돌려보내면 폰에 '지운 줄'이 다시 내려와 조용히 사라짐)
        base = current.version
        v = {**v, "deleted_at": None}
    own_face = table == "care_link" and _own_face(actor, v, current, op)
    if (table in NO_CLIENT_UPDATE and not own_face) or (table == "person" and op == "delete"):
        raise Reject("forbidden")
    if base != current.version:
        return {"status": "conflict", "row": rows.open_row(db, table, current)}
    if op == "delete":
        changes: dict = {"deleted_at": rows.now()}
    else:
        changes = {k: x for k, x in v.items() if k != "id"}
        if "entered_by" in {c.name for c in INFO[table].cols} and not _time_only(table, changes, current):
            changes["entered_by"] = actor.person_id  # 결과를 바꾼 사람이 '누가'(R17), 폰 값은 믿지 않는다
        old = {k: rows._aware(x) if isinstance(x, datetime) else x for k, x in current._mapping.items()}
        merged = {**old, **changes}
        validate(db, table, merged, pid or "")
        changes = {
            k: x
            for k, x in derive(db, table, merged, actor, new=False).items()
            if k in changes or k in ("late_entry", "ends_date")
        }
    n = rows.update(
        db,
        table,
        row_id,
        changes,
        version=current.version,
        actor_person=actor.person_id,
        actor_device=actor.device_id,
        person_id=pid,
    )
    if n == 0:
        latest = rows.get(db, table, row_id)
        return {"status": "conflict", "row": rows.open_row(db, table, latest)}
    if table == "medication":
        if op == "delete":
            med_change(db, actor, pid or "", "end", row_id, str(current.bundle_id))
        elif "amount" in changes and changes["amount"] != current.amount:
            med_change(db, actor, pid or "", "dose", row_id, str(current.bundle_id))
    if table == "schedule_item" and op != "delete" and _item_stopped(changes, current):
        # A-2: 약 하나만 그만 먹기(M9 · MN33) — 그 약의 일정 줄이 모두 끝나면 바뀐 이력 '그만 먹음' 한 번
        _med_stop_news(db, actor, pid or "", str(current.medication_id))
    if table == "med_bundle" and changes.get("status") == "ended" and current.status != "ended":
        # I-041: 묶음을 그만 먹으면 바뀐 이력에 '그만 먹음'(보여 줄 한 장에 그만 먹은 날 줄)
        med_change(db, actor, pid or "", "end", None, row_id)
    if table == "dose_schedule" and op != "delete":
        # I-019: 시각을 바꾸면(생활 시간 칸 ↔ 직접 시각, 직접 시각 바꿈) 바뀐 이력에 남긴다
        moved = any(k in changes and changes[k] != getattr(current, k) for k in ("slot", "fixed_time"))
        if moved:
            med_change(db, actor, pid or "", "time", None, str(current.bundle_id))
    if op != "delete":
        merged_row = {**dict(current._mapping), **changes, "id": row_id}
        after_write(db, actor, table, merged_row, pid or "")
        if table == "dose_occurrence" and current.status != "taken":
            actor.notify |= guardian.taken_news(db, pid or "", merged_row, actor.device_id)
        if (
            table == "symptom_record"
            and _worse(db, actor, merged_row, current, pid)
            and alerts.elder_screen(db, pid or "")
        ):
            actor.notify |= alerts.risk(db, pid or "", merged_row, actor.device_id)
        if (
            table == "chat_message"
            and _risk_seen(actor, merged_row, current, pid)
            and alerts.elder_screen(db, pid or "")
        ):
            actor.closed.setdefault(pid or "", [])  # E5m '딸이 확인했어요'가 어르신 폰에 바로 보이게
    return {"status": "ok", "version": current.version + 1}


def _life_time_same_slot(db: Session, actor: Actor, v: dict) -> dict | None:
    """같은 사람 · 같은 칸의 생활 시간 줄을 폰이 보낸 시각으로 고치고, 고친 서버 줄을 돌려준다"""
    t = TABLES["life_time"]
    cur = db.execute(sa.select(t).where(t.c.person_id == v["person_id"], t.c.slot == v.get("slot"))).first()
    if cur is None:
        return None
    # 실사용 데이터 보호(12/20): 서버가 만든 기본 줄(판 1)이나 이 폰이 고친 줄만 폰 값으로 고친다.
    # 다른 폰·사람이 이미 고친 서버 값은 건드리지 않고 서버 줄을 그대로 돌려준다(폰이 서버 값으로 맞춤)
    mine = cur.version == 1 or getattr(cur, "updated_device", None) == actor.device_id
    changes = {k: v[k] for k in ("at_time", "weekend_time", "deleted_at") if k in v}
    if changes and mine:
        rows.update(
            db,
            "life_time",
            str(cur.id),
            changes,
            version=cur.version,
            actor_person=actor.person_id,
            actor_device=actor.device_id,
            person_id=str(v["person_id"]),
        )
    return rows.open_row(db, "life_time", rows.get(db, "life_time", str(cur.id)))


def _existing_for_conflict(db: Session, table: str, v: dict) -> Any:
    found = rows.get(db, table, v["id"])
    if found is not None:
        return found
    if table == "dose_occurrence":
        t = TABLES[table]
        return db.execute(
            sa.select(t).where(t.c.schedule_id == v["schedule_id"], t.c.local_date == v["local_date"])
        ).first()
    return None


def push(db: Session, actor: Actor, changes: list[dict]) -> list[dict]:
    results = []
    consent_cache: dict[str, bool] = {}
    for ch in changes:
        rid = (ch.get("row") or {}).get("id")
        try:
            with db.begin_nested():
                res = apply(db, actor, ch, consent_cache)
            if ch.get("table") == "consent":
                consent_cache.clear()  # 같은 묶음 안에서 동의를 거두거나 다시 하면 뒤 줄은 새 동의로 본다
        except Reject as r:
            res = {"status": r.status, **({"message": r.message} if r.message else {})}
            if r.status == "forbidden" and not r.message:
                res.update(_restore(db, actor, ch))
        except rows.InvalidValueError as e:
            res = {"status": "invalid", "message": str(e)}
        if res.get("status") == "consent_required":
            res = {"status": "forbidden", "message": "consent_required"}
        results.append({"table": ch.get("table"), "id": rid, **res})
    db.commit()
    if actor.notify:
        alerts.ping(db, actor.notify)
        db.commit()  # push_log(A1)
    if actor.closed:
        alerts.ping_closed(db, actor.closed, actor.device_id)
        db.commit()
    return results


# ── 받기 ─────────────────────────────────────────────────────────────────────


def _visible(table: str, actor: Actor) -> sa.ColumnElement[bool]:
    t = TABLES[table]
    ids = list(actor.allowed)
    if table == "person":
        # R-03: 환자 폰도 이어진 보호자 사람 줄(이름)을 받는다 — X3 '엄마(서연)'
        cl = TABLES["care_link"]
        guardians = sa.select(cl.c.guardian_id).where(cl.c.person_id.in_(ids), cl.c.deleted_at.is_(None))
        return sa.or_(t.c.id.in_(ids), t.c.id.in_(guardians))
    if table == "care_link":
        return sa.or_(t.c.person_id.in_(ids), t.c.guardian_id == actor.person_id)
    if table == "device_setting":
        return t.c.device_id == actor.device_id
    if table == "scenario_def":
        return sa.true()
    if table == "chat_message":
        # '확인하면 연결돼요'(invite:ack)는 초대한 쪽이 볼 말 — 수락한 그 폰에는 내리지 않는다(D-1226-12)
        own_ack = sa.and_(t.c.subject_key.like("invite:ack:%"), t.c.updated_device == actor.device_id)
        return sa.and_(t.c.person_id.in_(ids), sa.not_(sa.func.coalesce(own_ack, sa.false())))
    return t.c.person_id.in_(ids)


def pull(db: Session, actor: Actor, since: int, limit: int, only_person: str | None) -> dict:
    if only_person and not actor.can_read(only_person):
        only_person = None
    picked: list[tuple[int, str, Any]] = []
    empty = {
        "changes": [],
        "next": since,
        "more": False,
        "server_time": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
    }
    # 1) 커밋된 마지막 번호보다 뒤가 없으면 바로(가장 흔한 경우: 바뀐 것 없음). 표가 쌓여도 한 번 읽기
    top = db.execute(sa.select(SYNC_COUNTER.c.value).where(SYNC_COUNTER.c.id == 1)).scalar()
    if top is not None and since >= int(top):
        return empty

    def cond_of(table: str) -> Any:
        t = TABLES[table]
        cond = sa.and_(t.c.seq > since, _visible(table, actor))
        if only_person and "person_id" in t.c:
            cond = sa.and_(cond, t.c.person_id == only_person)
        elif only_person and table == "person":
            cond = sa.and_(cond, t.c.id == only_person)
        return cond

    # 2) 표마다 순번(seq)만 limit+1개씩 모아 앞에서 limit+1개를 고른다(왕복 1번). 줄 전체는 읽지 않는다
    #    → 이번 쪽에 들어갈 표와 마지막 순번(cutoff)을 먼저 알고, 그 표에서 cutoff까지만 줄을 읽는다.
    #    (예전에는 바뀐 표마다 줄 전체를 limit+1개씩 읽어 버렸다 → 6개월치 첫 쪽이 3배 넘게 읽음, UT-SV-20)
    heads = [
        sa.select(sa.literal(table).label("tb"), TABLES[table].c.seq.label("seq"))
        .where(cond_of(table))
        .order_by(TABLES[table].c.seq)
        .limit(limit + 1)
        .subquery()
        for table in SYNC_TABLES
    ]
    allq = sa.union_all(*[sa.select(h.c.tb, h.c.seq) for h in heads]).subquery()
    head = db.execute(sa.select(allq.c.tb, allq.c.seq).order_by(allq.c.seq).limit(limit + 1)).all()
    more = len(head) > limit
    head = head[:limit]
    if not head:
        return empty
    cutoff = int(head[-1].seq)
    changed = sorted({str(h.tb) for h in head})
    for table in changed:
        t = TABLES[table]
        for r in db.execute(sa.select(t).where(cond_of(table), t.c.seq <= cutoff).order_by(t.c.seq)):
            picked.append((r.seq, table, r))
    picked.sort(key=lambda x: x[0])
    picked = picked[:limit]
    return {
        "changes": [{"table": tb, "row": rows.open_row(db, tb, r)} for _, tb, r in picked],
        "next": picked[-1][0] if picked else since,
        "more": more,
        "server_time": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
    }
