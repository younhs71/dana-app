"""가족 · 기기: 가구 연결 상태(SRV-ADM-03 · 화면 F1-1, 관리자 와이어프레임 v4.2 ①-1).

가명 가구(H-xxx) 하나의 사람과 권한 · 기기 · 초대를 보여 준다. 이름 · 병 · 약 칸은 내보내지 않는다.
찾기는 가구 ID · 기기 ID(D-xx) · 문의번호(Q-/R-)로만 된다(이름 · 전화번호로는 못 찾음).
기기 해제는 devices.py(POST /devices/{id}/revoke), 옮기기는 transfers.py.
"""

from datetime import UTC, datetime

import sqlalchemy as sa
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ... import errors, history, identity, knobs, phone_model, rows
from ...access import bypass
from ...code_word import Words
from ...db import get_db
from ...models import Device, HouseholdAlias, PushLog, SupportTicket
from ...schema import TABLES
from .auth import Admin, current_admin
from .devices import DEVICE_ROLE, audit_rows
from .status import unsynced_closes

router = APIRouter()

# 방 구조 · 보호자 역할 설계 v4.0 2장(ADM-HH-01): 옛 '관리 · 보기만' → '대신 적기 켬 · 끔'(코드값은 그대로)
PERMISSION_WORD = {"manage": "대신 적기 켬(manage)", "view": "대신 적기 끔(view)"}
CONSENT_WORD = {
    "share": "같이 보기",
    "sensitive": "민감정보",
    "overseas": "국외 이전",
    "share_guardian": "보호자 열람 ④",
}


def _hex(v: object) -> str:
    return "".join(ch for ch in str(v or "") if ch.isalnum()).lower()


def members(db: Session, root: str) -> list[str]:
    """가구 사람: 기준 사람 + 그 사람을 챙기는 보호자 + 그 보호자들이 챙기는 다른 사람(형제 등)"""
    cl = TABLES["care_link"]
    alive = cl.c.deleted_at.is_(None)
    guardians = [
        str(g)
        for g in db.execute(
            sa.select(cl.c.guardian_id).where(cl.c.person_id == root, cl.c.guardian_id != root, alive)
        ).scalars()
    ]
    cared = [
        str(p)
        for p in db.execute(
            sa.select(cl.c.person_id).where(
                cl.c.guardian_id.in_([root, *guardians]), cl.c.person_id != cl.c.guardian_id, alive
            )
        ).scalars()
    ]
    out: list[str] = []
    for p in [root, *cared, *guardians]:
        if p not in out:
            out.append(p)
    return out


def _root_of_alias(db: Session, alias: str) -> str:
    root = db.scalar(sa.select(HouseholdAlias.person_id).where(HouseholdAlias.alias == alias.strip().upper()))
    if root is None:
        raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
    return str(root)


def _consents(db: Session, pid: str) -> str:
    c = TABLES["consent"]
    latest: dict[str, tuple] = {}
    for r in db.execute(
        sa.select(c.c.kind, c.c.granted, c.c.given_by, c.c.text_version)
        .where(c.c.person_id == pid, c.c.deleted_at.is_(None))
        .order_by(c.c.at, c.c.seq)
    ):
        latest[r.kind] = (r.granted, r.given_by, r.text_version)
    words = [w for k, w in CONSENT_WORD.items() if latest.get(k, (False,))[0]]
    if not words:
        return "—"
    extra = []
    if latest.get("legal_rep", (False,))[0]:
        extra.append("법정대리인")
    ver = (latest.get("share") or (None, None, None))[2]
    if ver:
        extra.append(f"문구 {ver}")
    return " · ".join(words) + (f" ({', '.join(extra)})" if extra else "")


