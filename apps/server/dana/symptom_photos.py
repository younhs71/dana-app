"""아픈 곳 사진(S1 · R1, FR-SYE-006 · NFR-STO-001). 동영상은 받지 않는다 — 찍은 폰에만 둔다(희성님 12/25).

- 사진 바이트는 사람 키(DEK)로 암호화해 비공개 Blob(dana-photos)에, DB(symptom_photo)에는 자리(id)만 둔다.
- 보는 사람 = 그 기록을 볼 수 있는 사람(본인 · 연결된 가족), 올리기 · 지우기 = 그 기록을 적을 수 있는 사람.
- 사진이 든 동의 문구(dana-1.2) 이후 판에 동의한 사람 것만 받는다. 그 전에는 폰이 들고 있다가 동의 뒤에 올린다.
- 기록을 지우면 사진도 바로 안 보이고, 주기 작업이 Blob까지 지운다.
"""

import base64
import binascii
import contextlib
import os
import re
import uuid
from functools import lru_cache
from pathlib import Path
from typing import Any, Protocol

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import crypto, errors, knobs, sync
from .access import Actor
from .config import settings
from .models import SymptomPhoto
from .schema import TABLES

JPEG = b"\xff\xd8\xff"
PURGE_BATCH = 200


class Store(Protocol):
    def put(self, key: str, data: bytes) -> None: ...
    def get(self, key: str) -> bytes | None: ...
    def delete(self, key: str) -> None: ...


class LocalStore:
    """로컬 · 시험: 폴더"""

    def __init__(self, root: str) -> None:
        self.root = Path(root)

    def put(self, key: str, data: bytes) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        tmp = self.root / f"{key}.tmp"
        tmp.write_bytes(data)
        os.replace(tmp, self.root / key)

    def get(self, key: str) -> bytes | None:
        p = self.root / key
        return p.read_bytes() if p.is_file() else None

    def delete(self, key: str) -> None:
        (self.root / key).unlink(missing_ok=True)


class BlobStore:
    """운영: 비공개 컨테이너 dana-photos(infra/main.bicep에 이미 있음), 관리 ID로만"""

    def __init__(self, account: str, container: str, client_id: str | None) -> None:
        from azure.identity import ManagedIdentityCredential
        from azure.storage.blob import BlobServiceClient

        svc = BlobServiceClient(
            f"https://{account}.blob.core.windows.net", credential=ManagedIdentityCredential(client_id=client_id)
        )
        self.container = svc.get_container_client(container)

    def put(self, key: str, data: bytes) -> None:
        self.container.upload_blob(key, data, overwrite=True)

    def get(self, key: str) -> bytes | None:
        from azure.core.exceptions import ResourceNotFoundError

        try:
            return self.container.download_blob(key).readall()
        except ResourceNotFoundError:
            return None

    def delete(self, key: str) -> None:
        from azure.core.exceptions import ResourceNotFoundError

        with contextlib.suppress(ResourceNotFoundError):
            self.container.delete_blob(key)


@lru_cache
def store() -> Store:
    s = settings()
    if s.bundle_blob_account:
        return BlobStore(s.bundle_blob_account, s.photo_blob_container, s.azure_client_id)
    return LocalStore(s.photo_dir)


def _key(photo_id: str) -> str:
    return f"{uuid.UUID(photo_id)}.bin"


def text_ok(version: str | None) -> bool:
    """사진이 든 첫 문구 판 dana-1.2부터. 앱 data/people.ts photoTextOk와 같은 규칙"""
    m = re.match(r"^dana-1\.(\d+)", version or "")
    return bool(m) and int(m.group(1)) >= 2  # type: ignore[union-attr]


def _consented(db: Session, pid: str) -> bool:
    if not sync.consent_ok(db, pid):
        return False
    c = TABLES["consent"]
    version = db.execute(
        sa.select(c.c.text_version)
        .where(c.c.person_id == pid, c.c.kind == "sensitive")
        .order_by(c.c.at.desc(), c.c.seq.desc())
        .limit(1)
    ).scalar()
    return text_ok(version)


def _record(db: Session, record_id: str) -> Any:
    r = TABLES["symptom_record"]
    return db.execute(sa.select(r).where(r.c.id == record_id, r.c.deleted_at.is_(None))).first()


