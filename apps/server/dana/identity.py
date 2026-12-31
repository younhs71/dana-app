"""Google · 카카오 가입(연결) · 쓰던 기록 불러오기 · 연결 끊기 (묶음 IDN-1, 설계 v4.1 2 · 5장 · 아키텍처 P-7).

- 평소 세션은 지금처럼 기기 열쇠(Bearer). Google은 '사람을 다시 찾는 열쇠'로만 더한다(P-7a · P-7b).
- 서버가 Google ID 토큰을 직접 검증한다: 구글 공개키 서명 · aud(다나 클라이언트 ID) · iss · 만료(Firebase Auth 안 씀).
  토큰 · 이메일 원문은 저장하지 않고 로그 · 주소에도 남기지 않는다. sub는 HMAC-SHA256(IDENTITY_PEPPER)만 둔다.
- 회원 줄(account · account_identity · account_person)은 연결하는 순간에만 생긴다.
  기존 사람 · 폰 · 가족 줄은 안 건드린다.
- 자동 병합 없음(P-7e): 이미 다른 사람에게 묶인 계정이면 멈춘다
  (IDN0002, 같은 역할이면 '예전 기록으로 돌아가기' 가능 표시).
- 불러오기(P-7f): 새 폰(사람 없음)이 ID 토큰으로 찾은 사람 요약 + 5분 표를 받고(preview), 표로 그 사람 · 역할에 잇는다.
  같은 역할의 예전 폰은 풀린다(revoke_reason account). 서버에 올라간 기록까지만 돌아온다(마지막 저장 시각을 보여 줌).
- 카카오(명세 v4.56, 0060)도 같은 길이다. 어느 쪽 토큰인지는 토큰의 iss로 고르고, 고른 검증기가 서명부터 다시 확인한다.
  한 사람은 둘 중 하나로만 가입한다. 카카오에서는 고유 번호만 받으므로 이메일 · 주소 초대(맞춤 값)가 없다.
- Apple(명세 v4.137, 0085)도 카카오와 같다. 받는 것은 고유 번호뿐이고, 아이폰에서만 고를 수 있다.
- 시험은 가짜 검증기(FakeVerifier)를 쓴다. 운영 코드는 IssuerVerifier만 쓴다.
"""

import hashlib
import hmac
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Protocol

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import apple_id, crypto, errors, handover, history, kakao_oidc, knobs, moves, people, phone_model, rows
from . import schema_spec as spec
from .access import Actor, bypass, set_session
from .config import settings
from .models import Account, AccountIdentity, AccountPerson, Device, Transfer
from .schema import TABLES

GOOGLE, KAKAO, APPLE = "google", "kakao", "apple"
TICKET_MINUTES = 5  # 불러오기 표: 보여 준 사람이 맞는지 확인하는 동안만(설계 5.3 '5분 표', 기술 상수)
REAUTH_NOTE = "account_reauth"  # transfer.note 머리말: 카카오 비밀번호를 다시 확인해야 쓸 수 있는 표(FR-PLT-020)
SWITCH_NOTE = "account_switch"  # transfer.note 머리말: 사람 있는 폰이 예전 기록으로 바꾸는 표(AC2)
_ISSUERS = ("accounts.google.com", "https://accounts.google.com")


@dataclass(frozen=True)
class Claims:
    sub: str
    email: str | None
    email_verified: bool
    provider: str = GOOGLE
    auth_time: int | None = None  # 카카오: 인증을 마친 때(초)


class Verifier(Protocol):
    def verify(self, id_token: str) -> Claims: ...


class NotReadyError(ValueError):
    """이 서버에 그 제공자의 앱 키가 없다(준비 전)"""


def _audiences(provider: str) -> list[str]:
    if provider == APPLE:
        if not settings().apple_login:
            raise NotReadyError(provider)
        return [settings().apple_app_id]
    raw = settings().kakao_app_keys if provider == KAKAO else settings().google_client_ids
    out = [x.strip() for x in (raw or "").split(",") if x.strip()]
    if not out:
        raise NotReadyError(provider)
    return out


