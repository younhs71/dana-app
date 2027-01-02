"""사람 만들기와 초대(OGN · OP11 · OF1 · OG2).

보호자가 먼저 사람을 만들고(폰 없어도 됨), 그 사람의 폰은 역할을 담은 초대로 나중에 붙는다(FR-SHR-007·008).
"""

import hashlib
import secrets
import uuid
from datetime import date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from sqlalchemy.orm import Session, object_session

from . import errors, knobs, rows
from .access import Actor, bypass, set_session
from .alerts import _name, backfill_guardian_names
from .models import Device
from .schema import TABLES

LIFE_TIME_DEFAULTS = {
    "before_breakfast": time(7, 30),
    "morning": time(8, 0),
    "lunch": time(12, 30),
    "dinner": time(19, 0),
    "bedtime": time(22, 0),
}
# 방 구조 · 보호자 역할 설계 v4.0 2.1(희성님 12/19 01:36): 보호자 처음 값은 모든 환자 유형이 같다 —
# 대신 적기 켬(manage) · 알림 받기 '약을 안 먹었을 때만'(no_record 30분, on_time 끔) · 방식 푸시(alert_pref.style 기본)
ALERT_DEFAULTS = (
    ("on_time", False),
    ("no_record", True),
    ("risk_card", True),
    ("daily_summary", False),
    ("visit", True),
    ("end_soon", True),
)
# 처음 아픈 곳 목록: 흔한 불편, 중요 표시는 0개(R14, 앱이 증상을 정하지 않음). 기본 지속은 S9 예시
# B4 v4.9 S1과 같은 8개(D-B4-03, 희성님 12/18 고치기): 팔·다리 · 그 밖 더함
PLACE_DEFAULTS = (
    ("머리", 30),
    ("배", 30),
    ("어지러움", 10),
    ("목", 30),
    ("피곤함", None),
    ("열", None),
    ("팔·다리", 30),
    ("그 밖", None),
)


def link_days(db: Session | None) -> int:
    return knobs.value(db, "invite_link_days")


def code_minutes(db: Session | None) -> int:
    return knobs.value(db, "invite_code_minutes")


def code_tries(db: Session | None) -> int:
    return knobs.value(db, "code_tries")


def _new_id() -> str:
    return str(uuid.uuid4())


def _age(birth_year: int, today: date | None = None) -> int:
    return (today or date.today()).year - birth_year


def severity_scale(birth_year: int | None, today: date | None = None) -> str:
    """세기 말 세트. 어르신도 어른과 같은 5단계(명세 v4.84 ②) — elder3은 그 전에 만든 사람에게만 남아 있다"""
    return "child3" if birth_year is not None and _age(birth_year, today) <= 13 else "adult5"


def calm_motion(db: Session | None, birth_year: int | None, today: date | None = None) -> bool:
    """움직임을 한 단계 적게 시작할 나이(B5 2.5): 13세 이하 · 어르신 추천 나이(설정 elder_from_age) 이상"""
    if birth_year is None:
        return False
    age = _age(birth_year, today)
    return age <= 13 or age >= knobs.value(db, "elder_from_age")


def _sub(db: Session, actor: Actor, table: str, values: dict) -> None:
    rows.insert(db, table, {"id": _new_id(), **values}, actor_person=actor.person_id, actor_device=actor.device_id)


