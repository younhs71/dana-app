"""조치와 감사 기록(SRV-ADM-03 일부 · SRV-ADM-04 일부 · 화면 F1-3). 정해진 조치 셋만, 이유 필수, 결과까지 감사.

1. 동기화 신호 다시 보내기: 이 기기에만 FCM 신호 한 번(기록 내용은 오가지 않음) → push_log · 사건 단계 'resync'.
2. SC12 다시 허용: 그 사람의 scenario_state(SC12).last_key를 비워
   다음 앱 실행 때 '알림이 늦게 올 수 있어요'가 다시 뜬다.
3. 개선 등록: 감사 + 운영자 메일만(희성님 12/13 카드 A). 개선요청대장 번호(I-)는 개발 스레드가 대장에 옮길 때 붙인다.
"""

from datetime import UTC, datetime

import sqlalchemy as sa
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import alerts, crypto, errors, history, mailer, phone_model, push, rows
from ...access import bypass
from ...code_word import Words
from ...db import get_db
from ...models import AdminAudit, AdminUser, Device
from ...schema import TABLES
from .auth import ROLE_WORD, Admin, current_admin, record
from .events import event_alias

router = APIRouter()
DEVICE_ROLE = {"patient_phone": "환자 폰", "guardian_phone": "보호자 폰"}


class ActIn(BaseModel):
    reason: str = Field(default="", max_length=500)
    event_id: str | None = Field(default=None, max_length=80)


def _device(db: Session, device_id: str) -> Device:
    try:
        dev = db.get(Device, device_id)
    except Exception:  # noqa: BLE001 — uuid가 아닌 값
        dev = None
    if dev is None or dev.token_hash.startswith("server-"):
        raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
    return dev


def _need(reason: str) -> str:
    if not reason or not reason.strip():
        raise errors.fail(errors.ADMIN_NEED_REASON)
    return reason.strip()


def _pull(dev: Device) -> dict:
    return {"last_pull_seq": dev.last_pull_seq, "last_pull_at": history.as_iso(dev.last_pull_at)}


def audit_rows(db: Session, targets: set[str], limit: int = 20) -> list[dict]:
    q = (
        sa.select(AdminAudit, AdminUser.alias, AdminUser.role)
        .join(AdminUser, AdminUser.id == AdminAudit.admin_id)
        .where(AdminAudit.target.in_(targets))
        .order_by(AdminAudit.at.desc())
        .limit(limit)
    )
    words = Words(db)
    return [
        {
            "at": history.as_iso(a.at),
            "who": alias,
            "role_word": ROLE_WORD.get(role, "관리자"),
            "action": a.action,
            "action_word": words.audit_action(a.action),
            "target": a.target,
            "target_word": words.audit_target(a.action, a.target),
            "reason": a.reason,
            "reason_word": words.audit_reason(a.action, a.reason, a.target),
            "result": a.result,
        }
        for a, alias, role in db.execute(q)
    ]


@router.get("/devices/{device_id}")
def device(
    device_id: str,
    event_id: str | None = Query(None, alias="event", max_length=80),
    _: Admin = Depends(current_admin),
    db: Session = Depends(get_db),
) -> dict:
    dev = _device(db, device_id)
    alias = history.short("D", dev.id, 2)
    person = history.short("P", dev.person_id, 3) if dev.person_id else None
    targets = {alias, *([person] if person else []), *([event_alias(event_id)] if event_id else [])}
    with bypass(db):
        household = history.household(db, str(dev.person_id)) if dev.person_id else None
        db.commit()
    return {
        "device_id": str(dev.id),
        "device": alias,
        "role_word": DEVICE_ROLE.get(dev.role or "", "폰"),
        "person_id": str(dev.person_id) if dev.person_id else None,
        "person": person,
        "household": household,
        "model_name": phone_model.name_of(db, dev.phone_model),
        "revoked": dev.revoked_at is not None,
        "revoked_at": history.as_iso(dev.revoked_at),
        "revoke_word": Words(db).word("device.revoke_reason", dev.revoke_reason) if dev.revoke_reason else None,
        "has_push": dev.push_token is not None,
        **_pull(dev),
        "audit": audit_rows(db, targets),
    }


