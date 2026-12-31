"""진단 조회 — 오류 원인을 볼 때 쓰는 읽기 전용 DB 조회(희성님 12/25 16:49 요청 · 승인).

- 정해진 조회(QUERIES)만 있다. SQL을 받지 않는다.
- 읽기 전용 트랜잭션에서만 돈다(PostgreSQL이 쓰기 · 지우기를 거절).
  열람 기록(admin_audit)은 앞의 다른 트랜잭션에 남긴다.
- 내보낼 칸을 하나씩 적는다(COLS).
  이름 · 병 · 약 · 말풍선 글 · 신고 글 · 전화 · Google 주소 · 토큰 · 해시 칸은 적지 않는다.
  암호문(bytea)이 섞이면 응답 대신 오류를 낸다. 아픈 곳 · 몸 상태는 줄 수만(sync) 보인다.
- 사람 · 기기 번호(UUID)는 앞 8자만 보인다. 그 8자를 다시 target으로 넣어 찾을 수 있다.
"""

import re
from collections.abc import Callable
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import errors, history
from . import models as m
from .schema import TABLES

KST = ZoneInfo("Asia/Seoul")
LIMIT = 200  # 조회 하나에서 표마다 내보내는 가장 많은 줄
_UUID = re.compile(r"\b([0-9a-f]{8})-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\b", re.IGNORECASE)

# 표마다 내보내는 칸. 여기 없는 칸은 나가지 않는다(시험이 데이터 사전의 보호 칸과 대조한다)
COLS: dict[str, str] = {
    "person": "id relation phone_kind time_zone created_at created_by updated_at deleted_at",
    "care_link": "id person_id guardian_id permission created_at updated_at updated_by deleted_at",
    "device": "id person_id role app_version platform phone_model last_seen_at last_pull_seq last_pull_at "
    "code_fail_count created_at revoked_at revoke_reason handover_done_at moving_until notify_ok exact_ok "
    "alarm_next_ok alarm_checked_at",
    "invite": "id person_id kind role permission via status link_expires_at code_expires_at opened_at used_at "
    "used_device accepted_person accepted_provider confirmed_at alert_mode other_person pick_person kept_person "
    "created_by created_at updated_at updated_device deleted_at",
    "transfer": "id person_id from_device_id to_device_id method status expires_at used_at received_at fail_step "
    "fail_code asked_at allowed_at allowed_how created_at",
    "consent": "person_id given_by kind granted method text_version at",
    "account": "id status created_at closed_at",
    "account_identity": "id account_id provider linked_device_id linked_at last_auth_at revoked_at revoke_reason",
    "account_person": "account_id person_id created_at ended_at",
    "dose_schedule": "id person_id bundle_id slot fixed_time meal alert_mode starts_date ends_date repeat_kind "
    "repeat_n repeat_weekdays repeat_day_from repeat_day_to created_at updated_at deleted_at",
    "life_time": "person_id slot at_time weekend_time updated_at updated_device deleted_at",
    "med_pause": "person_id bundle_id starts_date ends_date created_at deleted_at",
    "med_pause_time": "person_id slot fixed_time starts_date ends_date created_at deleted_at",
    "dose_occurrence": "id person_id schedule_id local_date planned_at moved_at status taken_at late_entry "
    "entered_by entered_via created_at updated_at updated_device deleted_at",
    "alert_pref": "person_id receiver_id kind enabled delay_min at_time style updated_at deleted_at",
    "device_setting": "device_id quiet_start quiet_end sound fullscreen_alarm night_close_on night_close_time "
    "pre_alarm on_time ask_again body_ask updated_at",
    "push_log": "at device_id kind ok reason event_id",
    "event_trace": "at event_id step device_id phone_model result ref late_min",
    "chat_room": "id person_id kind created_at deleted_at",
    "chat_message": "id person_id room_id sender_kind sender_id kind scenario_code subject_key state answer_type "
    "expires_at sent_at created_at updated_at updated_device deleted_at",
    "support_ticket": "ref_no person_id kind category status stage triage target_device created_at updated_at "
    "answered_at resolved_by auto_mailed_at",
    "support_device_info": "app_ver web_ver model os sent_at trail",
    "support_fix": "ticket_id pr_no deploy_ver fixed_at",
    "auto_question": "qkey ref_no status recommended created_at answered_at",
    "household_alias": "alias person_id created_at",
    "error_tally": "hour code route count",
    "job_run": "job source started_at ended_at result error_code rows_done run_by",
    "web_bundle": "version min_bridge size created_at withdrawn_at",
    "app_release": "version_code version_name status created_at published_at withdrawn_at",
    "app_policy": "min_native min_native_ios web_mode updated_at",
    "drug_sync": "source run page total rows started_at finished_at last_error_at",
}