def create_person(db: Session, actor: Actor, data: dict, *, guardian_id: str) -> str:
    """사람 한 명과 기본값(생활 시간 4칸, 방 2개, 사람 설정, 챙김 관계, 보호자 알림)을 한 트랜잭션에."""
    pid = data.get("id") or _new_id()
    actor.grant(db, pid, "self" if guardian_id == pid else "manage")
    if actor.person_id is None:  # 이 폰의 첫 사람: 행의 '누가'가 자기 자신
        actor.person_id = pid
        set_session(db, person_ids=set(actor.allowed), me=pid, device=actor.device_id)
    values = {
        "id": pid,
        "display_name": data["display_name"],
        "birth_year": data.get("birth_year"),
        "relation": data.get("relation", "self"),
        "phone_kind": data.get("phone_kind", "none"),
        "severity_scale": severity_scale(data.get("birth_year")),
        "time_zone": data.get("time_zone", "Asia/Seoul"),
        "created_by": actor.person_id,
    }
    if calm_motion(db, data.get("birth_year")):
        values["motion"] = "less"
    rows.check_enums("person", values)
    rows.insert(db, "person", values, actor_person=actor.person_id, actor_device=actor.device_id)
    _sub(
        db,
        actor,
        "care_link",
        {
            "person_id": pid,
            "guardian_id": guardian_id,
            "permission": "manage",
            # B-5: 부르는 말은 필수 — 본인은 자기 이름, 보호자는 적어 준 말(옛 폰이 안 보내면 보호자 이름)
            "guardian_name": data["display_name"]
            if guardian_id == pid
            else (str(data.get("guardian_name") or "").strip() or _name(db, guardian_id)),
        },
    )
    for slot, at in LIFE_TIME_DEFAULTS.items():
        _sub(db, actor, "life_time", {"person_id": pid, "slot": slot, "at_time": at})
    for kind in ("yeonami", "family"):
        _sub(db, actor, "chat_room", {"person_id": pid, "kind": kind})
    _sub(db, actor, "person_setting", {"person_id": pid, "snooze_options": [10, 20, 30, 60, "meal", "custom"]})
    for order, (place, minutes) in enumerate(PLACE_DEFAULTS):
        _sub(
            db,
            actor,
            "symptom_place",
            {"person_id": pid, "name": place, "sort_order": order, "important": False, "default_duration_min": minutes},
        )
    if guardian_id != pid:
        alert_defaults(db, actor, pid, guardian_id)
    return pid


def alert_defaults(db: Session, actor: Actor, person_id: str, guardian_id: str) -> None:
    """보호자 알림 기본값(기록 없음 30분·많이 아파요 켬).
    살아 있는 줄이 하나라도 있으면 그대로 둔다(보호자가 고친 값 지키기).
    빼었다가 다시 이어진 보호자는 지운 줄을 기본값으로 되살린다(같은 종류는 한 줄뿐, UNIQUE)."""
    ap = TABLES["alert_pref"]
    with bypass(db):
        have = db.execute(sa.select(ap).where(ap.c.person_id == person_id, ap.c.receiver_id == guardian_id)).all()
    if any(r.deleted_at is None for r in have):
        return
    old = {r.kind: r for r in have}

    def first(kind: str) -> dict:
        # 설정값 late_notice_min(S1): '놓쳤을 때' 처음 간격. 보호자가 나중에 고친 값은 건드리지 않는다(위 return)
        return {"delay_min": knobs.value(db, "late_notice_min")} if kind == "no_record" else {}

    for kind, on in ALERT_DEFAULTS:
        if kind in old:
            r = old[kind]
            with bypass(db):
                rows.update(
                    db,
                    "alert_pref",
                    str(r.id),
                    {"deleted_at": None, "enabled": on, **first(kind)},
                    version=r.version,
                    actor_person=actor.person_id,
                    actor_device=actor.device_id,
                    person_id=person_id,
                )
        else:
            _sub(
                db,
                actor,
                "alert_pref",
                {"person_id": person_id, "receiver_id": guardian_id, "kind": kind, "enabled": on, **first(kind)},
            )


def refuse_kid_on_iphone(db: Session, device: Device, person_id: str) -> None:
    """API-IOS-07: 아이폰에는 아이 화면과 약 알람이 없다. 잇거나 옮기기 '전'에 멈춘다(쓰던 폰은 그대로 울린다)"""
    if device.platform != "ios":
        return
    p = TABLES["person"]
    with bypass(db):
        kind = db.execute(sa.select(p.c.phone_kind).where(p.c.id == person_id)).scalar()
    if kind == "child":
        raise errors.fail(errors.KID_ON_IPHONE)


def attach_device(db: Session, device: Device, person_id: str, role: str) -> None:
    refuse_kid_on_iphone(db, device, person_id)
    device.person_id = person_id
    device.role = role
    ds = TABLES["device_setting"]
    if db.execute(sa.select(ds.c.id).where(ds.c.device_id == str(device.id))).first() is None:
        p = TABLES["person"]
        kind = db.execute(sa.select(p.c.phone_kind).where(p.c.id == person_id)).scalar()
        rows.insert(
            db,
            "device_setting",
            {
                "id": _new_id(),
                "device_id": str(device.id),
                "quiet_start": time(22),
                "quiet_end": time(7),
                "night_close_time": time(22),
                "night_close_on": not (role == "patient_phone" and kind == "child"),
            },
            actor_person=person_id,
            actor_device=str(device.id),
        )


