"""관리자 신원(SRV-ADM-01): Cloudflare Access JWT → 명단 확인 → admin_user(메일 해시 · 별명 · 역할).

- 명단(DANA_ADMIN_EMAILS)은 Cloudflare 정책과 같은 것을 서버도 한 번 더 본다(Cloudflare 설정이 잘못 넓어져도 막히게).
- 메일 원문은 DB · 로그 · 응답 어디에도 남기지 않는다. 해시만(sha256, 앞에 용도 문자열).
- 쓰기 조치는 이유가 있어야 하고 admin_audit에 결과까지 남긴다(record).
"""

import hashlib
import logging
import string
from dataclasses import dataclass
from datetime import UTC, datetime

import sqlalchemy as sa
from fastapi import Depends, Request
from sqlalchemy.orm import Session

from ... import errors
from ...config import settings
from ...db import get_db, set_actor
from ...models import AdminAudit, AdminUser
from . import cf_access

log = logging.getLogger("dana.admin")

ROLE_WORD = {"ops": "기술운영", "support": "고객지원", "security": "보안관리"}


@dataclass(frozen=True)
class Admin:
    id: str
    alias: str
    role: str


def email_hash(email: str) -> str:
    return hashlib.sha256(f"dana-admin:{email.strip().lower()}".encode()).hexdigest()


def _allowed() -> set[str]:
    raw = settings().admin_emails or ""
    return {email_hash(e) for e in raw.split(",") if e.strip()}


def _next_alias(db: Session) -> str:
    used = set(db.scalars(sa.select(AdminUser.alias)))
    for ch in string.ascii_uppercase:
        if f"운영자 {ch}" not in used:
            return f"운영자 {ch}"
    return f"운영자 {len(used) + 1}"


def current_admin(request: Request, db: Session = Depends(get_db)) -> Admin:
    s = settings()
    if not s.admin_on or not s.cf_access_team or not s.cf_access_aud:
        raise errors.fail(errors.NOT_FOUND)
    token = request.headers.get(cf_access.HEADER, "")
    if not token:
        raise errors.fail(errors.ADMIN_NO_LOGIN)
    try:
        claims = cf_access.verify(token, team=s.cf_access_team, aud=s.cf_access_aud)
    except cf_access.AccessError as e:
        log.warning("관리자 JWT 거절: %s", e)
        raise errors.fail(errors.ADMIN_NO_LOGIN) from None
    except OSError:
        log.exception("Cloudflare 공개키를 받지 못함")
        raise errors.fail(errors.ADMIN_NO_LOGIN) from None
    h = email_hash(claims["email"])
    if h not in _allowed():
        raise errors.fail(errors.ADMIN_NOT_LISTED)
    user = db.scalar(sa.select(AdminUser).where(AdminUser.email_hash == h))
    if user is None:
        user = AdminUser(email_hash=h, alias=_next_alias(db), role="ops", enabled=True)
        db.add(user)
    if not user.enabled:
        raise errors.fail(errors.ADMIN_NOT_LISTED)
    user.last_seen_at = datetime.now(UTC)
    db.commit()
    set_actor(db, user.id)  # 이 요청에서 쓰는 표의 created_by · updated_by = 이 관리자
    return Admin(id=user.id, alias=user.alias, role=user.role)


def record(db: Session, admin: Admin, *, action: str, target: str | None, reason: str, ok: bool) -> AdminAudit:
    """정해진 조치 하나를 감사에 남긴다. 이유가 비면 422(화면도 이유를 적어야 누를 수 있다)."""
    if not reason or not reason.strip():
        raise errors.fail(errors.ADMIN_NEED_REASON)
    row = AdminAudit(
        admin_id=admin.id,
        action=action,
        target=target and target[:60],
        reason=reason.strip()[:500],
        result="ok" if ok else "fail",
    )
    db.add(row)
    db.flush()
    return row