def table(name: str) -> sa.Table:
    return TABLES[name] if name in TABLES else m.Base.metadata.tables[name]


def cell(v: object) -> Any:
    """값 하나를 내보낼 모양으로. 번호는 앞 8자, 시각은 KST. 암호문 · 모르는 형식은 막는다"""
    if v is None or isinstance(v, bool | int | float):
        return v
    if isinstance(v, datetime):
        return history.aware(v).astimezone(KST).strftime("%Y-%m-%d %H:%M:%S")  # type: ignore[union-attr]
    if isinstance(v, date | time | Decimal):
        return str(v)
    if isinstance(v, str):
        return _UUID.sub(lambda x: x[1].lower(), v)
    if isinstance(v, list):
        return [cell(x) for x in v]
    raise TypeError(f"내보낼 수 없는 형식: {type(v).__name__}")


def _rows(db: Session, name: str, *where: Any, order: str | None = None) -> list[dict]:
    t = table(name)
    names = COLS[name].split()
    q = sa.select(*[t.c[c] for c in names]).where(*where).limit(LIMIT)
    if order:
        q = q.order_by(t.c[order].desc())
    return [{c: cell(v) for c, v in zip(names, r, strict=True)} for r in db.execute(q)]


def _starts(col: Any, prefix: str) -> Any:
    return sa.func.replace(sa.cast(col, sa.String), "-", "").like(prefix + "%")


def find_person(db: Session, target: str) -> str:
    """문의번호(R-/Q-) · 가구(H-) · 사람이나 기기 번호 앞 8자 이상 → 사람 하나"""
    s = target.strip()
    found: set[str] = set()
    if re.fullmatch(r"[RQ]-\d{4}-\d{2,3}", s):
        q = sa.select(m.SupportTicket.person_id).where(m.SupportTicket.ref_no == s)
        found = {str(x) for x in db.execute(q).scalars()}
    elif s.startswith("H-"):
        q = sa.select(m.HouseholdAlias.person_id).where(m.HouseholdAlias.alias == s)
        found = {str(x) for x in db.execute(q).scalars()}
    else:
        p = s.replace("-", "").lower()
        if not re.fullmatch(r"[0-9a-f]{8,32}", p):
            raise errors.fail(errors.INVALID_REQUEST)
        person = TABLES["person"]
        found = {str(x) for x in db.execute(sa.select(person.c.id).where(_starts(person.c.id, p))).scalars()}
        dq = sa.select(m.Device.person_id).where(_starts(m.Device.id, p), m.Device.person_id.is_not(None))
        found |= {str(x) for x in db.execute(dq).scalars()}
    if not found:
        raise errors.fail(errors.NOT_FOUND)
    if len(found) > 1:
        raise errors.fail(errors.INVALID_REQUEST)
    return found.pop()


def family(db: Session, root: str) -> list[str]:
    """이어진 사람 모두. 끊긴 관계(deleted_at)도 따라간다 — 연결이 깨진 까닭을 보려는 조회라서"""
    cl = TABLES["care_link"]
    seen, todo = {root}, {root}
    for _ in range(3):  # 환자 → 보호자 → 그 보호자의 다른 환자 → 그 보호자
        q = sa.select(cl.c.person_id, cl.c.guardian_id).where(
            sa.or_(cl.c.person_id.in_(todo), cl.c.guardian_id.in_(todo))
        )
        todo = {str(x) for r in db.execute(q) for x in r if x is not None} - seen
        if not todo:
            break
        seen |= todo
    return sorted(seen)


class Ctx:
    def __init__(self, db: Session, target: str, days: int) -> None:
        self.db = db
        self.since = history.now() - timedelta(days=days)
        self.target = target.strip()
        self.root = find_person(db, target) if self.target else ""
        self.people = family(db, self.root) if self.root else []
        self.devices = [
            str(x) for x in db.execute(sa.select(m.Device.id).where(m.Device.person_id.in_(self.people))).scalars()
        ]

    def of_people(self, name: str, *more: Any, order: str | None = None) -> list[dict]:
        return _rows(self.db, name, table(name).c.person_id.in_(self.people), *more, order=order)


def q_families(c: Ctx) -> dict:
    """요즘 만들어진 사람 · 요즘 접속한 폰 · 가구 별명(대상 없이 훑기)"""
    p, d = table("person"), table("device")
    return {
        "person": _rows(c.db, "person", p.c.created_at >= c.since, order="created_at"),
        "device": _rows(
            c.db, "device", sa.or_(d.c.last_seen_at >= c.since, d.c.created_at >= c.since), order="created_at"
        ),
        "household_alias": _rows(c.db, "household_alias", order="created_at"),
    }


