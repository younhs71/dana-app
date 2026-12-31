"""사람·챙김·초대 (도메인: 가족 FAM). 화면 OGN · OP1–OP11 · OF1 · OG2 · K1."""

import uuid
from typing import Any, Literal

import sqlalchemy as sa
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import alerts, erase, errors, idle, invites_account, people, record_lines, rows
from ..access import Actor, bypass, current_actor, require_person
from ..alerts import _guardian_name
from ..db import get_db
from ..deps import current_device
from ..models import Device
from ..schema import TABLES

router = APIRouter(prefix="/v1", tags=["people"])


class PersonIn(BaseModel):
    id: str | None = None
    display_name: str = Field(min_length=1, max_length=40)
    birth_year: int | None = Field(default=None, ge=1900, le=2100)
    relation: Literal["self", "child", "parent", "spouse", "other"] = "child"
    phone_kind: Literal["own", "child", "none"] = "none"
    time_zone: str = "Asia/Seoul"
    # B-5(12/13 재결정): 이 사람이 나(보호자)를 부르는 말. 챙길 사람을 더할 때(OGN · GM4) 필수로 받는다
    guardian_name: str | None = Field(default=None, min_length=1, max_length=20)


class PersonOut(BaseModel):
    person_id: str


class InviteIn(BaseModel):
    person_id: str
    role: Literal["guardian_phone", "patient_phone"]
    permission: Literal["manage", "view"] | None = None
    # R-03: 초대에 담는 관계(엄마 · 아빠 …). 받은 폰 OGM의 처음 값
    relation: str | None = Field(default=None, max_length=20)
    # IDN-4 Google 주소로 초대: 있으면 링크 · 코드를 만들지 않는다. 원문은 저장하지 않는다
    target_email: str | None = Field(default=None, min_length=3, max_length=254)
    # F2 약 알림: 기록이 없을 때만(기본) · 매번 · 받지 않음
    alert_mode: Literal["missed", "every", "off"] | None = None


class KeyIn(BaseModel):
    """받은 초대를 여는 열쇠: 카카오톡 등으로 받은 링크 또는 6자리 코드"""

    link_token: str | None = None
    code: str | None = Field(default=None, pattern=r"^\d{6}$")
    # 정의 v4.2 1.1: 들어온 길이 기대하는 초대 역할(환자 길 = patient_phone, 보호자 길 = guardian_phone). 없으면 둘 다
    expect: Literal["guardian_phone", "patient_phone"] | None = None