def verify_google(id_token: str) -> Claims:
    """구글 공개키로 서명 · aud · iss · 만료를 확인한다(google-auth). 실패는 모두 ValueError"""
    from google.auth.transport import requests as greq
    from google.oauth2 import id_token as gid

    info = gid.verify_oauth2_token(id_token, greq.Request(), audience=_audiences(GOOGLE), clock_skew_in_seconds=10)
    if info.get("iss") not in _ISSUERS or not info.get("sub"):
        raise ValueError("iss · sub")
    return Claims(str(info["sub"]), info.get("email"), bool(info.get("email_verified")))


def verify_kakao(id_token: str) -> Claims:
    sub, at = kakao_oidc.verify(id_token, _audiences(KAKAO))
    return Claims(sub, None, False, KAKAO, at)


def verify_apple(id_token: str) -> Claims:
    return Claims(apple_id.verify(id_token, _audiences(APPLE)), None, False, APPLE)


class IssuerVerifier:
    """토큰의 iss로 검증기만 고른다. iss를 지어내도 그 제공자의 서명 확인에서 떨어진다"""

    def verify(self, id_token: str) -> Claims:
        from google.auth import jwt

        info = jwt.decode(id_token, verify=False)
        by = {kakao_oidc.ISSUER: verify_kakao, apple_id.ISSUER: verify_apple}
        return by.get(str(info.get("iss")), verify_google)(id_token)


class FakeVerifier:
    """시험 전용: 'fake:<sub>:<email>'(Google) · 'fake-kakao:<sub>:<인증한 때(초)>' · 'fake-apple:<sub>:'만
    받는다. 운영에서는 쓰지 않는다"""

    def verify(self, id_token: str) -> Claims:
        parts = id_token.split(":", 2)
        if len(parts) != 3 or parts[0] not in ("fake", "fake-kakao", "fake-apple") or not parts[1]:
            raise ValueError("가짜 토큰 형식")
        if parts[0] == "fake-kakao":
            _audiences(KAKAO)
            return Claims(parts[1], None, False, KAKAO, int(parts[2]) if parts[2] else None)
        if parts[0] == "fake-apple":
            _audiences(APPLE)
            return Claims(parts[1], None, False, APPLE)
        _audiences(GOOGLE)
        return Claims(parts[1], parts[2] or None, True)


VERIFIER: Verifier = IssuerVerifier()


def _pepper() -> bytes:
    if not settings().identity_on:
        raise errors.fail(errors.IDN_OFF)
    return (settings().identity_pepper or "").encode()


def subject_hash(claims: Claims) -> str:
    """제공자가 다르면 같은 번호라도 다른 값이다"""
    return hmac.new(_pepper(), f"{claims.provider}:{claims.sub}".encode(), hashlib.sha256).hexdigest()


def norm_email(email: str) -> str:
    """같은 Google 주소를 같은 값으로(설계 4.4): 소문자 · 공백 제거. gmail은 점과 '+' 뒤를 보지 않는다"""
    local, _, domain = "".join(email.split()).lower().partition("@")
    if domain in ("gmail.com", "googlemail.com"):
        local, domain = local.partition("+")[0].replace(".", ""), "gmail.com"
    return f"{local}@{domain}"


def email_hash(email: str) -> str:
    """주소 맞춤 값(invite.target_hash · account_identity.email_hash): 정리한 주소의 HMAC. 원문은 두지 않는다"""
    return hmac.new(_pepper(), f"email:{norm_email(email)}".encode(), hashlib.sha256).hexdigest()


def claimed_hash(claims: Claims) -> str | None:
    """Google이 확인한 주소만 초대와 맞춘다(email_verified)"""
    return email_hash(claims.email) if claims.email and claims.email_verified else None