def _photo(db: Session, actor: Actor, photo_id: str) -> SymptomPhoto:
    p = db.get(SymptomPhoto, photo_id)
    if p is None or not actor.can_read(str(p.person_id)) or _record(db, str(p.record_id)) is None:
        raise errors.fail(errors.SYM_PHOTO_NOT_FOUND)
    return p


def add(db: Session, actor: Actor, photo_id: str, record_id: str, data: str) -> SymptomPhoto:
    rec = _record(db, record_id)
    if rec is None or not actor.can_read(str(rec.person_id)):
        raise errors.fail(errors.SYM_NO_RECORD)  # 기록이 아직 안 올라왔으면 폰이 다음에 다시 보낸다
    pid = str(rec.person_id)
    if not actor.can_write(pid, "symptom_record"):
        raise errors.fail(errors.FORBIDDEN)
    had = db.get(SymptomPhoto, photo_id)
    if had is not None:
        if str(had.record_id) != str(rec.id):
            raise errors.fail(errors.FORBIDDEN)
        return had  # 다시 보내기(답을 못 받은 폰)
    if not _consented(db, pid):
        raise errors.fail(errors.SYM_CONSENT)
    top_n, top_mb = knobs.value(db, "symptom_photo_max"), knobs.value(db, "symptom_photo_mb")
    too_big = errors.fail(errors.SYM_PHOTO, db=db)
    try:
        raw = base64.b64decode(data, validate=True)
    except (binascii.Error, ValueError):
        raise too_big from None
    n = db.scalar(sa.select(sa.func.count()).select_from(SymptomPhoto).where(SymptomPhoto.record_id == record_id)) or 0
    if not raw.startswith(JPEG) or len(raw) > top_mb * 1024 * 1024 or n >= top_n:
        raise too_big
    p = SymptomPhoto(id=photo_id, person_id=pid, record_id=record_id, size=len(raw))
    db.add(p)
    db.flush()
    sealed = crypto.encrypt_bytes(crypto.keys_for(db, pid), "symptom_photo", "blob", str(uuid.UUID(photo_id)), raw)
    store().put(_key(photo_id), sealed)
    return p


def listed(db: Session, actor: Actor, person_id: str) -> list[dict]:
    if not actor.can_read(person_id):
        raise errors.fail(errors.NOT_LINKED)
    r = TABLES["symptom_record"]
    q = (
        sa.select(SymptomPhoto)
        .join(r, r.c.id == SymptomPhoto.record_id)
        .where(SymptomPhoto.person_id == person_id, r.c.deleted_at.is_(None))
        .order_by(SymptomPhoto.created_at)
    )
    return [{"id": str(p.id), "record_id": str(p.record_id)} for p in db.scalars(q)]


def read(db: Session, actor: Actor, photo_id: str) -> str:
    p = _photo(db, actor, photo_id)
    sealed = store().get(_key(str(p.id)))
    if sealed is None:
        raise errors.fail(errors.SYM_PHOTO_NOT_FOUND)
    keys = crypto.keys_for(db, str(p.person_id), create=False)
    raw = crypto.decrypt_bytes(keys, "symptom_photo", "blob", str(uuid.UUID(str(p.id))), sealed)
    return base64.b64encode(raw).decode()


def remove(db: Session, actor: Actor, photo_id: str) -> None:
    p = _photo(db, actor, photo_id)
    if not actor.can_write(str(p.person_id), "symptom_record"):
        raise errors.fail(errors.FORBIDDEN)
    store().delete(_key(str(p.id)))
    db.delete(p)


def _drop(db: Session, found: list[SymptomPhoto]) -> int:
    for p in found:
        store().delete(_key(str(p.id)))
        db.delete(p)
    db.flush()
    return len(found)


def purge(db: Session) -> int:
    """지운 기록의 사진을 Blob까지 지운다(주기 작업)"""
    r = TABLES["symptom_record"]
    gone = sa.select(r.c.id).where(r.c.deleted_at.is_not(None))
    q = sa.select(SymptomPhoto).where(SymptomPhoto.record_id.in_(gone)).limit(PURGE_BATCH)
    return _drop(db, list(db.scalars(q)))


def purge_person(db: Session, pid: str) -> int:
    """기록 모두 지우기 유예가 끝난 사람(erase.purge) — 기록 줄보다 먼저"""
    return _drop(db, list(db.scalars(sa.select(SymptomPhoto).where(SymptomPhoto.person_id == pid))))