# ── 초대 ─────────────────────────────────────────────────────────────────────


def _h(value: str) -> bytes:
    return hashlib.sha256(value.encode()).digest()


# I-024(희성님 12/6 결정 · 22:4x 세부): 다른 가족(보호자 폰) 초대는 만들 때마다 ④ 공유 동의를 받는다.
# 받는 사람이 정해지는 때(초대 화면)에 동의 줄이 서버에 닿은 지 30분 안이어야 한다.
# 아이 폰(patient_phone)은 본인 폰이라 받지 않는다
SHARE_CONSENT_MINUTES = 30


def _share_consent_fresh(db: Session, person_id: str, now: datetime) -> bool:
    c = TABLES["consent"]
    row = db.execute(
        sa.select(c.c.granted, c.c.created_at)
        .where(c.c.person_id == person_id, c.c.kind == "share_guardian", c.c.deleted_at.is_(None))
        .order_by(c.c.created_at.desc(), c.c.seq.desc())
        .limit(1)
    ).first()
    return bool(row and row.granted and rows._aware(row.created_at) > now - timedelta(minutes=SHARE_CONSENT_MINUTES))


def _free_code(db: Session, now: datetime) -> str:
    inv = TABLES["invite"]
    while True:
        code = f"{secrets.randbelow(10**6):06d}"
        clash = db.execute(
            sa.select(inv.c.id).where(inv.c.code_hash == _h(code), inv.c.status == "open", inv.c.code_expires_at > now)
        ).first()
        if clash is None:
            return code


def _patient_consent_ok(db: Session, person_id: str) -> bool:
    from .sync import consent_ok  # 순환 import 피하기(sync → people 없음)

    return consent_ok(db, person_id)


def is_patient(db: Session, person_id: str) -> bool:
    """설계 v4.1 R-02: 이 사람이 환자로 시작했나 — 자기 '같이 보기(share)' 동의 줄이나 약이 있으면 환자.

    share 줄은 인트로에서 환자에게만 쓴다(동의 · 거절 모두). 보호자도 공지의 '새 문구 동의'(X14c)를 누르면
    자기에게 sensitive · overseas 줄이 생기므로, 동의 줄이 있다는 것만으로는 환자로 보지 않는다(원인표 C4)."""
    c, m = TABLES["consent"], TABLES["medication"]
    own_share = sa.and_(c.c.person_id == person_id, c.c.kind == "share")
    with bypass(db):
        return (
            db.execute(sa.select(c.c.id).where(own_share).limit(1)).first() is not None
            or db.execute(sa.select(m.c.id).where(m.c.person_id == person_id).limit(1)).first() is not None
        )


def role_fixed(db: Session, actor: Actor, target: str | None = None) -> str | None:
    """R-02: 이미 역할이 정해진 폰이면 그 역할('보호자' / '환자'), 아니면 None.
    보호자 폰 = 다른 사람(target 말고)을 챙기는 폰, 환자 폰 = 자기 기록(같이 보기 동의 · 약)이 있는 폰."""
    from . import access

    if not actor.person_id or not access.PAIR_RULE:
        return None
    if any(pid not in (actor.person_id, target) for pid in actor.allowed):
        return "보호자"
    if not actor.is_guardian and is_patient(db, actor.person_id):
        return "환자"
    return None


def need_account(db: Session, actor: Actor) -> None:
    """설계 v4.1 P-7: 스위치 family_requires_account가 켜지면 가족(보호자)을 부르는 사람도 가입돼 있어야 한다.
    새 초대를 만들 때만 본다 — 이미 이어진 가족과 아이 폰 연결(QR · 코드)은 그대로(IT-AC-030E)"""
    if knobs.value(db, "family_requires_account") != 1:
        return
    from . import identity

    if not identity.status(db, actor)["linked"]:
        raise errors.fail(errors.NEED_ACCOUNT)


def own_phone(db: Session, person_id: str) -> Device | None:
    """그 사람이 쓰고 있는 본인 폰(가장 최근 것). device.role로 가리지 않는다 — 혼자 시작한 환자의 폰은
    초대로 들어온 적이 없어 role이 guardian_phone이다(D-0102-05)."""
    return (
        db.query(Device)
        .filter(Device.person_id == person_id, Device.revoked_at.is_(None), Device.moving_until.is_(None))
        .order_by(Device.created_at.desc())
        .first()
    )


