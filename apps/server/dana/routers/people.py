"""사람·챙김·초대 (도메인: 가족 FAM). 화면 OGN · OP1–OP11 · OF1 · OG2 · K1."""

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import errors, people
from ..access import Actor, current_actor, require_person
from ..db import get_db
from ..deps import current_device
from ..models import Device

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