def q_link(c: Ctx) -> dict:
    """가구 하나의 사람 · 관계 · 폰 · 초대 · 옮기기 · 동의 · Google 연결"""
    ap = table("account_person")
    accounts = sa.select(ap.c.account_id).where(ap.c.person_id.in_(c.people))
    inv = table("invite")
    invites = c.db.execute(sa.select(inv.c.id).where(inv.c.person_id.in_(c.people))).scalars()
    return {
        "person": _rows(c.db, "person", table("person").c.id.in_(c.people), order="created_at"),
        "care_link": c.of_people("care_link", order="created_at"),
        "device": c.of_people("device", order="created_at"),
        "invite": c.of_people("invite", order="created_at"),
        # 초대가 언제 · 어디서 수락 · 취소 · 확인됐는지
        "invite_event": _rows(
            c.db,
            "event_trace",
            table("event_trace").c.event_id.in_([f"invite:{i}" for i in invites]),
            order="at",
        ),
        "transfer": c.of_people("transfer", order="created_at"),
        "consent": c.of_people("consent", order="at"),
        "account": _rows(c.db, "account", table("account").c.id.in_(accounts)),
        "account_person": c.of_people("account_person"),
        "account_identity": _rows(c.db, "account_identity", table("account_identity").c.account_id.in_(accounts)),
    }


def q_sync(c: Ctx) -> dict:
    """가구 하나의 표마다 줄 수 · 지운 줄 수 · 마지막 순번 · 마지막 고친 때, 폰마다 어디까지 받아 갔나"""
    out = []
    for name, t in TABLES.items():
        if not {"person_id", "seq", "updated_at", "deleted_at"} <= set(t.c.keys()):
            continue
        q = (
            sa.select(
                t.c.person_id,
                sa.func.count(),
                sa.func.count(t.c.deleted_at),
                sa.func.max(t.c.seq),
                sa.func.max(t.c.updated_at),
            )
            .where(t.c.person_id.in_(c.people))
            .group_by(t.c.person_id)
        )
        keys = ("person_id", "rows", "deleted", "max_seq", "last_updated_at")
        out += [{"table": name} | {k: cell(v) for k, v in zip(keys, r, strict=True)} for r in c.db.execute(q)]
    return {"device": c.of_people("device", order="created_at"), "tables": out}


def q_dose(c: Ctx) -> dict:
    """가구 하나의 약 먹는 때 · 생활 시간 · 쉬기 · 기간 안의 복용 회차(약 이름 없음)"""
    occ = table("dose_occurrence")
    return {
        "dose_schedule": c.of_people("dose_schedule", order="updated_at"),
        "life_time": c.of_people("life_time"),
        "med_pause": c.of_people("med_pause"),
        "med_pause_time": c.of_people("med_pause_time"),
        "dose_occurrence": c.of_people(
            "dose_occurrence", occ.c.local_date >= c.since.astimezone(KST).date(), order="planned_at"
        ),
    }


def q_notify(c: Ctx) -> dict:
    """가구 하나의 알림 설정 · 푸시 결과 · 사건 단계"""
    push, ev = table("push_log"), table("event_trace")
    events = sa.select(push.c.event_id).where(push.c.device_id.in_(c.devices), push.c.event_id.is_not(None))
    return {
        "alert_pref": c.of_people("alert_pref"),
        "device_setting": _rows(c.db, "device_setting", table("device_setting").c.device_id.in_(c.devices)),
        "push_log": _rows(c.db, "push_log", push.c.device_id.in_(c.devices), push.c.at >= c.since, order="at"),
        "event_trace": _rows(
            c.db,
            "event_trace",
            sa.or_(ev.c.device_id.in_(c.devices), ev.c.event_id.in_(events)),
            ev.c.at >= c.since,
            order="at",
        ),
    }


def q_chat(c: Ctx) -> dict:
    """가구 하나의 방과 기간 안 말풍선의 종류 · 상태 · 때(글은 없음)"""
    msg = table("chat_message")
    return {
        "chat_room": c.of_people("chat_room"),
        "chat_message": c.of_people("chat_message", msg.c.created_at >= c.since, order="created_at"),
    }


def q_ticket(c: Ctx) -> dict:
    """오류 신고 상태. 문의번호를 주면 그 한 건의 폰 정보 · 발자취 · 처리 기록까지"""
    t = table("support_ticket")
    if not re.fullmatch(r"[RQ]-\d{4}-\d{2,3}", c.target):
        where = [t.c.person_id.in_(c.people)] if c.root else []
        return {"support_ticket": _rows(c.db, "support_ticket", *where, t.c.created_at >= c.since, order="created_at")}
    ids = sa.select(t.c.id).where(t.c.ref_no == c.target)
    return {
        "support_ticket": _rows(c.db, "support_ticket", t.c.ref_no == c.target),
        "support_device_info": _rows(c.db, "support_device_info", table("support_device_info").c.ticket_id.in_(ids)),
        "support_fix": _rows(c.db, "support_fix", table("support_fix").c.ticket_id.in_(ids)),
        "auto_question": _rows(c.db, "auto_question", table("auto_question").c.ref_no == c.target),
    }