def need_patient_inviter(db: Session, actor: Actor, person_id: str) -> None:
    """명세 v4.152(희성님 1/1 14:48): 환자 본인 폰이 연결돼 있으면 가족은 환자만 초대한다(동의도 본인이).
    아이 폰은 초대 화면이 없고, 본인 폰이 없으면 부를 사람이 없으니 챙기는 가족이 초대한다.
    새 초대를 만들 때만 본다 — 이미 이어진 가족과 보내 둔 초대는 그대로."""
    if person_id == actor.person_id:
        return
    p = TABLES["person"]
    with bypass(db):
        kind = db.execute(sa.select(p.c.phone_kind).where(p.c.id == person_id)).scalar()
        linked = own_phone(db, person_id)
    if kind != "child" and linked is not None:
        raise errors.fail(errors.PATIENT_INVITES)


def need_share(db: Session, person_id: str, now: datetime) -> None:
    """보호자 폰 초대 앞의 동의: ④(초대마다, 30분 안) + 가족과 나누기 동의(share · sensitive …, 설계 v4.1 R-08).
    (인트로 '혼자만 볼게요'인 채 초대하면 연결은 되고 기록은 못 올라가던 결함, 12/19 원인 분석)"""
    if not _share_consent_fresh(db, person_id, now) or not _patient_consent_ok(db, person_id):
        raise errors.fail(errors.NEED_SHARE_CONSENT)


def create_invite(
    db: Session,
    actor: Actor,
    person_id: str,
    role: str,
    permission: str | None,
    relation: str | None = None,
    alert_mode: str | None = None,
) -> dict:
    if not actor.can_write(person_id, "invite"):
        raise errors.fail(errors.FORBIDDEN)
    now = rows.now()
    if role == "guardian_phone":
        need_patient_inviter(db, actor, person_id)
        need_account(db, actor)
        need_share(db, person_id, now)
    link = secrets.token_urlsafe(32)
    code = _free_code(db, now)
    iid = _new_id()
    values = {
        "id": iid,
        "person_id": person_id,
        "role": role,
        # 설계 v4.0 2.1: 보호자 처음 값은 '대신 적기 켬'(manage). 초대 화면에서 고르면 그 값
        "permission": permission or ("manage" if role == "guardian_phone" else None),
        "link_hash": _h(link),
        "link_expires_at": now + timedelta(days=link_days(db)),
        "code_hash": _h(code),
        "code_expires_at": now + timedelta(minutes=code_minutes(db)),
        "status": "open",
        # R-03: 초대에 담은 관계(엄마 등) — 받은 폰의 OGM에 처음 골라져 있다
        "guardian_name": ((relation or "").strip()[:20] or None) if role == "guardian_phone" else None,
        # 정의 v4.2 1장: 이 줄은 늘 가족초대(일반초대 = 앱 추천은 줄을 만들지 않는다)
        "kind": "family",
        # G1 웹 페이지가 코드를 같이 보여 준다(E: 봉투 키 암호문, 10분)
        "code": code,
        # F2 약 알림: 마지막 확인 때 처음 값으로 쓴다
        "alert_mode": (alert_mode or "missed") if role == "guardian_phone" else None,
    }
    rows.check_enums("invite", values)
    rows.insert(db, "invite", values, actor_person=actor.person_id, actor_device=actor.device_id)
    return {
        "invite_id": iid,
        "link_token": link,
        "code": code,
        "link_expires_at": rows.to_json("timestamptz", values["link_expires_at"]),
        "code_expires_at": rows.to_json("timestamptz", values["code_expires_at"]),
    }