def mask_email(email: str | None) -> str | None:
    """yo***@gmail.com. 화면 표시용(원문은 저장하지 않는다)"""
    if not email or "@" not in email:
        return None
    local, _, domain = email.strip().lower().partition("@")
    return f"{local[:2] if len(local) > 2 else local[:1]}***@{domain}"


def check(id_token: str) -> Claims:
    """ID 토큰 검증. 준비 전이면 IDN0005, 실패면 IDN0001(이유는 응답에 담지 않는다)"""
    _pepper()
    try:
        return VERIFIER.verify(id_token)
    except NotReadyError as e:
        raise errors.fail(errors.IDN_OFF) from e
    except Exception as e:  # noqa: BLE001 — 서명 · 만료 · 형식 · 네트워크 모두 같은 답
        raise errors.fail(errors.IDN_TOKEN_BAD) from e


# ── 조회 ─────────────────────────────────────────────────────────────────────


def _live_identity(db: Session, shash: str) -> AccountIdentity | None:
    return db.scalar(
        sa.select(AccountIdentity).where(
            AccountIdentity.subject_hash == shash,
            AccountIdentity.revoked_at.is_(None),
        )
    )


def _live_by_email(db: Session, ehash: str) -> AccountIdentity | None:
    """이 주소로 가입한 사람(주소 초대의 소식을 보낼 때만). 보낸 쪽 답에는 쓰지 않는다"""
    return db.scalar(
        sa.select(AccountIdentity)
        .where(AccountIdentity.email_hash == ehash, AccountIdentity.revoked_at.is_(None))
        .order_by(AccountIdentity.linked_at.desc())
        .limit(1)
    )


def _live_link_of_account(db: Session, account_id: str) -> AccountPerson | None:
    return db.scalar(
        sa.select(AccountPerson).where(AccountPerson.account_id == account_id, AccountPerson.ended_at.is_(None))
    )


def _live_link_of_person(db: Session, person_id: str) -> AccountPerson | None:
    return db.scalar(
        sa.select(AccountPerson).where(AccountPerson.person_id == person_id, AccountPerson.ended_at.is_(None))
    )


def _identity_of_account(db: Session, account_id: str) -> AccountIdentity | None:
    return db.scalar(
        sa.select(AccountIdentity).where(
            AccountIdentity.account_id == account_id,
            AccountIdentity.revoked_at.is_(None),
        )
    )


def _alive(db: Session, person_id: str) -> bool:
    p = TABLES["person"]
    with bypass(db):
        return db.execute(sa.select(p.c.id).where(p.c.id == person_id, p.c.deleted_at.is_(None))).first() is not None


def _last_device(db: Session, person_id: str, *, live: bool) -> Device | None:
    q = sa.select(Device).where(Device.person_id == person_id, Device.role.is_not(None))
    # 옮기는 중이거나 마치지 않고 접은 새 폰은 '쓰던 폰'이 아니다
    q = q.where(~Device.token_hash.startswith("server-"), Device.moving_until.is_(None))
    if live:
        q = q.where(Device.revoked_at.is_(None))
    return db.scalar(q.order_by(Device.created_at.desc()).limit(1))


def role_of(db: Session, person_id: str) -> str:
    """새 폰이 붙을 폰 역할(device.role) = 그 사람이 마지막으로 쓰던 폰의 역할. 폰 줄이 없으면 guardian_phone"""
    dev = _last_device(db, person_id, live=False)
    return str(dev.role) if dev is not None and dev.role else "guardian_phone"


def _med_count(db: Session, person_id: str) -> int:
    """예전 기록의 약 수(보호자면 챙기는 환자의 약). X7e '지워질 약'과 같은 셈"""
    m = TABLES["medication"]
    with bypass(db):
        target = _cared(db, person_id) or person_id
        q = sa.select(sa.func.count()).select_from(m).where(m.c.person_id == target, m.c.deleted_at.is_(None))
        return int(db.execute(q).scalar() or 0)


