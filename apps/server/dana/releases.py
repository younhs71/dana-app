"""자체 배포 APK 보관소와 판 고르기(자체배포 설계서 v4.1 D-1 B안: 비공개 Blob + 서버가 읽어 전송).

- 파일: Blob 컨테이너 dana-apk/<version_code>.apk(관리 ID, 화면 묶음과 같은 계정) 또는 로컬 폴더(로컬 · 시험).
- 큰 파일이라 메모리에 통째로 올리지 않고 조각으로 올리고 내려준다.
"""

import hashlib
import os
import shutil
from collections.abc import Iterator
from functools import lru_cache
from pathlib import Path
from typing import BinaryIO, Protocol

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .appver import AppVer
from .config import settings
from .models import AppRelease

MAX_BYTES = 150_000_000
CHUNK = 1 << 20
STATUSES = ("pending", "live", "withdrawn")


def norm_cert(fp: str) -> str:
    """서명 지문 표기를 하나로: 콜론 · 공백 빼고 대문자 16진(apksigner · keytool 어느 쪽 표기든 같게)."""
    return "".join(c for c in fp if c.isalnum()).upper()


def cert_allowed(fp: str) -> bool:
    """서버 설정(android_cert_sha256, assetlinks와 같은 값)에 지문이 있으면 그 중 하나와 같아야 한다.

    설정이 없으면 통과."""
    conf = settings().android_cert_sha256
    if not conf:
        return True
    return norm_cert(fp) in {norm_cert(x) for x in conf.split(",") if x.strip()}


def hash_file(f: BinaryIO) -> tuple[str, int]:
    """올라온 파일을 조각으로 읽어 SHA-256과 크기를 낸다. 끝나면 처음으로 되감는다."""
    h = hashlib.sha256()
    size = 0
    while chunk := f.read(CHUNK):
        h.update(chunk)
        size += len(chunk)
        if size > MAX_BYTES:
            break
    f.seek(0)
    return h.hexdigest(), size


class Store(Protocol):
    def put(self, code: int, f: BinaryIO, size: int) -> None: ...
    def open(self, code: int) -> Iterator[bytes] | None: ...


class LocalStore:
    def __init__(self, root: str) -> None:
        self.root = Path(root)

    def _path(self, code: int) -> Path:
        return self.root / f"{int(code)}.apk"

    def put(self, code: int, f: BinaryIO, size: int) -> None:  # noqa: ARG002
        self.root.mkdir(parents=True, exist_ok=True)
        tmp = self._path(code).with_suffix(".tmp")
        with tmp.open("wb") as out:
            shutil.copyfileobj(f, out, CHUNK)
        os.replace(tmp, self._path(code))

    def open(self, code: int) -> Iterator[bytes] | None:
        p = self._path(code)
        if not p.is_file():
            return None

        def gen() -> Iterator[bytes]:
            with p.open("rb") as fh:
                while chunk := fh.read(CHUNK):
                    yield chunk

        return gen()


class BlobStore:
    def __init__(self, account: str, container: str, client_id: str | None) -> None:
        from azure.identity import ManagedIdentityCredential
        from azure.storage.blob import BlobServiceClient

        svc = BlobServiceClient(
            f"https://{account}.blob.core.windows.net", credential=ManagedIdentityCredential(client_id=client_id)
        )
        self.container = svc.get_container_client(container)

    def put(self, code: int, f: BinaryIO, size: int) -> None:
        from azure.storage.blob import ContentSettings

        self.container.upload_blob(
            f"{int(code)}.apk",
            f,
            length=size,
            overwrite=True,
            content_settings=ContentSettings(content_type="application/vnd.android.package-archive"),
        )

    def open(self, code: int) -> Iterator[bytes] | None:
        from azure.core.exceptions import ResourceNotFoundError

        try:
            return self.container.download_blob(f"{int(code)}.apk").chunks()
        except ResourceNotFoundError:
            return None


@lru_cache
def store() -> Store:
    s = settings()
    if s.bundle_blob_account:
        return BlobStore(s.bundle_blob_account, s.apk_blob_container, s.azure_client_id)
    return LocalStore(s.apk_dir)


def newer_for(db: Session, ver: AppVer | None) -> AppRelease | None:
    """이 폰의 앱 판보다 높은 공개 판(FR-PLT-005 새 앱 안내, 앱을 막지 않음). 없거나 판을 모르면 None.
    APK 안내라 아이폰에는 없다(API-IOS-02)"""
    rel = latest_live(db) if ver is not None and ver.platform == "android" else None
    return rel if rel is not None and ver is not None and rel.version_code > ver.native else None


def latest_live(db: Session) -> AppRelease | None:
    """다운로드 페이지가 주는 판: 공개(live) 중 가장 높은 판. 중지하면 바로 앞 공개 판이 나온다(DST-07)."""
    return db.scalar(
        sa.select(AppRelease).where(AppRelease.status == "live").order_by(AppRelease.version_code.desc()).limit(1)
    )