def renew_code(db: Session, actor: Actor, invite_id: str) -> dict:
    """희성님 12/12 23:14: 코드(10분)가 지나면 '새 코드 받기' — 같은 초대에 새 코드, 링크(7일 · 한 번)는 그대로."""
    inv = TABLES["invite"]
    row = db.execute(sa.select(inv).where(inv.c.id == invite_id)).first()
    if row is None or not actor.can_write(str(row.person_id), "invite"):
        raise errors.fail(errors.INVITE_NOT_FOUND)
    now = rows.now()
    if row.status != "open":
        raise errors.fail(errors.INVITE_NOT_FOUND)
    if rows._aware(row.link_expires_at) <= now:
        raise errors.fail(errors.INVITE_EXPIRED)
    code = _free_code(db, now)
    exp = now + timedelta(minutes=code_minutes(db))
    rows.update(
        db,
        "invite",
        str(row.id),
        {"code_hash": _h(code), "code_expires_at": exp, "code": code},
        version=row.version,
        actor_person=actor.person_id,
        actor_device=actor.device_id,
        person_id=str(row.person_id),
    )
    return {"invite_id": str(row.id), "code": code, "code_expires_at": rows.to_json("timestamptz", exp)}


def renew_link(db: Session, actor: Actor, invite_id: str) -> dict:
    """X7L [다시 보내기]: 같은 초대에 새 링크, 기한도 새로 센다. 앞에 보낸 링크와 코드는 못 쓴다
    (서버에는 링크의 해시만 있어 같은 링크를 다시 줄 수 없고, 잘못 보낸 링크를 막는 길이기도 하다)"""
    inv = TABLES["invite"]
    row = db.execute(sa.select(inv).where(inv.c.id == invite_id, inv.c.via == "link")).first()
    if row is None or row.status != "open" or not actor.can_write(str(row.person_id), "invite"):
        raise errors.fail(errors.INVITE_NOT_FOUND)
    if row.role == "guardian_phone" and not _patient_consent_ok(db, str(row.person_id)):
        raise errors.fail(errors.NEED_SHARE_CONSENT)
    link = secrets.token_urlsafe(32)
    exp = rows.now() + timedelta(days=link_days(db))
    rows.update(
        db,
        "invite",
        str(row.id),
        {"link_hash": _h(link), "link_expires_at": exp, "code_hash": None, "code_expires_at": None, "code": None},
        version=row.version,
        actor_person=actor.person_id,
        actor_device=actor.device_id,
        person_id=str(row.person_id),
    )
    return {"invite_id": str(row.id), "link_token": link, "link_expires_at": rows.to_json("timestamptz", exp)}


def page_code(db: Session, link_token: str) -> tuple[str, str] | None:
    """G1 웹 페이지(`/i/{토큰}`, 명세 v4.21 · 정의 v4.2 1장): 살아 있는 초대면 (역할, 6자리 코드).
    코드가 지났으면 같은 초대에 새 코드(10분)를 만든다. 링크가 지났거나 쓴 초대면 None.
    링크를 가진 사람은 이미 받아들일 수 있으므로 코드를 보여 줘도 새로 열리는 길은 없다."""
    inv = TABLES["invite"]
    now = rows.now()
    with bypass(db):
        row = db.execute(sa.select(inv).where(inv.c.link_hash == _h(link_token))).first()
        if row is None or row.status != "open" or rows._aware(row.link_expires_at) <= now:
            return None
        pid = str(row.person_id)
        if row.code is not None and row.code_expires_at is not None and rows._aware(row.code_expires_at) > now:
            return str(row.role), str(rows.open_row(db, "invite", row)["code"])
        code = _free_code(db, now)
        rows.update(
            db,
            "invite",
            str(row.id),
            {"code_hash": _h(code), "code_expires_at": now + timedelta(minutes=code_minutes(db)), "code": code},
            version=row.version,
            actor_person=str(row.updated_by),
            actor_device=str(row.updated_device),
            person_id=pid,
        )
        return str(row.role), code


# 기기별 코드 실패(D-070): 기기 줄에 둔다. 5번 틀리면 6번째부터 10분 잠금(UT-OGC-12)
def _fail_window(device: Device, now: datetime) -> int:
    since = device.code_fail_since
    if since is None or rows._aware(since) <= now - timedelta(minutes=code_minutes(object_session(device))):
        return 0
    return int(device.code_fail_count or 0)


def tries_over(db: Session, device: Device, now: datetime) -> bool:
    """6자리 번호를 더 넣을 수 없나: 이 폰이 틀린 수, 또는 요즘 모든 폰이 틀린 수를 합쳐서 본다.
    링크 · QR은 긴 열쇠라 여기에 걸리지 않는다"""
    if _fail_window(device, now) >= code_tries(db):
        return True
    recent = Device.code_fail_since > now - timedelta(minutes=code_minutes(db))
    total = db.scalar(sa.select(sa.func.coalesce(sa.func.sum(Device.code_fail_count), 0)).where(recent))
    return int(total or 0) >= knobs.value(db, "code_tries_all")


