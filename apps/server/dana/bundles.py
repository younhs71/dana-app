"""화면 묶음 보관소. 로컬 폴더(로컬·시험) 또는 Azure Blob(관리 ID)."""

import hashlib
import os
from functools import lru_cache
from pathlib import Path
from typing import Protocol

from .config import settings

MAX_BYTES = 10_000_000


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def message(version: int, sha256: str, min_bridge: int) -> bytes:
    """서명할 내용. 앱(WebUpdater.kt)과 CI(scripts/web_bundle.py)가 같은 모양을 쓴다."""
    return f"dana-web:{version}:{sha256}:{min_bridge}".encode()


class Store(Protocol):
    def put(self, version: int, data: bytes) -> None: ...
    def get(self, version: int) -> bytes | None: ...


class LocalStore:
    def __init__(self, root: str) -> None:
        self.root = Path(root)

    def _path(self, version: int) -> Path:
        return self.root / f"{int(version)}.zip"

    def put(self, version: int, data: bytes) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        tmp = self._path(version).with_suffix(".tmp")
        tmp.write_bytes(data)
        os.replace(tmp, self._path(version))

    def get(self, version: int) -> bytes | None:
        p = self._path(version)
        return p.read_bytes() if p.is_file() else None


class BlobStore:
    def __init__(self, account: str, container: str, client_id: str | None) -> None:
        from azure.identity import ManagedIdentityCredential
        from azure.storage.blob import BlobServiceClient

        svc = BlobServiceClient(
            f"https://{account}.blob.core.windows.net", credential=ManagedIdentityCredential(client_id=client_id)
        )
        self.container = svc.get_container_client(container)

    def put(self, version: int, data: bytes) -> None:
        self.container.upload_blob(f"{int(version)}.zip", data, overwrite=True)

    def get(self, version: int) -> bytes | None:
        from azure.core.exceptions import ResourceNotFoundError

        try:
            return self.container.download_blob(f"{int(version)}.zip").readall()
        except ResourceNotFoundError:
            return None


@lru_cache
def store() -> Store:
    s = settings()
    if s.bundle_blob_account:
        return BlobStore(s.bundle_blob_account, s.bundle_blob_container, s.azure_client_id)
    return LocalStore(s.bundle_dir)
