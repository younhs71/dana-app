"""앱 단 필드 암호화(보안설계서 5장).

- 사람마다 데이터 키(DEK)와 인덱스 키를 두고, KEK로 감싸 person_key 표에 둔다.
- 열 값 = 판(1바이트) | nonce 12 | AES-256-GCM 암호문+태그. AAD = "표.열:행id".
- 블라인드 인덱스 = HMAC-SHA256(인덱스 키, 정규화한 값).
- KEK는 KeyProvider가 감싸고 푼다. 운영은 Azure Key Vault, 로컬·시험은 LocalKeyProvider.
"""

import base64
import hashlib
import hmac
import os
import time
import unicodedata
from datetime import UTC, datetime
from functools import lru_cache
from typing import Protocol

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .schema import TABLES

FORMAT_V1 = b"\x01"
CACHE_SECONDS = 600  # 푼 키는 메모리에 10분만


class KeyProvider(Protocol):
    version: str  # 감쌀 때 쓰는 KEK 판. person_key.kek_version에 남긴다

    def wrap(self, key: bytes) -> bytes: ...

    def unwrap(self, blob: bytes, version: str) -> bytes: ...


class LocalKeyProvider:
    """로컬·시험용. KEK를 설정값(base64 32바이트)으로 받는다. 운영에서 쓰지 않는다."""

    def __init__(self, kek_b64: str) -> None:
        kek = base64.b64decode(kek_b64)
        if len(kek) != 32:
            raise ValueError("DANA_LOCAL_KEK는 32바이트여야 합니다")
        self._aes = AESGCM(kek)
        self.version = "local-" + hashlib.sha256(kek).hexdigest()[:8]

    def wrap(self, key: bytes) -> bytes:
        nonce = os.urandom(12)
        return nonce + self._aes.encrypt(nonce, key, b"dana-kek")

    def unwrap(self, blob: bytes, version: str) -> bytes:
        return self._aes.decrypt(blob[:12], blob[12:], b"dana-kek")


class KeyVaultProvider:
    """운영용. Key Vault의 RSA 키로 감싸고 푼다(관리 ID, wrapKey/unwrapKey만 허용, S1)."""

    def __init__(self, key_id: str, client_id: str | None) -> None:
        from azure.identity import ManagedIdentityCredential
        from azure.keyvault.keys.crypto import KeyWrapAlgorithm

        self._alg = KeyWrapAlgorithm.rsa_oaep_256
        self._cred = ManagedIdentityCredential(client_id=client_id)
        self._clients: dict[str, object] = {}
        self.version = key_id  # 판까지 고정한 키 id

    def _client(self, key_id: str):  # noqa: ANN202
        from azure.keyvault.keys.crypto import CryptographyClient

        if key_id not in self._clients:
            self._clients[key_id] = CryptographyClient(key_id, self._cred)
        return self._clients[key_id]

    def wrap(self, key: bytes) -> bytes:
        return self._client(self.version).wrap_key(self._alg, key).encrypted_key

    def unwrap(self, blob: bytes, version: str) -> bytes:
        return self._client(version).unwrap_key(self._alg, blob).key


@lru_cache
def provider() -> KeyProvider:
    s = settings()
    if s.keyvault_key_id:
        return KeyVaultProvider(s.keyvault_key_id, s.azure_client_id)
    if s.local_kek:
        return LocalKeyProvider(s.local_kek)
    raise RuntimeError("암호화 키 설정이 없습니다(DANA_KEYVAULT_KEY_ID 또는 DANA_LOCAL_KEK)")


class PersonKeys:
    def __init__(self, dek: bytes, idx: bytes) -> None:
        self.aes = AESGCM(dek)
        self.idx = idx


_cache: dict[str, tuple[float, PersonKeys]] = {}


def clear_cache() -> None:
    _cache.clear()


def keys_for(db: Session, person_id: str, create: bool = True) -> PersonKeys:
    """사람의 키를 꺼낸다. 없으면 만든다(같은 트랜잭션)."""
    hit = _cache.get(person_id)
    if hit and hit[0] > time.monotonic():
        return hit[1]
    t = TABLES["person_key"]
    row = db.execute(select(t).where(t.c.person_id == person_id)).first()
    p = provider()
    if row is None:
        if not create:
            raise KeyError("person_key 없음")
        dek, idx = os.urandom(32), os.urandom(32)
        db.execute(
            t.insert().values(
                person_id=person_id,
                wrapped_dek=p.wrap(dek),
                hmac_key_wrapped=p.wrap(idx),
                kek_version=p.version,
                created_at=datetime.now(UTC),
            )
        )
    else:
        dek, idx = p.unwrap(row.wrapped_dek, row.kek_version), p.unwrap(row.hmac_key_wrapped, row.kek_version)
    keys = PersonKeys(dek, idx)
    _cache[person_id] = (time.monotonic() + CACHE_SECONDS, keys)
    return keys


def _aad(table: str, column: str, row_id: str) -> bytes:
    return f"{table}.{column}:{row_id}".encode()


def encrypt(keys: PersonKeys, table: str, column: str, row_id: str, value: str) -> bytes:
    nonce = os.urandom(12)
    return FORMAT_V1 + nonce + keys.aes.encrypt(nonce, value.encode(), _aad(table, column, row_id))


def decrypt(keys: PersonKeys, table: str, column: str, row_id: str, blob: bytes) -> str:
    if blob[:1] != FORMAT_V1:
        raise ValueError("모르는 암호문 판")
    return keys.aes.decrypt(blob[1:13], blob[13:], _aad(table, column, row_id)).decode()


def encrypt_bytes(keys: PersonKeys, table: str, column: str, row_id: str, value: bytes) -> bytes:
    """글이 아닌 것(사진). 형식은 encrypt와 같다"""
    nonce = os.urandom(12)
    return FORMAT_V1 + nonce + keys.aes.encrypt(nonce, value, _aad(table, column, row_id))


def decrypt_bytes(keys: PersonKeys, table: str, column: str, row_id: str, blob: bytes) -> bytes:
    if blob[:1] != FORMAT_V1:
        raise ValueError("모르는 암호문 판")
    return keys.aes.decrypt(blob[1:13], blob[13:], _aad(table, column, row_id))


def normalize(value: str) -> str:
    """같은 약을 같은 값으로: 유니코드 정규화, 공백 정리, 소문자."""
    return " ".join(unicodedata.normalize("NFKC", value).split()).casefold()


def blind_index(keys: PersonKeys, value: str) -> bytes:
    return hmac.new(keys.idx, normalize(value).encode(), hashlib.sha256).digest()


def forget(db: Session, person_id: str) -> None:
    """암호학적 파기: 키를 지우면 그 사람의 E 열은 (백업 안의 것까지) 읽을 수 없다."""
    t = TABLES["person_key"]
    db.execute(t.delete().where(t.c.person_id == person_id))
    _cache.pop(person_id, None)