def _check_tries(db: Session, device: Device, now: datetime) -> None:
    if tries_over(db, device, now):
        raise errors.fail(errors.INVITE_LOCKED, db=db)


def _count_fail(db: Session, device: Device, now: datetime) -> None:
    n = _fail_window(device, now)
    if n == 0:
        device.code_fail_since = now
    device.code_fail_count = n + 1
    db.commit()  # 아래에서 오류로 끝나도 셈은 남게


def join_patient(db: Session, actor: Actor, device: Device, target: str) -> None:
    """사람 없는 폰을 환자(target) 본인 폰으로 잇는다. 코드 · 링크 초대와 Google 주소 초대가 같이 쓴다"""
    actor.grant(db, target, "self")
    actor.person_id = target
    # R6 확인(K1 '가족이'): 보호자가 아이를 만든 뒤에 자기 이름을 적었으면 관계의 부르는 말이 비어 있다 → 지금 채움
    with bypass(db):
        backfill_guardian_names(db, actor.device_id, target)
    set_session(db, person_ids=set(actor.allowed), me=target, device=actor.device_id)
    attach_device(db, device, target, "patient_phone")
    # 설계 v4.0 1.1 ④: 보호자만 가입해 만든 '가상 환자'(폰 없음)에 본인 폰이 붙으면 같은 사람 · 같은 방이 이어지고
    # 그때부터 본인 폰(own)이다(새 사람을 만들지 않음). 아이 폰(child)은 그대로
    p = TABLES["person"]
    with bypass(db):
        cur = db.execute(sa.select(p).where(p.c.id == target)).first()
        if cur is not None and cur.phone_kind == "none":
            rows.update(
                db,
                "person",
                target,
                {"phone_kind": "own"},
                version=cur.version,
                actor_person=target,
                actor_device=actor.device_id,
                person_id=target,
            )


def new_guardian(db: Session, actor: Actor, device: Device, me: dict | None, relation: str | None) -> str:
    """초대로 처음 들어온 보호자 폰의 '나'. R-03: 이름은 이어진 뒤 OGM에서 — 그때까지 초대의 관계(없으면 '보호자')"""
    me = {**(me or {}), "display_name": (me or {}).get("display_name") or relation or "보호자"}
    mid = me.get("id") or _new_id()
    mine = create_person(db, actor, {**me, "id": mid, "relation": "self", "phone_kind": "own"}, guardian_id=mid)
    attach_device(db, device, mine, "guardian_phone")
    return mine


def link_guardian(db: Session, actor: Actor, target: str, permission: str, relation: str | None) -> None:
    """actor(보호자)를 target(환자)에 잇는다: 챙김 관계 · 알림 기본값 · 환자 방 '엄마가 함께해요' 한 줄"""
    cl = TABLES["care_link"]
    actor.grant(db, target, permission)
    with bypass(db):
        old = db.execute(sa.select(cl).where(cl.c.guardian_id == actor.person_id, cl.c.person_id == target)).first()
    if old is None:
        _sub(
            db,
            actor,
            "care_link",
            {
                "person_id": target,
                "guardian_id": actor.person_id,
                "permission": permission,
                "guardian_name": relation or _name(db, str(actor.person_id)),
            },
        )
    else:
        rows.update(
            db,
            "care_link",
            str(old.id),
            {
                "permission": permission,
                "deleted_at": None,
                "guardian_name": relation or _name(db, str(actor.person_id)),
            },
            version=old.version,
            actor_person=actor.person_id,
            actor_device=actor.device_id,
            person_id=target,
        )
    # 초대로 들어온 보호자도 알림을 받는다(전에는 직접 등록한 보호자만 기본값이 있어 푸시가 가지 않았다)
    alert_defaults(db, actor, target, str(actor.person_id))
    # 명세 v4.28 #11: 환자 방에 '엄마가 함께해요'(새로 이어졌거나 빠졌다 다시 이어질 때만)
    if old is None or old.deleted_at is not None:
        from . import record_lines
        from .josa import josa

        call = relation or _name(db, str(actor.person_id)) or "가족"
        with bypass(db):
            record_lines.post(
                db,
                target,
                "link_on",
                actor_person=actor.person_id,
                actor_device=actor.device_id,
                what=josa(call, "가"),
            )