def _same_phone(db: Session, last: Device | None, device: Device) -> bool:
    """쓰던 폰에서 앱을 다시 깐 것으로 보는가: 기종이 같고, 이 폰이 새로 등록된 뒤로 앞 기기가 닿은 적이 없다.
    모르면 False(한 번 더 묻는 쪽)"""
    if last is None or not last.phone_model or not device.phone_model:
        return False
    seen = last.last_seen_at or last.created_at
    names = phone_model.name_of(db, last.phone_model), phone_model.name_of(db, device.phone_model)
    return names[0] == names[1] and rows._aware(seen) <= rows._aware(device.created_at)


def _phone(db: Session, dev: Device | None) -> dict | None:
    if dev is None:
        return None
    return {
        "name": phone_model.name_of(db, dev.phone_model),
        "last_seen_at": rows.to_json("timestamptz", dev.last_seen_at) if dev.last_seen_at else None,
        "app_version": dev.app_version,
    }


def _reauthed(db: Session, ident: AccountIdentity, id_token: str | None) -> bool:
    """같은 카카오 계정으로 방금(reauth_minutes) 다시 확인한 토큰인가"""
    if not id_token:
        return False
    claims = check(id_token)
    if subject_hash(claims) != ident.subject_hash or claims.auth_time is None:
        return False
    return rows.now().timestamp() - claims.auth_time <= knobs.value(db, "reauth_minutes") * 60


def _cared(db: Session, person_id: str) -> str | None:
    """이 사람이 챙기는 다른 사람(보호자면 그 환자 id)"""
    cl = TABLES["care_link"]
    with bypass(db):
        other = db.execute(
            sa.select(cl.c.person_id).where(
                cl.c.guardian_id == person_id, cl.c.person_id != person_id, cl.c.deleted_at.is_(None)
            )
        ).scalar()
    return str(other) if other else None


def who(db: Session, person_id: str) -> str:
    """화면에 말하는 역할: 다른 사람을 챙기면 guardian, 아니면 patient(방 구조 설계 R-01)"""
    return "guardian" if _cared(db, person_id) else "patient"


def _family_count(db: Session, person_id: str) -> int:
    """이어진 가족 수(어느 쪽이 보호자든, 자기 자신 빼고)"""
    cl = TABLES["care_link"]
    with bypass(db):
        rows_ = db.execute(
            sa.select(cl.c.guardian_id, cl.c.person_id).where(
                sa.or_(cl.c.guardian_id == person_id, cl.c.person_id == person_id), cl.c.deleted_at.is_(None)
            )
        ).all()
    others = {str(g) if str(p) == person_id else str(p) for g, p in rows_} - {person_id}
    return len(others)


def _last_saved(db: Session, person_id: str) -> datetime | None:
    """서버에 마지막으로 올라간 기록 시각(P-7f: 폰에만 있던 기록은 약속하지 않는다)"""
    latest: datetime | None = None
    with bypass(db):
        for name in sorted(spec.HEALTH):
            t = TABLES[name]
            v = db.execute(sa.select(sa.func.max(t.c.updated_at)).where(t.c.person_id == person_id)).scalar()
            v = rows._aware(v) if v is not None else None
            if v is not None and (latest is None or v > latest):
                latest = v
    return latest


def _room_name(db: Session, person_id: str) -> str:
    """찾은 기록의 방 이름: 환자면 '○○ 방', 보호자면 챙기는 환자의 방"""
    from . import alerts

    target = _cared(db, person_id) or person_id
    with bypass(db):
        name = alerts._name(db, target)
    return f"{name} 방" if name else ""


def _name_of(db: Session, person_id: str) -> str:
    from . import alerts

    with bypass(db):
        return alerts._name(db, person_id) or ""


