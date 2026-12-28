"""옮기기 이력 · 수동 옮기기(SRV-ADM-06 · 화면 N6, 관리자 와이어프레임 v4.2 ⑥-2 · AQ-06).

예전 폰이 없을 때(앱 O03b) 보호자가 '가족 연결' 문의를 보내면 운영자가 두 단계로 확인해 옮긴다.
- 1단계: 문의번호 · 옮길 사람 · 이유. 서버가 확인 ①문의가 이 가구 것 ②관리 권한 보호자가 보낸 '가족 연결' 문의.
- 2단계(D-A4, 희성님 12/13 20:28): 관리자가 2명 이상이면 다른 관리자만. 1명이면 같은 사람이 10분 뒤 다시 확인하고
  '사후 검토 필요'가 남는다(검토하면 지워짐).
- 2단계가 되면 예전 폰은 바로 풀리고(해제와 같음 → 앱 O00r), 6자리 옮기기 번호(transfer_hours · 1회)를 만들어
  보호자 문의 답으로 보낸다(희성님 12/13 20:29 카드: 앱 수정 없이 새 폰 O03a 번호 칸에 넣음).
- 새 폰이 번호로 받으면(dana/transfers.claim) 문의에 '옮겼어요' 답 + 상태 '해결됐어요'.
번호 원문은 문의 답(암호화)에만 있고 transfer에는 해시만 둔다. 관리자 화면에도 보이지 않는다.
"""

from datetime import timedelta

import sqlalchemy as sa
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import errors, history, rows, support, transfers
from ...access import bypass
from ...db import get_db
from ...models import AdminUser, Device, SupportTicket, Transfer
from ...schema import TABLES
from .auth import Admin, current_admin, record
from .devices import DEVICE_ROLE
from .households import _root_of_alias, members

router = APIRouter()
WAIT = timedelta(minutes=10)
METHOD_WORD = {
    "qr": "QR(O03a) · 1회",
    "code": "번호(O03a) · 1회",
    "manual": "수동(운영자)",
    "family": "가족 도움(X7L)",
    "account": "계정 로그인(O03g)",
}
# 두 단계 옮기기(WDR-2)에서 멈춘 자리와 까닭
STEP_WORD = {"receive": "받기", "count": "개수 견주기", "alarm": "약 알림 확인", "finish": "마치기"}
FAIL_WORD = {
    "expired": "기한이 지남",
    "mismatch": "개수가 다름",
    "network": "인터넷 끊김",
    "cancelled": "이전 폰에서 멈춤",
}
DAYS = 30


def _dev_word(db: Session, device_id: str | None) -> str | None:
    if not device_id:
        return None
    d = db.get(Device, device_id)
    alias = history.short("D", device_id, 2)
    return f"{alias} {DEVICE_ROLE.get((d.role if d else '') or '', '폰')}"


def _result(t: Transfer, now) -> str:  # noqa: ANN001
    if t.status == "pending":
        return "2단계 승인 대기"
    if t.status == "received":
        stuck = f" · {STEP_WORD[t.fail_step]}에서 멈춤" if t.fail_step else ""
        return f"새 폰이 받음 · 마치기 전{stuck}"
    if t.status == "failed":
        return f"실패 · {STEP_WORD.get(t.fail_step or '', '받기')} · {FAIL_WORD.get(t.fail_code or '', '까닭 모름')}"
    if t.status == "open" and t.asked_at is not None and rows._aware(t.expires_at) > now:
        return "허락 받음 · 새 폰 기다림" if t.allowed_at else "이전 폰에 물어봄"
    if t.status == "open":
        if rows._aware(t.expires_at) <= now:
            return "번호 만료 · 받지 않음"
        return "번호 보냄 · 새 폰 기다림"
    if t.status == "used":
        how = " · 이전 폰의 허락 없이" if t.allowed_how == "family" else ""
        return f"완료 · 예전 폰 로그아웃 → 앱 O00r{how}"
    if t.status == "cancelled":
        return "취소" if t.method == "manual" else "새 번호 받아 취소"
    return "만료"