def find_invite(
    db: Session, device: Device, *, link_token: str | None, code: str | None, expect: str | None = None
) -> Any:
    """링크나 6자리 코드로 열린 초대를 찾는다(OGL · OG2). 링크가 곧 열쇠이고, 코드는 틀린 횟수를 센다.
    없거나 쓴 초대는 INVITE_NOT_FOUND, 기한이 지났으면 INVITE_EXPIRED."""
    inv = TABLES["invite"]
    now = rows.now()
    if code is not None:
        _check_tries(db, device, now)
    with bypass(db):  # 아직 권한이 없는 사람의 초대를 찾는다
        if link_token:
            row = db.execute(sa.select(inv).where(inv.c.link_hash == _h(link_token))).first()
            expired = row is not None and rows._aware(row.link_expires_at) <= now
        else:
            row = db.execute(sa.select(inv).where(inv.c.code_hash == _h(code or ""), inv.c.status == "open")).first()
            expired = row is not None and (row.code_expires_at is None or rows._aware(row.code_expires_at) <= now)
    if row is None or row.status != "open":
        if code is not None:
            _count_fail(db, device, now)
        raise errors.fail(errors.INVITE_NOT_FOUND)
    # 정의 v4.2 1.1: 코드는 역할 안에서만 넣는다 — 환자 길은 폰 잇기 초대만,
    # 보호자 길(OG1)은 보호자 초대만 받는다. 다른 쪽 코드면 초대는 쓰지 않은 채로 '없는 초대'(틀린 수는 세지 않음)
    if expect is not None and row.role != expect:
        raise errors.fail(errors.INVITE_NOT_FOUND)
    if expired:
        raise errors.fail(errors.INVITE_EXPIRED)
    return row


CHILD_AGE = 14  # 만 14세 미만(법정대리인 동의 기준, DEC-019)과 같은 나이


def joins_at_once(db: Session, row: Any) -> bool:
    """14세 미만 아이 폰 연결만 보낸 쪽 확인 없이 바로 잇는다(명세 v4.54). 나머지는 invites_account.accept_link"""
    if row.role != "patient_phone":
        return False
    p = TABLES["person"]
    with bypass(db):
        kid = rows.open_row(db, "person", db.execute(sa.select(p).where(p.c.id == row.person_id)).one())
    if kid["phone_kind"] != "child":
        return False
    # 해가 바뀌는 때는 그 사람 시간으로 본다(서버 시간으로는 1월 1일 아침 9시까지 한 살 어림)
    this_year = rows.now().astimezone(ZoneInfo(kid["time_zone"] or "Asia/Seoul")).year
    return kid["birth_year"] is None or this_year - kid["birth_year"] < CHILD_AGE


def accept_child_phone(db: Session, actor: Actor, device: Device, row: Any) -> dict:
    """아이 폰: 보호자가 옆에서 QR · 코드로 잇는다. 초대를 쓰고 바로 연결"""
    if actor.person_id:
        raise errors.fail(errors.PERSON_ALREADY)
    now = rows.now()
    target = str(row.person_id)
    join_patient(db, actor, device, target)
    with bypass(db):
        rows.update(
            db,
            "invite",
            str(row.id),
            {"status": "used", "used_device": actor.device_id, "used_at": now},
            version=row.version,
            actor_person=actor.person_id,
            actor_device=actor.device_id,
            person_id=target,
        )
    out = {"person_id": target, "role": row.role, "me": actor.person_id}
    # D-758-02: 코드로 이을 때도 받자마자 환자 이름을 알게(받기가 끝나기 전에도 OGM '○○ 님' 자리)
    with bypass(db):
        out["person_name"] = _name(db, target)
        # I-047: 아이 폰이 K1을 그리기 전에 보호자 부르는 말을 바로 알게(받기가 끝나기 전에도 "엄마가")
        cl = TABLES["care_link"]
        for r in db.execute(
            sa.select(cl).where(cl.c.person_id == target, cl.c.deleted_at.is_(None)).order_by(cl.c.created_at)
        ).all():
            name = rows.open_row(db, "care_link", r).get("guardian_name")
            if name:
                out["guardian_name"] = name
                break
    return out