def status(db: Session, actor: Actor) -> dict:
    """X7g '계정': 이 폰의 사람이 Google · 카카오에 연결돼 있나(가린 주소는 Google만 · 연결한 때)"""
    if not actor.person_id:
        return {"linked": False}
    ap = _live_link_of_person(db, actor.person_id)
    ident = _identity_of_account(db, ap.account_id) if ap else None
    if ident is None:
        return {"linked": False}
    return {
        "linked": True,
        "provider": ident.provider,
        "email_hint": _open_hint(db, actor.person_id, ident),
        "linked_at": rows.to_json("timestamptz", ident.linked_at),
    }


def hint_of(db: Session, person_id: str) -> str | None:
    """관리자 가구 화면: 이 사람이 가입한 Google 계정의 가린 주소(카카오는 '카카오'). 가입 전이면 None"""
    ap = _live_link_of_person(db, person_id)
    ident = _identity_of_account(db, ap.account_id) if ap else None
    if ident is None:
        return None
    if ident.provider == APPLE:
        return "Apple"
    return "카카오" if ident.provider == KAKAO else (_open_hint(db, person_id, ident) or "가입함")


def _open_hint(db: Session, person_id: str, ident: AccountIdentity) -> str | None:
    if not ident.email_hint:
        return None
    try:
        return crypto.decrypt(
            crypto.keys_for(db, person_id, create=False), "account_identity", "email_hint", ident.id, ident.email_hint
        )
    except (KeyError, ValueError):
        return None


# ── 연결 (가입) ──────────────────────────────────────────────────────────────


def link(db: Session, actor: Actor, device: Device, id_token: str, provider: str = GOOGLE) -> dict:
    """POST /v1/identity/google · /kakao: 이 폰의 사람에 계정을 잇는다. 같은 계정 다시 보내면 성공(멱등)"""
    if not actor.person_id or not device.role:
        raise errors.fail(errors.NO_PERSON)
    if actor.is_child_phone:
        raise errors.fail(errors.IDN_CHILD_PHONE)
    me = actor.person_id
    claims = check(id_token)
    if claims.provider != provider:
        raise errors.fail(errors.IDN_TOKEN_BAD)
    shash = subject_hash(claims)
    now = rows.now()
    ident = _live_identity(db, shash)
    if ident is not None:
        ap = _live_link_of_account(db, ident.account_id)
        if ap is not None and str(ap.person_id) == me:
            ident.last_auth_at = now
            ident.email_hash = claimed_hash(claims) or ident.email_hash
            history.trace(db, f"identity:{ident.account_id}", "identity_link", device_id=actor.device_id, ref="again")
            return {**status(db, actor), "created": False}
        other = str(ap.person_id) if ap is not None else None
        can = bool(other and _alive(db, other) and _can_switch(db, me, other))
        history.trace(db, f"identity:{ident.account_id}", "identity_conflict", device_id=actor.device_id, ok=False)
        raise errors.fail(errors.IDN_TAKEN, can_return=can)
    if _live_link_of_person(db, me) is not None:
        raise errors.fail(errors.IDN_PERSON_HAS)

    open_account(
        db, me, shash, claimed_hash(claims), mask_email(claims.email), actor.device_id, provider=claims.provider
    )
    return {**status(db, actor), "created": True}


def open_account(
    db: Session, person_id: str, shash: str, ehash: str | None, hint: str | None, device_id: str, *, provider: str
) -> None:
    """회원 줄 3개(회원 · 인증수단 · 회원-사람 연결)를 만든다. 가입(link)과 가족 초대 연결(IDN-4)이 같이 쓴다"""
    now = rows.now()
    acc = Account(status="active")
    db.add(acc)
    db.flush()
    ident = AccountIdentity(
        account_id=acc.id,
        provider=provider,
        subject_hash=shash,
        email_hash=ehash,
        linked_device_id=device_id,
        linked_at=now,
        last_auth_at=now,
    )
    db.add(ident)
    db.flush()
    if hint:
        keys = crypto.keys_for(db, person_id)
        ident.email_hint = crypto.encrypt(keys, "account_identity", "email_hint", ident.id, hint)
    db.add(AccountPerson(account_id=acc.id, person_id=person_id))
    db.flush()
    history.trace(db, f"identity:{acc.id}", "identity_link", device_id=device_id)


