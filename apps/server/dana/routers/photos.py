"""프로필 사진(B4 v4.69 X7p · X7c · X7cs · X7L, 명세 v4.63, 희성님 12/26 14:22 '서버에 저장해 가족 폰에도 보이기').

- 올리기 · 빼기는 본인만(PUT · DELETE /v1/me/photo). 폰이 256×256 · 30KB 이하 JPEG로 줄여 base64로 보낸다.
  서버는 JPEG 머리 · 크기만 보고(40KB 넘으면 거절), 그 사람 봉투 키로 암호화해 둔다(E).
- 건강 정보 · 국외 이전 동의를 거둔 사람(혼자만 볼게요)은 올리지 못한다(동의 문구 v4.7 ①).
- 읽기: 본인 · 내가 챙기는 사람 · 그 사람을 같이 챙기는 가족 · 나를 챙기는 가족(GET /v1/photos, /v1/photos/{id}).
  목록은 고친 시각만 주고, 폰은 바뀐 사람 사진만 받아 둔다(폰 DB 사본 · APK 영향 없음).
"""

import base64
import binascii
import uuid
from datetime import datetime

import sqlalchemy as sa
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import crypto, errors, rows
from ..access import Actor, bypass, current_actor, require_person
from ..db import get_db
from ..models import PersonPhoto
from ..schema import TABLES

router = APIRouter(prefix="/v1", tags=["photos"])

# 폰은 30KB 이하로 줄인다. 여유를 두고 40KB까지만 받는다
MAX_BYTES = 40 * 1024


class PhotoIn(BaseModel):
    jpeg: str = Field(min_length=8, max_length=MAX_BYTES * 2)


def _iso(t: datetime | None) -> str | None:
    return t.isoformat() if t else None


def _withdrawn(db: Session, pid: str) -> bool:
    """건강 정보(①) 또는 국외 이전(②) 동의의 마지막 줄이 거둠이면 True(동의 줄이 아예 없으면 거둔 게 아님)"""
    c = TABLES["consent"]
    latest: dict[str, bool] = {}
    for kind, granted in db.execute(
        sa.select(c.c.kind, c.c.granted).where(c.c.person_id == pid).order_by(c.c.at, c.c.seq)
    ):
        latest[kind] = bool(granted)
    return latest.get("sensitive") is False or latest.get("overseas") is False


def visible(db: Session, actor: Actor) -> set[str]:
    """이 폰이 사진을 볼 수 있는 사람: 허용 사람(본인 · 챙기는 사람) + 그 사람들을 챙기는 가족"""
    seen = set(actor.allowed)
    if not seen:
        return seen
    cl = TABLES["care_link"]
    with bypass(db):
        for (gid,) in db.execute(
            sa.select(cl.c.guardian_id).where(cl.c.person_id.in_(list(seen)), cl.c.deleted_at.is_(None))
        ):
            seen.add(str(gid))
    return seen


def _row(db: Session, pid: str) -> PersonPhoto | None:
    return db.scalars(sa.select(PersonPhoto).where(PersonPhoto.person_id == pid)).first()


@router.put("/me/photo")
def put_photo(body: PhotoIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    me = require_person(actor)
    if actor.is_child_phone:
        raise errors.fail(errors.FORBIDDEN)
    if _withdrawn(db, me):
        raise errors.fail(errors.PHOTO_NO_CONSENT)
    try:
        raw = base64.b64decode(body.jpeg, validate=True)
    except (binascii.Error, ValueError):
        raise errors.fail(errors.PHOTO_BAD) from None
    if raw[:3] != b"\xff\xd8\xff" or raw[-2:] != b"\xff\xd9":
        raise errors.fail(errors.PHOTO_BAD)
    if len(raw) > MAX_BYTES:
        raise errors.fail(errors.PHOTO_TOO_LARGE)
    with bypass(db):
        row = _row(db, me)
        if row is None:
            row = PersonPhoto(id=str(uuid.uuid4()), person_id=me)
            db.add(row)
            db.flush()
        keys = crypto.keys_for(db, me)
        row.image = crypto.encrypt(keys, "person_photo", "image", row.id, base64.b64encode(raw).decode())
        row.bytes_len = len(raw)
        row.removed_at = None
        row.updated_at = rows.now()
        db.commit()
        return {"updated_at": _iso(row.updated_at), "bytes": row.bytes_len}


@router.delete("/me/photo", status_code=204)
def delete_photo(actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> None:
    me = require_person(actor)
    with bypass(db):
        row = _row(db, me)
        if row is not None and row.image is not None:
            now = rows.now()
            row.image = None
            row.bytes_len = 0
            row.removed_at = now
            row.updated_at = now
        db.commit()


@router.get("/photos")
def list_photos(actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """볼 수 있는 사람의 사진 고친 시각(사진 있는 사람만). 폰은 시각이 바뀐 사람만 받는다"""
    require_person(actor)
    who = visible(db, actor)
    if not who:
        return {"photos": []}
    with bypass(db):
        found = db.scalars(
            sa.select(PersonPhoto).where(PersonPhoto.person_id.in_(list(who)), PersonPhoto.image.is_not(None))
        ).all()
    return {"photos": [{"person_id": str(r.person_id), "updated_at": _iso(r.updated_at)} for r in found]}


@router.get("/photos/{person_id}")
def get_photo(person_id: uuid.UUID, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    require_person(actor)
    pid = str(person_id)
    if pid not in visible(db, actor):
        raise errors.fail(errors.FORBIDDEN)
    with bypass(db):
        row = _row(db, pid)
        if row is None or row.image is None:
            raise errors.fail(errors.NOT_FOUND)
        keys = crypto.keys_for(db, pid, create=False)
        jpeg = crypto.decrypt(keys, "person_photo", "image", row.id, row.image)
    return {"person_id": pid, "jpeg": jpeg, "updated_at": _iso(row.updated_at)}