@router.post("/me/person", status_code=201, response_model=PersonOut)
def create_me(
    body: PersonIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> PersonOut:
    """이 폰의 첫 사람(본인). 보호자가 먼저 자기를 만들고 다른 사람을 더한다(OGN)."""
    if actor.person_id:
        raise errors.fail(errors.PERSON_ALREADY)
    data = body.model_dump() | {"relation": "self", "phone_kind": "own"}
    data["id"] = data["id"] or people._new_id()
    pid = people.create_person(db, actor, data, guardian_id=data["id"])
    people.attach_device(db, device, pid, "guardian_phone")
    db.commit()
    return PersonOut(person_id=pid)


@router.post("/people", status_code=201, response_model=PersonOut)
def create_other(body: PersonIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> PersonOut:
    """챙길 사람을 더한다. 폰이 없어도 된다(FR-SHR-007). 만든 보호자는 관리 권한."""
    me = require_person(actor)
    # 설계 v4.1 R-01 · R-02: 보호자 1명은 환자 1명만, 환자는 다른 사람의 보호자가 될 수 없다
    fixed = people.role_fixed(db, actor)
    if fixed or actor.is_guardian:
        raise errors.fail(errors.ROLE_FIXED, role=fixed or "보호자")
    pid = people.create_person(db, actor, body.model_dump(), guardian_id=me)
    db.commit()
    return PersonOut(person_id=pid)


@router.post("/invites", status_code=201)
def create_invite(body: InviteIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """역할을 담은 초대(링크 7일·1회, 코드 10분). 토큰과 코드는 이 응답에서만 보인다."""
    require_person(actor)
    if body.target_email is not None:
        out = invites_account.create(
            db, actor, body.person_id, body.role, body.target_email, body.relation, body.alert_mode
        )
        return _signal(db, actor, out)
    out = people.create_invite(db, actor, body.person_id, body.role, body.permission, body.relation, body.alert_mode)
    db.commit()
    return out


def _signal(db: Session, actor: Actor, out: dict) -> dict:
    """저장하고, 상대 폰에 '소식 있음' 신호(내용 없음)"""
    db.commit()
    if actor.notify:
        alerts.ping(db, actor.notify)
        db.commit()  # push_log
    return out


# ── Google 주소로 초대(IDN-4): 받은 초대 · 수락 · 마지막 확인. 토큰은 본문으로만 받는다 ─────────


class ProofIn(BaseModel):
    # 사람 없는 폰(처음 들어온 가족)이나 맞춤 값이 없는 옛 가입자만 준다
    id_token: str | None = Field(default=None, min_length=10, max_length=4096)


class AccountAcceptIn(ProofIn):
    # 이미 등록해 둔 환자가 있는 보호자: 초대한 환자와 같은 사람인가
    same_person: bool | None = None
    # XM: 수락하는 쪽에서 본 내 기록(mine) · 상대 기록(theirs)
    pick: Literal["mine", "theirs"] | None = None


class AcceptIn(KeyIn, AccountAcceptIn):
    # 보낸 사람에게 보일 내 이름(OGL). 이미 이름이 있는 폰은 비운다
    name: str | None = Field(default=None, max_length=20)
    # 보낸 쪽 마지막 확인을 아는 화면(명세 v4.54)이라는 표시. 옛 화면은 받자마자 이어진 줄 알기 때문에 받지 않는다
    confirm_step: bool = False


class CancelIn(BaseModel):
    unaccepted: bool = False  # 연결 관리 '취소': 그새 수락된 초대면 취소하지 않는다


class ConfirmIn(BaseModel):
    pick: Literal["mine", "theirs"] | None = None


@router.post("/invites/inbox")
def invite_inbox(body: ProofIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """앱을 열 때 · X7L: 내게 온 초대(OGA) · 확인을 기다리는 초대 · 내가 보낸 초대(ACK)"""
    out = invites_account.inbox(db, actor, body.id_token)
    db.commit()
    return out


@router.post("/invites/{invite_id}/accept")
def accept_account_invite(
    invite_id: uuid.UUID, body: AccountAcceptIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)
) -> dict:
    """OGA [수락] · XM [이 기록으로 연결하기]. 보낸 쪽이 확인하기 전에는 아무 기록도 열리지 않는다"""
    out = invites_account.accept(
        db, actor, str(invite_id), id_token=body.id_token, same_person=body.same_person, pick=body.pick
    )
    return _signal(db, actor, out)


@router.post("/invites/{invite_id}/decline", status_code=204)
def decline_account_invite(
    invite_id: uuid.UUID, body: ProofIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)
) -> None:
    """OGA [모르는 사람이에요]"""
    invites_account.decline(db, actor, str(invite_id), body.id_token)
    db.commit()


@router.post("/invites/{invite_id}/cancel", status_code=204)
def cancel_account_invite(
    invite_id: uuid.UUID, body: CancelIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)
) -> None:
    """X7L [취소] · ACK [아니에요]"""
    require_person(actor)
    invites_account.cancel(db, actor, str(invite_id), unaccepted=body.unaccepted)
    db.commit()


@router.post("/invites/{invite_id}/confirm")
def confirm_account_invite(
    invite_id: uuid.UUID, body: ConfirmIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)
) -> dict:
    """ACK [맞아요, 연결해요] · XMC [다른 기록으로 할게요]"""
    require_person(actor)
    return _signal(db, actor, invites_account.confirm(db, actor, str(invite_id), body.pick))


@router.get("/invites/{invite_id}/state")
def account_invite_state(
    invite_id: uuid.UUID, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)
) -> dict:
    """수락한 폰이 기다리는 동안: waiting / linked / cancelled / expired"""
    return invites_account.state(db, actor, str(invite_id))


@router.post("/invites/{invite_id}/link")
def renew_invite_link(
    invite_id: uuid.UUID, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)
) -> dict:
    """X7L [다시 보내기]: 같은 초대에 새 링크(기한도 새로). 앞에 보낸 링크 · 코드는 못 쓴다."""
    require_person(actor)
    out = people.renew_link(db, actor, str(invite_id))
    db.commit()
    return out


@router.post("/invites/{invite_id}/code")
def renew_invite_code(
    invite_id: uuid.UUID, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)
) -> dict:
    """OP11q · OF1 · F2 '새 코드 받기': 같은 초대에 새 6자리 코드(10분). 링크는 그대로."""
    require_person(actor)
    out = people.renew_code(db, actor, str(invite_id))
    db.commit()
    return out


def _find(db: Session, device: Device, body: KeyIn) -> Any:
    if not body.link_token and not body.code:
        raise errors.fail(errors.INVALID_REQUEST)
    row = people.find_invite(db, device, link_token=body.link_token, code=body.code, expect=body.expect)
    if row.role == "patient_phone":
        people.refuse_kid_on_iphone(db, device, str(row.person_id))
    return row