def _can_switch(db: Session, me: str, other: str) -> bool:
    """AC2 '예전 기록으로 가기'(P-7e): 같은 역할이고, 이 폰의 기록이 가족과 이어져 있지 않을 때만"""
    return me != other and who(db, me) == who(db, other) and _family_count(db, me) == 0


def unlink(db: Session, actor: Actor) -> dict:
    """DELETE /v1/identity/google · /kakao: 연결 끊기(P-7g). 가족과 이어진 동안은 거절. 연결이 없으면 그대로 성공"""
    me = people_required(actor)
    ap = _live_link_of_person(db, me)
    if ap is None:
        return {"linked": False}
    if _family_count(db, me) > 0:
        raise errors.fail(errors.IDN_FAMILY_LINKED)
    close(db, me, reason="user", device_id=actor.device_id)
    return {"linked": False}


def apple_event(db: Session, payload: str) -> None:
    """Apple 알림: 사람이 Apple 쪽에서 다나를 뺐거나 계정을 지웠다 → 다나 쪽 연결만 닫는다. 폰과 기록은 그대로다"""
    try:
        kind, sub = apple_id.event(payload, _audiences(APPLE))
    except NotReadyError as e:
        raise errors.fail(errors.IDN_OFF) from e
    except Exception as e:  # noqa: BLE001 — 서명 · 형식 · 네트워크 모두 같은 답
        raise errors.fail(errors.IDN_TOKEN_BAD) from e
    if kind not in apple_id.GONE:
        return
    ident = _live_identity(db, subject_hash(Claims(sub, None, False, APPLE)))
    ap = _live_link_of_account(db, ident.account_id) if ident else None
    if ap is not None:
        close(db, str(ap.person_id), reason="user")


def people_required(actor: Actor) -> str:
    if not actor.person_id:
        raise errors.fail(errors.NO_PERSON)
    return actor.person_id


def close(db: Session, person_id: str, *, reason: str, device_id: str | None = None) -> bool:
    """사람의 회원 연결을 닫는다(끊기 user · 모든 기록 지우기 erase · 운영 admin). 줄은 지우지 않고 끝난 때만 적는다"""
    ap = _live_link_of_person(db, person_id)
    if ap is None:
        return False
    now = rows.now()
    ap.ended_at = now
    for ident in db.scalars(
        sa.select(AccountIdentity).where(
            AccountIdentity.account_id == ap.account_id, AccountIdentity.revoked_at.is_(None)
        )
    ):
        ident.revoked_at = now
        ident.revoke_reason = reason
        ident.email_hash = None  # 끊은 계정은 주소 초대와 맞추지 않는다
    acc = db.get(Account, ap.account_id)
    if acc is not None and acc.status == "active":
        acc.status = "closed"
        acc.closed_at = now
    history.trace(db, f"identity:{ap.account_id}", "identity_unlink", device_id=device_id, ref=reason)
    return True


# ── 쓰던 기록 불러오기 (새 폰) ────────────────────────────────────────────────


def _invite_waiting(db: Session, ehash: str | None) -> bool:
    """이 Google 주소로 온 열린 초대가 있나"""
    if ehash is None:
        return False
    inv = TABLES["invite"]
    with bypass(db):
        q = sa.select(inv.c.id).where(
            inv.c.target_hash == ehash,
            inv.c.status == "open",
            inv.c.deleted_at.is_(None),
            inv.c.link_expires_at > rows.now(),
        )
        return db.execute(q.limit(1)).first() is not None