def _people(db: Session, people: list[str], root: str) -> list[dict]:
    p, cl = TABLES["person"], TABLES["care_link"]
    alive = cl.c.deleted_at.is_(None)
    words = Words(db)
    out = []
    for pid in people:
        row = db.execute(sa.select(p.c.relation, p.c.phone_kind).where(p.c.id == pid)).first()
        cared = db.execute(sa.select(cl.c.id).where(cl.c.person_id == pid, cl.c.guardian_id != pid, alive)).first()
        perm = db.execute(
            sa.select(cl.c.permission).where(cl.c.guardian_id == pid, cl.c.person_id == root, alive)
        ).scalar()
        out.append(
            {
                "person": history.short("P", pid, 3),
                "role_word": "환자" if cared is not None else "보호자",
                "relation": row.relation if row else None,
                "relation_word": words.word("person.relation", row.relation) if row else "—",
                "permission": PERMISSION_WORD.get(perm or "", "—") if cared is None and pid != root else "—",
                "consent": _consents(db, pid),
                "account": identity.hint_of(db, pid),  # ADM-IDN-02: 가린 주소만, 가입 전이면 null
            }
        )
    return out


def _pushes(db: Session, device_id: str) -> list[dict]:
    q = sa.select(PushLog).where(PushLog.device_id == device_id).order_by(PushLog.at.desc()).limit(2)
    return [{"at": history.as_iso(r.at), "ok": bool(r.ok)} for r in reversed(list(db.scalars(q)))]


def _devices(db: Session, people: list[str], lag: dict | None) -> list[dict]:
    p = TABLES["person"]
    kinds = dict(
        (str(r.id), r.phone_kind) for r in db.execute(sa.select(p.c.id, p.c.phone_kind).where(p.c.id.in_(people)))
    )
    devs = db.scalars(
        sa.select(Device)
        .where(Device.person_id.in_(people), ~Device.token_hash.startswith("server-"))
        .order_by(Device.created_at)
    )
    words = Words(db)
    out = []
    for d in devs:
        role = DEVICE_ROLE.get(d.role or "", "폰")
        if d.role == "patient_phone" and kinds.get(_norm(d.person_id)) == "child":
            role += " (아이)"
        out.append(
            {
                "device_id": str(d.id),
                "device": history.short("D", d.id, 2),
                "person": history.short("P", d.person_id, 3),
                "role_word": role,
                "model_name": phone_model.name_of(db, d.phone_model),
                "app_version": d.app_version,
                "app_word": words.app_version(d.app_version),
                "last_seen_at": history.as_iso(d.last_seen_at),
                "last_pull_seq": d.last_pull_seq,
                "last_pull_at": history.as_iso(d.last_pull_at),
                "queue": "미확인",  # 폰이 보고하지 않음(파일럿 전 보고 추가)
                "pushes": _pushes(db, str(d.id)),
                "revoked": d.revoked_at is not None,
                "revoked_at": history.as_iso(d.revoked_at),
                "revoke_reason": d.revoke_reason,
                "revoke_word": words.word("device.revoke_reason", d.revoke_reason) if d.revoke_reason else None,
                "handover_done_at": history.as_iso(d.handover_done_at),
                "moving_until": history.as_iso(d.moving_until) if d.revoked_at is None else None,
                "alarm": {
                    "push": d.push_token is not None,
                    "notify": d.notify_ok,
                    "exact": d.exact_ok,
                    "next": d.alarm_next_ok,
                    "at": history.as_iso(d.alarm_checked_at),
                },
                "lagging": bool(lag and lag["device_id"] == str(d.id)),
            }
        )
    return out


def _norm(v: object) -> str:
    return str(v) if v is not None else ""


def _invites(db: Session, people: list[str], now: datetime) -> list[dict]:
    inv = TABLES["invite"]
    words = Words(db)
    out = []
    for r in db.execute(
        sa.select(inv)
        .where(inv.c.person_id.in_(people), inv.c.deleted_at.is_(None))
        .order_by(inv.c.created_at.desc())
        .limit(10)
    ):
        status = r.status
        if status in ("open", "accepted") and r.link_expires_at is not None and rows._aware(r.link_expires_at) <= now:
            status = "expired"
        out.append(
            {
                "created_at": history.as_iso(r.created_at),
                "role_word": words.word("invite.role", r.role),
                "method": knobs.fill(
                    db,
                    "Google 주소 ({invite_days}일 · 1회)"
                    if r.via == "account"
                    else "링크 ({invite_days}일 · 1회) · 6자리 코드 ({code_minutes}분)",
                ),
                "status": status,
                "status_word": words.word("invite.status", status),
                "used_at": history.as_iso(r.used_at),
                "used_device": history.short("D", r.used_device, 2) if r.used_device else None,
            }
        )
    return out