def q_server(c: Ctx) -> dict:
    """서버 오류 건수 · 주기 작업 · 화면과 앱 판(대상 없음)"""
    err, job, ev = table("error_tally"), table("job_run"), table("event_trace")
    mine = (ev.c.event_id.like("server:%"), ev.c.at >= c.since)
    return {
        # 지켜보기 기록(watch.py). 5분마다 오는 server_alive가 멈춤 줄을 밀어내지 않게 나눈다
        "server_event": _rows(c.db, "event_trace", *mine, ev.c.step != "server_alive", order="at"),
        "server_alive": _rows(c.db, "event_trace", *mine, ev.c.step == "server_alive", order="at"),
        "error_tally": _rows(c.db, "error_tally", err.c.hour >= c.since, order="hour"),
        "job_run": _rows(c.db, "job_run", job.c.started_at >= c.since, order="started_at"),
        "drug_sync": _rows(c.db, "drug_sync"),
        "web_bundle": _rows(c.db, "web_bundle", order="version")[:10],
        "app_release": _rows(c.db, "app_release", order="version_code")[:10],
        "app_policy": _rows(c.db, "app_policy"),
    }


def q_shared(c: Ctx) -> dict:
    """D-1226-54: 일정 하나에 다른 묶음의 약이 든 수(건수만, 대상 없음). cut = 일정이 그 약보다 일찍 끝남,
    silent = 일정의 묶음이 그만둠 · 지움인데 그 약의 묶음은 먹는 중"""
    s, i, md, b = (table(n) for n in ("dose_schedule", "schedule_item", "medication", "med_bundle"))
    own, other = b.alias("own"), b.alias("other")
    today = datetime.now(KST).date()
    q = (
        sa.select(
            s.c.id,
            s.c.person_id,
            s.c.ends_date,
            md.c.ends_date.label("med_ends"),
            own.c.status,
            own.c.deleted_at,
            other.c.status.label("other_status"),
            other.c.deleted_at.label("other_deleted"),
        )
        .join(i, i.c.schedule_id == s.c.id)
        .join(md, md.c.id == i.c.medication_id)
        .join(own, own.c.id == s.c.bundle_id)
        .join(other, other.c.id == md.c.bundle_id)
        .where(
            s.c.deleted_at.is_(None),
            i.c.deleted_at.is_(None),
            i.c.ends_date.is_(None),
            md.c.deleted_at.is_(None),
            md.c.bundle_id != s.c.bundle_id,
        )
    )
    mixed, cut, silent = set(), set(), set()
    for r in c.db.execute(q):
        key = (str(r.id), str(r.person_id))
        mixed.add(key)
        med_open = r.med_ends is None or r.med_ends >= today
        if not med_open or r.other_status != "active" or r.other_deleted is not None:
            continue
        if r.ends_date is not None and (r.med_ends is None or r.med_ends > r.ends_date):
            cut.add(key)
        if r.status != "active" or r.deleted_at is not None:
            silent.add(key)
    row = {}
    for name, found in (("mixed", mixed), ("cut", cut), ("silent", silent)):
        row[f"{name}_schedules"] = len(found)
        row[f"{name}_persons"] = len({p for _, p in found})
    return {"shared_schedule": [row]}


# 이름 → (조회, 대상이 꼭 있어야 하나)
QUERIES: dict[str, tuple[Callable[[Ctx], dict], bool]] = {
    "families": (q_families, False),
    "link": (q_link, True),
    "sync": (q_sync, True),
    "dose": (q_dose, True),
    "notify": (q_notify, True),
    "chat": (q_chat, True),
    "ticket": (q_ticket, False),
    "server": (q_server, False),
    "shared": (q_shared, False),
}


def read_only(db: Session) -> None:
    """이 트랜잭션을 읽기 전용으로. 첫 조회 앞에서 부른다(뒤에는 PostgreSQL이 되돌리기를 거절)"""
    if db.get_bind().dialect.name == "postgresql":
        db.execute(sa.text("SET TRANSACTION READ ONLY"))
        db.execute(sa.text("SET LOCAL statement_timeout = '20s'"))


def run(db: Session, query: str, target: str, days: int) -> dict:
    fn, needs_target = QUERIES[query]
    if needs_target and not target.strip():
        raise errors.fail(errors.INVALID_REQUEST)
    c = Ctx(db, target, days)
    tables = fn(c)
    cut = sorted(k for k, v in tables.items() if len(v) >= LIMIT)
    return {"query": query, "person": cell(c.root) or None, "days": days, "cut_at_limit": cut, "tables": tables}