def preview(
    db: Session, actor: Actor, device: Device, id_token: str, *, switch: bool = False, can_reauth: bool = False
) -> dict:
    """POST /v1/identity/restore/preview: 사람 없는 폰이 Google · 카카오로 로그인 → 서버가 가른다(전체 흐름 B4).

    found = record(쓰던 기록 있음: 요약 + 5분 표) / invite(이 주소로 온 초대 있음) / none(처음).
    switch(IDN-3, AC2 '예전 기록으로 가기'): 이미 사람이 있는 폰이 같은 역할의 예전 기록으로 바꾼다.
    두 기록은 합치지 않고, 이 폰에서 쓰던 기록도 서버에 그대로 남는다.
    can_reauth: 카카오 비밀번호를 다시 묻는 창을 열 수 있는 앱인가. 옛 앱의 요청은 지금처럼 받는다."""
    me = actor.person_id
    if me and not switch:
        raise errors.fail(errors.PERSON_ALREADY)
    if me and actor.is_child_phone:
        raise errors.fail(errors.IDN_CHILD_PHONE)
    claims = check(id_token)
    ident = _live_identity(db, subject_hash(claims))
    ap = _live_link_of_account(db, ident.account_id) if ident is not None else None
    pid = str(ap.person_id) if ap is not None else None
    if pid is None or not _alive(db, pid):
        found = "invite" if _invite_waiting(db, claimed_hash(claims)) else "none"
        return {"found": found, "email_hint": mask_email(claims.email)}
    assert ident is not None  # noqa: S101 — pid가 있으면 ident도 있다
    ident.email_hash = claimed_hash(claims) or ident.email_hash
    if me and not _can_switch(db, me, pid):
        raise errors.fail(errors.IDN_TAKEN, can_return=False)
    role = role_of(db, pid)
    as_ = who(db, pid)
    old = _last_device(db, pid, live=True)
    last = old or _last_device(db, pid, live=False)
    now = rows.now()
    # 같은 폰이 다시 물으면 앞 표는 닫는다(표는 이 폰에서만 · 한 번 · 5분)
    db.execute(
        sa.update(Transfer)
        .where(Transfer.to_device_id == str(device.id), Transfer.method == "account", Transfer.status == "open")
        .values(status="cancelled")
    )
    same = _same_phone(db, last, device)
    # AC2(이미 쓰던 폰의 '예전 기록으로 가기')는 WDR-3에서 함께 바꾼다
    ask = can_reauth and not me and not same and ident.provider == KAKAO
    ticket = secrets.token_urlsafe(32)
    db.add(
        Transfer(
            person_id=pid,
            from_device_id=str(old.id) if old is not None else None,
            to_device_id=str(device.id),
            method="account",
            token_hash=hashlib.sha256(ticket.encode()).hexdigest(),
            status="open",
            expires_at=now + timedelta(minutes=TICKET_MINUTES),
            note=f"{SWITCH_NOTE if me else REAUTH_NOTE if ask else 'account'} {ident.account_id}"[:80],
        )
    )
    db.flush()
    saved = _last_saved(db, pid)
    return {
        "found": "record",
        "ticket": ticket,
        # 폰이 기기 열쇠를 잃었던 그 사람인지 견주는 값(같으면 O03r 확인 없이 바로, 설계 6.5)
        "person_id": pid,
        "expires_at": rows.to_json("timestamptz", now + timedelta(minutes=TICKET_MINUTES)),
        "role": role,
        "as": as_,
        "name": _name_of(db, pid),  # O03r '○○ 님, 이 폰에서 계속 쓸까요?'
        "room_name": _room_name(db, pid),
        "family_count": _family_count(db, pid),
        "last_saved_at": rows.to_json("timestamptz", saved) if saved else None,
        # O03r '이 폰에서 계속 쓸까요?': 예전 폰이 살아 있으면 이름(기종) · 마지막 사용 · 판. 기종을 모르면 name은 None
        "old_phone": _phone(db, old),
        # 이미 풀렸거나 앱을 지운 폰도 보여 준다: 이어 쓸지는 늘 묻는다(D-1226-57)
        "last_phone": _phone(db, last),
        "med_count": _med_count(db, pid),
        "same_phone": same,
        "reauth": ask,
        "email_hint": mask_email(claims.email),
    }