def detail(db: Session, alias: str, now: datetime) -> dict:
    root = _root_of_alias(db, alias)
    people = members(db, root)
    hh = history.household(db, root)
    lag = next((x for x in unsynced_closes(db, now) if x["household"] == hh), None)
    devices = _devices(db, people, lag)
    banner = None
    if lag:
        cm = TABLES["chat_message"]
        seq = db.execute(
            sa.select(sa.func.max(cm.c.seq)).where(cm.c.subject_key == lag["event_id"], cm.c.state == "closed_silent")
        ).scalar()
        dev = next((d for d in devices if d["device_id"] == lag["device_id"]), None)
        banner = {
            "device": lag["device"],
            "device_id": lag["device_id"],
            "role_word": dev["role_word"] if dev else "폰",
            "pulled_at": lag["pulled_at"],
            "closed_at": lag["closed_at"],
            "seq": seq,
            "event_id": lag["event_id"],
        }
    targets = {hh, *(d["device"] for d in devices), *(history.short("P", p, 3) for p in people)}
    return {
        "household": hh,
        "people_count": len(people),
        "device_count": sum(1 for d in devices if not d["revoked"]),
        "people": _people(db, people, root),
        "devices": devices,
        "invites": _invites(db, people, now),
        "banner": banner,
        "audit": audit_rows(db, {t for t in targets if t}),
    }


@router.get("/households/{alias}")
def household(alias: str, _: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    with bypass(db):
        out = detail(db, alias, datetime.now(UTC))
        db.commit()
    return out


def _from_person(db: Session, pid: object) -> str | None:
    return history.household(db, str(pid)) if pid else None


def find(db: Session, q: str) -> list[str]:
    """가구 ID(H-) · 기기 ID(D-, 앞 글자) · 문의번호(Q-/R-)로 가구를 찾는다. 이름 · 전화번호 찾기는 없다"""
    q = q.strip().upper()
    if not q:
        return []
    if q.startswith("H-"):
        found = db.scalar(sa.select(HouseholdAlias.alias).where(HouseholdAlias.alias == q))
        return [found] if found else []
    if q.startswith("D-") and len(q) > 2:
        head = _hex(q[2:])
        out: list[str] = []
        for d in db.scalars(sa.select(Device).where(Device.person_id.is_not(None))):
            if _hex(d.id).startswith(head):
                hh = _from_person(db, d.person_id)
                if hh and hh not in out:
                    out.append(hh)
        return out
    if q.startswith(("Q-", "R-")):
        pid = db.scalar(sa.select(SupportTicket.person_id).where(SupportTicket.ref_no == q))
        hh = _from_person(db, pid)
        return [hh] if hh else []
    return []


def _summary(db: Session, hh: str, lagging: set[str]) -> dict:
    root = _root_of_alias(db, hh)
    people = members(db, root)
    devs = list(
        db.scalars(
            sa.select(Device).where(
                Device.person_id.in_(people), Device.revoked_at.is_(None), ~Device.token_hash.startswith("server-")
            )
        )
    )
    seen = [rows._aware(d.last_seen_at) for d in devs if d.last_seen_at is not None]
    return {
        "household": hh,
        "people_count": len(people),
        "device_count": len(devs),
        "last_seen_at": history.as_iso(max(seen)) if seen else None,
        "lagging": hh in lagging,
    }


@router.get("/households")
def households(
    q: str = Query("", max_length=40), _: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    """찾기. q가 비면 기기가 있는 가구 전부(가족용 단계라 적음, 끊김 먼저 · 최대 100)"""
    now = datetime.now(UTC)
    with bypass(db):
        lagging = {x["household"] for x in unsynced_closes(db, now)}
        if q.strip():
            found = find(db, q)
        else:
            found = []
            for pid in db.scalars(sa.select(Device.person_id).where(Device.person_id.is_not(None)).distinct()):
                hh = _from_person(db, pid)
                if hh and hh not in found:
                    found.append(hh)
                if len(found) >= 100:
                    break
        items = [_summary(db, hh, lagging) for hh in found]
        db.commit()  # 처음 물은 가구의 가명(household_alias)
    items.sort(key=lambda x: (not x["lagging"], x["household"]))
    return {"q": q.strip().upper(), "items": items}