@router.get("/devices/{device_id}/pull")
def pull_state(device_id: str, _: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """신호를 보낸 뒤 화면이 몇 번 물어 '받아 감'을 보여 준다"""
    return _pull(_device(db, device_id))


@router.post("/devices/{device_id}/resync")
def resync(device_id: str, body: ActIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    reason = _need(body.reason)
    dev = _device(db, device_id)
    alias = history.short("D", dev.id, 2)
    fcm = push.tester()
    ok, why = False, "no_fcm"
    if fcm is not None and dev.push_token and dev.person_id and dev.revoked_at is None:
        try:
            with bypass(db):
                keys = crypto.keys_for(db, str(dev.person_id), create=False)
            token = crypto.decrypt(keys, "device", "push_token", str(dev.id), bytes(dev.push_token))
            ok, why = fcm.try_send(token, "sync")
        except Exception as e:  # noqa: BLE001 — 키가 없으면(파기됨) 보내지 못함
            ok, why = False, type(e).__name__
    elif fcm is not None:
        why = "no_token" if not dev.push_token else "revoked"
    log_row = history.push_logged(db, str(dev.id), "resync", ok, why, body.event_id)
    if body.event_id:
        history.trace(db, body.event_id, "resync", device_id=str(dev.id), ok=ok, ref=f"push_log {log_row.id[:8]}")
    record(db, admin, action="resync", target=alias, reason=reason, ok=ok)
    word = Words(db).reason("push_log.reason", why)
    db.commit()
    return {"ok": ok, "reason": why, "reason_word": word, "at": history.as_iso(log_row.at), **_pull(dev)}


class ResetIn(ActIn):
    code: str = Field(default="SC12", pattern="^SC12$")


@router.post("/people/{person_id}/scenario-reset")
def scenario_reset(
    person_id: str, body: ResetIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    reason = _need(body.reason)
    alias = history.short("P", person_id, 3)
    st = TABLES["scenario_state"]
    with bypass(db):
        row = db.execute(
            sa.select(st).where(st.c.person_id == person_id, st.c.scenario_code == body.code, st.c.deleted_at.is_(None))
        ).first()
        if row is None:
            p = TABLES["person"]
            if db.execute(sa.select(p.c.id).where(p.c.id == person_id)).first() is None:
                raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
            ok = True  # 아직 한 번도 나가지 않음 = 이미 허용
        else:
            n = rows.update(
                db,
                "scenario_state",
                str(row.id),
                {"last_key": None},
                version=row.version,
                actor_person=person_id,
                actor_device=alerts.system_device(db),
                person_id=person_id,
            )
            ok = n == 1
    record(db, admin, action="scenario_reset", target=alias, reason=reason, ok=ok)
    db.commit()
    return {"ok": ok}


@router.post("/devices/{device_id}/improve")
def improve(device_id: str, body: ActIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """개선 등록: 감사 + 운영자 메일. 번호는 개발 스레드가 개선요청대장에 옮길 때 붙인다"""
    reason = _need(body.reason)
    dev = _device(db, device_id)
    alias = history.short("D", dev.id, 2)
    target = event_alias(body.event_id) if body.event_id else alias
    record(db, admin, action="improve_register", target=target, reason=reason, ok=True)
    db.commit()
    at = datetime.now(UTC)
    mailed = mailer.send(
        "[다나] 개선 등록 요청(실행 이력)",
        f"사건 {target} · 기기 {alias} · {admin.alias}\n이유: {reason}\n"
        f"구분: 개선 · 발견: 운영(실행 이력) · {history.as_iso(at)}\n개선요청대장에 옮기고 번호를 붙여 주세요.",
    )
    return {"ok": True, "mailed": mailed}


class RevokeIn(BaseModel):
    reason: str = Field(default="", max_length=500)


@router.post("/devices/{device_id}/revoke")
def revoke_device(
    device_id: str, body: RevokeIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    """기기 해제(F-03 · 관리자 6번 분실 기기 해제의 서버 쪽). 옛 /admin에서 옮김(A4 제안 6, 화면은 A3).

    이유는 꼭 적고(개인정보 말고 문의 번호 등) 감사에 남는다.
    풀린 폰은 다음 요청에서 DEV0003을 받아 폰 사본을 지우고 O00r.
    """
    reason = _need(body.reason)
    dev = _device(db, device_id)
    if dev.revoked_at is None:
        dev.revoked_at = datetime.now(UTC)
        dev.revoke_reason = "admin"
        dev.push_token = None
    record(db, admin, action="device_revoke", target=history.short("D", dev.id, 2), reason=reason, ok=True)
    db.commit()
    return {"device_id": str(dev.id), "revoked": True}