def restore(
    db: Session, actor: Actor, device: Device, ticket: str, id_token: str | None = None, *, two_step: bool = False
) -> tuple[dict, list[tuple[str, str]]]:
    """POST /v1/identity/restore: 표 확인 → 이 폰을 그 사람 · 역할로 잇고 같은 역할의 예전 폰은 푼다.
    이후는 옮기기와 같다(폰이 pull · 허락 · 알람 다시 걸기).
    reauth로 받은 표면 카카오를 다시 확인한 id_token을 함께 보낸다(FR-PLT-020, 아니면 IDN0008).
    two_step(WDR-2): 다른 폰이면 받기만 하고 [옮기기 마치기]까지 이전 폰을 그대로 둔다. 같은 폰을 다시 깐 것이면 바로.
    (답, 커밋 뒤 신호 보낼 이전 폰)을 돌려준다"""
    now = rows.now()
    t = db.scalar(
        sa.select(Transfer).where(
            Transfer.token_hash == hashlib.sha256(ticket.encode()).hexdigest(), Transfer.method == "account"
        )
    )
    me = actor.person_id
    # 사람이 있는 폰은 '예전 기록으로 가기'로 받은 표로만(그 사이 역할 · 가족이 바뀌었으면 멈춘다)
    if me and not (t is not None and (t.note or "").startswith(SWITCH_NOTE)):
        raise errors.fail(errors.PERSON_ALREADY)
    if (
        t is None
        or t.status != "open"
        or str(t.to_device_id) != str(device.id)
        or rows._aware(t.expires_at) <= now
        or not _alive(db, str(t.person_id))
    ):
        raise errors.fail(errors.IDN_NO_RECORD)
    pid = str(t.person_id)
    if me and not _can_switch(db, me, pid):
        raise errors.fail(errors.IDN_TAKEN, can_return=False)
    ap = _live_link_of_person(db, pid)
    if ap is None:  # 표를 받은 뒤 끊겼다
        raise errors.fail(errors.IDN_NO_RECORD)
    ident = _identity_of_account(db, ap.account_id)
    same = _same_phone(db, _last_device(db, pid, live=True) or _last_device(db, pid, live=False), device)
    if (t.note or "").startswith(REAUTH_NOTE) and not (ident and _reauthed(db, ident, id_token)):
        raise errors.fail(errors.IDN_REAUTH)
    role = role_of(db, pid)
    actor.person_id = pid
    set_session(db, person_ids={pid}, me=pid, device=actor.device_id)
    people.attach_device(db, device, pid, role)
    from .transfers import _copy_setting

    olds = db.scalars(
        sa.select(Device).where(
            Device.person_id == pid,
            Device.role == role,
            Device.revoked_at.is_(None),
            Device.moving_until.is_(None),
            Device.id != str(device.id),
            ~Device.token_hash.startswith("server-"),
        )
    ).all()
    src = db.get(Device, t.from_device_id) if t.from_device_id else (olds[0] if olds else None)
    if src is not None:
        _copy_setting(db, str(src.id), str(device.id), pid)
    if ident is not None:
        ident.last_auth_at = now
    if two_step and not same and not me:
        phones = moves.begin(db, device, t, now)
        history.trace(db, f"identity:{ap.account_id}", "identity_restore", device_id=actor.device_id, ref="0")
        return {"person_id": pid, "role": role, "released": 0, "moving": True}, phones
    moves.fold_others(db, device, pid, now)
    phones = handover.release(db, list(olds), "account", now)
    t.status = "used"
    t.used_at = now
    if not same:  # 앱을 다시 깐 같은 폰은 '새 폰'이 아니다
        handover.family_line(db, pid, str(device.id), str(t.id))
    history.trace(db, f"identity:{ap.account_id}", "identity_restore", device_id=actor.device_id, ref=f"{len(olds)}")
    return {"person_id": pid, "role": role, "released": len(olds)}, phones