def _admin_alias(db: Session, aid: str | None) -> str | None:
    return db.scalar(sa.select(AdminUser.alias).where(AdminUser.id == aid)) if aid else None


def row(db: Session, t: Transfer, now) -> dict:  # noqa: ANN001
    manual = t.method == "manual"
    old = _dev_word(db, t.from_device_id)
    return {
        "id": str(t.id),
        "at": history.as_iso(t.step1_at or t.created_at),
        "method": "manual" if manual else (t.method or "code"),
        "method_word": METHOD_WORD["manual"] + (f" · 문의 {t.ref_ticket}" if t.ref_ticket else "")
        if manual
        else METHOD_WORD.get(t.method or "code", "번호"),
        "person": history.short("P", t.person_id, 3),
        "from_device": (f"{old} (없음 · 분실)" if manual and old else old),
        "to_device": _dev_word(db, t.to_device_id),
        "status": t.status,
        "result": _result(t, now),
        "ref_ticket": t.ref_ticket,
        "step1": {"by": _admin_alias(db, t.step1_by), "at": history.as_iso(t.step1_at)} if t.step1_at else None,
        "step2": {"by": _admin_alias(db, t.step2_by), "at": history.as_iso(t.step2_at)} if t.step2_at else None,
        "step2_after": history.as_iso(rows._aware(t.step1_at) + WAIT) if t.status == "pending" and t.step1_at else None,
        "review_needed": bool(t.review_needed) and t.reviewed_at is None,
        "reviewed": {"by": _admin_alias(db, t.reviewed_by), "at": history.as_iso(t.reviewed_at)}
        if t.reviewed_at
        else None,
    }


def _admins(db: Session) -> int:
    return int(db.scalar(sa.select(sa.func.count()).select_from(AdminUser).where(AdminUser.enabled.is_(True))) or 0)