@router.post("/invites/preview")
def preview_invite(
    body: KeyIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """OGL: 받아들이기 전 초대 내용 미리보기(읽기만). 이 폰이 이미 수락한 링크면 state = waiting(OGAw로)."""
    waiting = invites_account.waiting_here(db, actor, body.link_token)
    if waiting:
        return waiting
    return {**invites_account.preview(db, _find(db, device, body)), "state": "open"}


@router.post("/invites/accept")
def accept_invite(
    body: AcceptIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    """OGL [수락]. 아이 폰만 바로 이어지고(person_id · me …), 나머지는 state = waiting / ask_same / choose"""
    waiting = invites_account.waiting_here(db, actor, body.link_token)
    if waiting:
        return {"state": "waiting", "invite_id": waiting["invite_id"]}
    row = _find(db, device, body)
    if people.joins_at_once(db, row):
        out = people.accept_child_phone(db, actor, device, row)
        db.commit()
        return out
    if not body.confirm_step:
        raise errors.fail(errors.INVITE_OLD_APP)
    out = invites_account.accept_link(
        db, actor, row, name=body.name, id_token=body.id_token, same_person=body.same_person, pick=body.pick
    )
    return _signal(db, actor, out)


@router.post("/invites/decline", status_code=204)
def decline_invite(
    body: KeyIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> None:
    """OGL [모르는 사람이에요]: 초대가 닫혀 같은 링크 · 코드로는 아무도 못 들어온다"""
    invites_account.decline_link(db, actor, _find(db, device, body))
    db.commit()


# ── 가족 권한 바꾸기·빼기 · 모두 지우기(1.5) ──────────────────────────────────


class PermissionIn(BaseModel):
    permission: Literal["manage", "view"]


class EraseIn(BaseModel):
    # 화면에서 한 번 더 확인했다는 표시(실수로 부른 요청을 막는다)
    confirm: Literal[True]


@router.put("/people/{person_id}/guardians/{guardian_id}", status_code=204)
def change_permission(
    person_id: uuid.UUID,
    guardian_id: uuid.UUID,
    body: PermissionIn,
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> None:
    """X3 대신 적기 켬(manage) ↔ 끔(view). 바꾸는 사람은 환자 본인(아이 폰 · 가상 환자면 대신 적기 켠 보호자),
    대신 적기가 켜진 가족이 한 명은 남아야 한다(설계 v4.0 2.1 · 2.2)."""
    require_person(actor)
    erase.set_permission(db, actor, str(person_id), str(guardian_id), body.permission)
    db.commit()


_STYLE_KO = {"push": "푸시", "alarm": "알람"}


class AlertStyleIn(BaseModel):
    style: Literal["push", "alarm"]


def _my_alert_rows(db: Session, actor: Actor, person_id: str) -> list[Any]:
    """이 사람에 대해 내가 받는 알림 줄(지운 줄 빼고). 볼 수 없는 사람이면 403"""
    require_person(actor)
    if person_id == actor.person_id or not actor.can_read(person_id):
        raise errors.fail(errors.FORBIDDEN)
    ap = TABLES["alert_pref"]
    with bypass(db):
        return list(
            db.execute(
                sa.select(ap).where(
                    ap.c.person_id == person_id, ap.c.receiver_id == actor.person_id, ap.c.deleted_at.is_(None)
                )
            ).all()
        )


@router.get("/people/{person_id}/alert-style")
def get_alert_style(person_id: uuid.UUID, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """GM8 알림 방식(설계 v4.0 2장): 이 사람 알림을 내 폰에서 푸시로 받나 알람으로 받나. 줄이 없으면 push"""
    found = _my_alert_rows(db, actor, str(person_id))
    styles = {r.style for r in found}
    return {"style": "alarm" if "alarm" in styles else "push"}


@router.put("/people/{person_id}/alert-style", status_code=204)
def put_alert_style(
    person_id: uuid.UUID, body: AlertStyleIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)
) -> None:
    """GM8 알림 방식 바꾸기: 받는 보호자 본인만(보기만 가족도 자기 알림은 고친다). 그 사람의 내 알림 줄 모두에 같은 값.
    알람(전체 화면 · 울림)으로 실제 울리는 것은 새 APK부터(AND-ALARM-02)"""
    found = _my_alert_rows(db, actor, str(person_id))
    if not found:
        raise errors.fail(errors.NOT_LINKED)
    was = "alarm" if any(r.style == "alarm" for r in found) else "push"
    with bypass(db):
        # 명세 v4.28 #12: '엄마 알림 방식: 푸시 → 알람'(환자와 그 보호자에게만)
        if was != body.style:
            record_lines.post(
                db,
                str(person_id),
                "role",
                actor_person=actor.person_id,
                actor_device=actor.device_id,
                target=str(actor.person_id),
                what=f"{_guardian_name(db, str(person_id), str(actor.person_id))} 알림 방식",
                before=_STYLE_KO[was],
                after=_STYLE_KO[body.style],
            )
        for r in found:
            if r.style != body.style:
                rows.update(
                    db,
                    "alert_pref",
                    str(r.id),
                    {"style": body.style},
                    version=r.version,
                    actor_person=actor.person_id,
                    actor_device=actor.device_id,
                    person_id=str(person_id),
                )
    db.commit()


@router.delete("/people/{person_id}/guardians/{guardian_id}", status_code=204)
def remove_guardian(
    person_id: uuid.UUID,
    guardian_id: uuid.UUID,
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> None:
    """X3 가족 빼기 · 그만 보기(자기 연결). 그 가족의 이 사람 알림 설정도 지운다."""
    require_person(actor)
    erase.remove_guardian(db, actor, str(person_id), str(guardian_id))
    db.commit()


@router.post("/people/{person_id}/erase")
def erase_person(
    person_id: uuid.UUID, body: EraseIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)
) -> dict:
    """X7 기록 모두 지우기: 바로 아무도 못 보고, 30일 뒤 실제로 지운다(보안설계서 10장)."""
    require_person(actor)
    with bypass(db):
        near = alerts.phones_of(db, erase._around(db, [str(person_id)]), actor.device_id)
    after = erase.erase(db, actor, str(person_id))
    db.commit()
    alerts.signal(db, near)
    db.commit()  # push_log
    return {"erase_after": rows.to_json("timestamptz", after)}


class ResetIn(BaseModel):
    # X7e2에서 '되살릴 수 없다는 것을 알아요'를 체크하고 눌렀다는 표시
    confirm: Literal[True]
    # X7e에서 본 '같이 지워져요' 사람들. 지금과 다르면 지우지 않고 FAM0017
    together: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    # 아이폰 X7e '모임에 쓴 말과 글도 지우기'를 켰나. 안 보내면(안드로이드 · 옛 화면) 지금처럼 남긴다
    drop_words: bool = False


@router.get("/me/reset")
def reset_preview(actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """X7e 앱/프로필 초기화 첫 확인에 보일 실제 값(읽기만)"""
    return erase.reset_preview(db, actor)


@router.post("/me/reset")
def reset_me(body: ResetIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """X7e2 [모두 지우고 다시 시작]: 나와, 나 혼자 챙기던 폰 없는 환자 · 아이를 지운다. 되살리는 길은 없다"""
    after, phones = erase.reset(db, actor, [str(x) for x in body.together], drop_words=body.drop_words)
    db.commit()
    alerts.signal(db, phones)
    db.commit()  # push_log
    return {"erase_after": rows.to_json("timestamptz", after)}


@router.get("/me/left")
def left_by(actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """G5e: 챙기던 가족이 없어진 보호자 폰인가 · 기록을 지운 가족 이름"""
    return erase.left_by(db, actor)


@router.post("/me/opened", status_code=204)
def opened(device: Device = Depends(current_device), db: Session = Depends(get_db)) -> None:
    """앱 화면을 열었다(FR-PLT-022). 푸시로 저절로 깨어난 것은 부르지 않는다"""
    idle.opened(db, device)
    db.commit()


@router.get("/people/{person_id}/phones")
def person_phones(person_id: uuid.UUID, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """C11 '아이 폰 잇기': 그 사람의 폰(환자 폰)이 이어져 있는지만. 기기 정보는 주지 않는다."""
    if not actor.can_read(str(person_id)):
        raise errors.fail(errors.FORBIDDEN)
    dev = (
        db.query(Device)
        .filter(
            Device.person_id == str(person_id),
            Device.role == "patient_phone",
            Device.revoked_at.is_(None),
            Device.moving_until.is_(None),
        )
        .order_by(Device.created_at.desc())
        .first()
    )
    # F8 가족 화면 '하늘이 폰 · 이어짐(언제)': 이은 때·마지막으로 본 때만(기기 정보 없음)
    # I-010: 이은 때 = 그 폰이 초대를 받은 시각(코드·링크). 기기 등록 시각(앱 처음 켠 때)이 아니다
    linked = dev.created_at if dev else None
    if dev is not None:
        inv = TABLES["invite"]
        with bypass(db):
            used = db.execute(
                sa.select(inv.c.used_at)
                .where(inv.c.used_device == dev.id, inv.c.status == "used")
                .order_by(inv.c.used_at.desc())
            ).scalar()
        linked = used or linked
    return {
        "patient_phone": dev is not None,
        "linked_at": rows.to_json("timestamptz", linked) if linked else None,
        "last_seen_at": rows.to_json("timestamptz", dev.last_seen_at) if dev and dev.last_seen_at else None,
    }
