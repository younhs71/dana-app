"""사람·챙김·초대 (도메인: 가족 FAM). 화면 OGN · OP1–OP11 · OF1 · OG2 · K1."""

import uuid
from typing import Literal

import sqlalchemy as sa
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import alerts, erase, errors, guardian, people, rows
from ..access import Actor, bypass, current_actor, require_person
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


class PersonOut(BaseModel):
    person_id: str


class InviteIn(BaseModel):
    person_id: str
    role: Literal["guardian_phone", "patient_phone"]
    permission: Literal["manage", "view"] | None = None


class AcceptIn(BaseModel):
    link_token: str | None = None
    code: str | None = Field(default=None, pattern=r"^\d{6}$")
    # 보호자 폰이 처음 들어올 때 자기 사람(부르는 이름)
    me: PersonIn | None = None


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
    pid = people.create_person(db, actor, body.model_dump(), guardian_id=me)
    db.commit()
    return PersonOut(person_id=pid)


@router.post("/invites", status_code=201)
def create_invite(body: InviteIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """역할을 담은 초대(링크 7일·1회, 코드 10분). 토큰과 코드는 이 응답에서만 보인다."""
    require_person(actor)
    out = people.create_invite(db, actor, body.person_id, body.role, body.permission)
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


@router.post("/invites/accept")
def accept_invite(
    body: AcceptIn,
    device: Device = Depends(current_device),
    actor: Actor = Depends(current_actor),
    db: Session = Depends(get_db),
) -> dict:
    if not body.link_token and not body.code:
        raise errors.fail(errors.INVALID_REQUEST)
    out = people.accept_invite(
        db, actor, device, link_token=body.link_token, code=body.code, me=body.me.model_dump() if body.me else None
    )
    db.commit()
    return out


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
    """X3 권한 바꾸기: 보기만 ↔ 같이 기록. 같이 기록하는 가족이 한 명은 남아야 한다."""
    require_person(actor)
    erase.set_permission(db, actor, str(person_id), str(guardian_id), body.permission)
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
    after = erase.erase(db, actor, str(person_id))
    db.commit()
    return {"erase_after": rows.to_json("timestamptz", after)}


@router.post("/people/{person_id}/call")
def call_family(person_id: uuid.UUID, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """S11 보호자 부르기: 같이 보는 가족 폰에 '찾아요'(아픈 곳 이름 없음). 본인 폰만."""
    if actor.allowed.get(str(person_id)) != "self":
        raise errors.fail(errors.FORBIDDEN)
    fam = guardian.call_family(db, str(person_id), actor.device_id, rows.now())
    db.commit()
    return {"sent": alerts.ping(db, fam), "family": len(fam)}


@router.get("/people/{person_id}/phones")
def person_phones(person_id: uuid.UUID, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """C11 '아이 폰 잇기': 그 사람의 폰(환자 폰)이 이어져 있는지만. 기기 정보는 주지 않는다."""
    if not actor.can_read(str(person_id)):
        raise errors.fail(errors.FORBIDDEN)
    dev = (
        db.query(Device)
        .filter(Device.person_id == str(person_id), Device.role == "patient_phone", Device.revoked_at.is_(None))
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