@router.get("/households/{alias}/transfers")
def transfer_list(alias: str, _: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    now = rows.now()
    with bypass(db):
        root = _root_of_alias(db, alias)
        people = members(db, root)
        items = [
            row(db, t, now)
            for t in db.scalars(
                sa.select(Transfer)
                .where(
                    Transfer.person_id.in_(people),
                    sa.or_(Transfer.status != "cancelled", Transfer.method == "manual"),
                )
                .order_by(Transfer.created_at.desc())
                .limit(30)
            )
        ]
        candidates = _candidates(db, people)
        db.commit()
    return {"household": alias.upper(), "items": items, "people": candidates, "admins": _admins(db)}


@router.get("/transfers/summary")
def summary(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """모든 가구, 최근 30일: 방법마다 옮김 · 옮기는 중 · 실패와, 끝까지 가지 못한 것이 멈춘 자리(FR-PLT-030)"""
    now = rows.now()
    seen = {m: {"done": 0, "moving": 0, "failed": 0} for m in METHOD_WORD}
    with bypass(db):
        items = db.scalars(
            sa.select(Transfer)
            .where(
                Transfer.created_at > now - timedelta(days=DAYS),
                Transfer.status.in_(("used", "received", "failed")),
                Transfer.method.is_not(None),
            )
            .order_by(Transfer.created_at.desc())
        ).all()
        for t in items:
            key = {"used": "done", "received": "moving"}.get(t.status, "failed")
            seen[t.method or "code"][key] += 1
        stuck = [
            row(db, t, now) | {"household": history.household(db, str(t.person_id))}
            for t in [t for t in items if t.status != "used"][:DAYS]
        ]
        db.commit()
    return {
        "days": DAYS,
        "methods": [{"method": m, "method_word": METHOD_WORD[m]} | n for m, n in seen.items()],
        "stuck": stuck,
    }


def _candidates(db: Session, people: list[str]) -> list[dict]:
    """옮길 수 있는 사람: 폰을 쓰는 사람(지금 폰 또는 풀린 폰이 있었던 사람)"""
    out = []
    for pid in people:
        d = db.scalar(
            sa.select(Device)
            .where(Device.person_id == pid, ~Device.token_hash.startswith("server-"))
            .order_by(Device.revoked_at.is_(None).desc(), Device.created_at.desc())
            .limit(1)
        )
        if d is not None:
            out.append(
                {
                    "person_id": str(pid),
                    "person": history.short("P", pid, 3),
                    "device": history.short("D", d.id, 2),
                    "role_word": DEVICE_ROLE.get(d.role or "", "폰"),
                    "revoked": d.revoked_at is not None,
                }
            )
    return out


def _check_ticket(db: Session, ref: str, person_id: str, people: list[str]) -> SupportTicket:
    """① 문의번호와 가구가 맞음 ② 관리 권한 보호자가 보낸 '가족 연결' 문의(옮길 사람 본인 문의도 됨)"""
    t = db.scalar(sa.select(SupportTicket).where(SupportTicket.ref_no == ref.strip().upper()))
    if t is None or str(t.person_id) not in people or t.category != "family":
        raise errors.fail(errors.ADMIN_TICKET_MISMATCH)
    sender = str(t.person_id)
    if sender != person_id:
        cl = TABLES["care_link"]
        perm = db.execute(
            sa.select(cl.c.permission).where(
                cl.c.guardian_id == sender, cl.c.person_id == person_id, cl.c.deleted_at.is_(None)
            )
        ).scalar()
        if perm != "manage":
            raise errors.fail(errors.ADMIN_TICKET_MISMATCH)
    return t


class CheckIn(BaseModel):
    ref_ticket: str = Field(min_length=3, max_length=16)
    person_id: str = Field(min_length=8, max_length=40)


@router.post("/households/{alias}/transfers/check")
def check(alias: str, body: CheckIn, _: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """1단계 전에 화면이 확인 ① ② 표시를 받는다(감사 없음, 읽기만)"""
    with bypass(db):
        people = members(db, _root_of_alias(db, alias))
        t = db.scalar(sa.select(SupportTicket).where(SupportTicket.ref_no == body.ref_ticket.strip().upper()))
        same = t is not None and str(t.person_id) in people and body.person_id in people
        try:
            _check_ticket(db, body.ref_ticket, body.person_id, people)
            ok2 = True
        except errors.DanaError:
            ok2 = False
        sender = history.short("P", t.person_id, 3) if same and t is not None else None
        db.rollback()
    return {"household_ok": same, "permission_ok": same and ok2, "sender": sender}


class ManualIn(BaseModel):
    ref_ticket: str = Field(min_length=3, max_length=16)
    person_id: str = Field(min_length=8, max_length=40)
    reason: str = Field(default="", max_length=500)


@router.post("/households/{alias}/transfers/manual", status_code=201)
def step1(alias: str, body: ManualIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    reason = (body.reason or "").strip()
    if not reason:
        raise errors.fail(errors.ADMIN_NEED_REASON)
    now = rows.now()
    with bypass(db):
        people = members(db, _root_of_alias(db, alias))
        if body.person_id not in people:
            raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
        ticket = _check_ticket(db, body.ref_ticket, body.person_id, people)
        old = db.scalar(
            sa.select(Device)
            .where(Device.person_id == body.person_id, ~Device.token_hash.startswith("server-"))
            .order_by(Device.revoked_at.is_(None).desc(), Device.created_at.desc())
            .limit(1)
        )
        # 같은 사람에게 열린 수동 옮기기는 하나만
        db.execute(
            sa.update(Transfer)
            .where(Transfer.person_id == body.person_id, Transfer.status.in_(("pending", "open")))
            .values(status="cancelled")
        )
        t = Transfer(
            person_id=body.person_id,
            from_device_id=str(old.id) if old else None,
            method="manual",
            status="pending",
            expires_at=now + timedelta(hours=transfers.hours(db)),
            note=reason[:80],
            ref_ticket=ticket.ref_no,
            step1_by=admin.id,
            step1_at=now,
        )
        db.add(t)
        db.flush()
        out = row(db, t, now)
    record(db, admin, action="transfer_step1", target=ticket.ref_no, reason=reason, ok=True)
    db.commit()
    return out


class ActIn(BaseModel):
    reason: str = Field(default="", max_length=500)


def _get(db: Session, tid: str) -> Transfer:
    try:
        t = db.get(Transfer, tid)
    except Exception:  # noqa: BLE001 — uuid가 아닌 값
        t = None
    if t is None or t.method != "manual":
        raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
    return t


@router.post("/transfers/{tid}/approve")
def step2(tid: str, body: ActIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    reason = (body.reason or "").strip()
    if not reason:
        raise errors.fail(errors.ADMIN_NEED_REASON)
    now = rows.now()
    with bypass(db):
        t = _get(db, tid)
        if t.status != "pending":
            raise errors.fail(errors.ADMIN_STEP_STATE)
        alone = _admins(db) < 2
        if not alone and t.step1_by == admin.id:
            raise errors.fail(errors.ADMIN_STEP_OTHER)
        ready = rows._aware(t.step1_at or now) + WAIT
        if alone and t.step1_by == admin.id and now < ready:
            raise errors.fail(errors.ADMIN_STEP_WAIT, after=history.as_iso(ready))
        code = transfers.free_code(db, now)
        t.code_hash = transfers._h(code)
        t.status = "open"
        t.expires_at = now + timedelta(hours=transfers.hours(db))
        t.step2_by = admin.id
        t.step2_at = now
        t.review_needed = t.step1_by == admin.id
        old = db.get(Device, t.from_device_id) if t.from_device_id else None
        if old is not None and old.revoked_at is None:  # 분실 폰은 바로 끊는다(해제와 같음)
            old.revoked_at = now
            old.revoke_reason = "transfer"
            old.push_token = None
        ticket = db.scalar(sa.select(SupportTicket).where(SupportTicket.ref_no == t.ref_ticket))
        if ticket is not None:
            support.operator_reply(
                db,
                str(ticket.id),
                "새 폰으로 옮길 준비가 됐어요. 새 폰의 '새 폰으로 옮겨오기' 화면 번호 칸에 아래 번호를 넣어 주세요.\n"
                f"옮기기 번호: {code}\n{transfers.hours(db)}시간 동안 한 번 쓸 수 있어요. 예전 폰은 로그아웃됐어요.",
            )
            db.flush()
            support.push_owner(db, str(ticket.person_id))
        out = row(db, t, now)
    record(db, admin, action="transfer_step2", target=t.ref_ticket, reason=reason, ok=True)
    db.commit()
    return out


@router.post("/transfers/{tid}/cancel")
def cancel(tid: str, body: ActIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    reason = (body.reason or "").strip()
    if not reason:
        raise errors.fail(errors.ADMIN_NEED_REASON)
    now = rows.now()
    with bypass(db):
        t = _get(db, tid)
        if t.status not in ("pending", "open"):
            raise errors.fail(errors.ADMIN_STEP_STATE)
        t.status = "cancelled"
        out = row(db, t, now)
    record(db, admin, action="transfer_cancel", target=t.ref_ticket, reason=reason, ok=True)
    db.commit()
    return out


@router.post("/transfers/{tid}/review")
def review(tid: str, body: ActIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """사후 검토 끝: 같은 사람이 두 단계를 한 옮기기를 나중에 다시 보고 표시를 지운다(감사에 남음)"""
    reason = (body.reason or "").strip()
    if not reason:
        raise errors.fail(errors.ADMIN_NEED_REASON)
    now = rows.now()
    with bypass(db):
        t = _get(db, tid)
        if not t.review_needed or t.reviewed_at is not None:
            raise errors.fail(errors.ADMIN_STEP_STATE)
        t.reviewed_by = admin.id
        t.reviewed_at = now
        out = row(db, t, now)
    record(db, admin, action="transfer_review", target=t.ref_ticket, reason=reason, ok=True)
    db.commit()
    return out
