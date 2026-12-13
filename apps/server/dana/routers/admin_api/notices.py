"""공지 쓰기 · 게시 · 고치기(SRV-ADM-13, 관리자 와이어프레임 v4.2 ⑬ · A6 제안 4) + 홈 배너(SRV-ADM-14, ⑭ · 제안 5).

공지
- 앱 '더보기 › 공지'(X17 · X17a)에 게시. 중요 공지는 앱이 다나 소식 방(C12, 아이 폰 없음)에 한 줄로 보이고,
  서버가 가족 폰(아이 폰 빼고)에 '공지' 신호를 보낸다. 지금 APK는 이 신호를 모르고 무시 → 다음 APK부터 알림 한 줄.
- 중요 공지 게시(새로 중요가 되는 때)는 confirm=true가 있어야 한다(알림은 되돌릴 수 없음). 이번 주 소식(중요 공지)이
  이미 1건 이상이면 경고만(막지 않음, B-11 주 1회 상한).
- 읽음 수 = notice_read 수 / 공지를 받는 사람 수(해제 안 된 폰이 있는 사람, 아이 폰 사람 빼고).
배너
- H1 오늘 약 아래 한 칸, 앱은 켜짐 · 기간 안 · 순서대로 3장까지 보인다. 그림은 앱이 쓰지 않아 올리지 않음(대체 글만).
- 누르면: 앱이 아는 곳만(MN1 새 약 · X3 가족 · X14c 다시 동의 · notice:<있는 공지>).
- 고칠 때마다 판 +1. 켜진(기간 안) 배너가 3장을 넘으면 경고(앱에는 순서 앞 3장만).
모든 쓰기는 감사(admin_audit)에 남는다. 응답에 사람 이름 · 건강 정보는 없다.
"""

import uuid
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import crypto, errors, history, push
from ...access import bypass
from ...db import get_db
from ...models import Banner, Device, Notice, NoticeRead
from ...notices import MAX_BANNERS
from ...schema import TABLES
from .auth import Admin, current_admin, record

router = APIRouter(include_in_schema=False)

SEOUL = ZoneInfo("Asia/Seoul")
APP_LINKS = {"MN1": "새 약 등록(MN1)", "X3": "가족(X3)", "X14c": "다시 동의(X14c)"}
WEEK_LIMIT = 1  # 다나 소식 방 글(F · G) 주 1회(B-11)


def _aw(t: datetime) -> datetime:
    """DB 시각을 시간대 있는 값으로(SQLite는 시간대 없이 돌려줌)"""
    return t if t.tzinfo else t.replace(tzinfo=UTC)


def _start(d: date) -> datetime:
    return datetime.combine(d, time(0), SEOUL).astimezone(UTC)  # DB에는 UTC로(SQLite는 시간대를 버림)


def _end(d: date | None) -> datetime | None:
    """끝 날 하루 끝까지(다음 날 0시 앞)"""
    return datetime.combine(d + timedelta(days=1), time(0), SEOUL).astimezone(UTC) if d else None


def _day(t: datetime | None, *, end: bool = False) -> str | None:
    if t is None:
        return None
    local = _aw(t).astimezone(SEOUL)
    return (local - timedelta(days=1) if end else local).date().isoformat()


def _period(starts: date, ends: date | None) -> tuple[datetime, datetime | None]:
    if ends is not None and ends < starts:
        raise errors.fail(errors.ADMIN_BAD_PERIOD)
    return _start(starts), _end(ends)


def _live(starts: datetime, ends: datetime | None, now: datetime) -> bool:
    return _aw(starts) <= now and (ends is None or _aw(ends) > now)


def _is_uuid(v: str) -> bool:
    try:
        uuid.UUID(v)
    except ValueError:
        return False
    return True


def _check_link(db: Session, link: str) -> str:
    link = (link or "").strip()
    if not link or link in APP_LINKS:
        return link
    if link.startswith("notice:") and _is_uuid(link[7:]) and db.get(Notice, link[7:]) is not None:
        return link
    raise errors.fail(errors.ADMIN_BAD_LINK)


def _audience(db: Session) -> int:
    """공지를 받는 사람 수: 해제 안 된 폰이 있는 사람(아이 폰 사람 빼고)"""
    p = TABLES["person"]
    q = (
        sa.select(sa.func.count(sa.distinct(Device.person_id)))
        .join(p, p.c.id == Device.person_id)
        .where(Device.revoked_at.is_(None), p.c.phone_kind != "child")
    )
    return int(db.execute(q).scalar_one() or 0)


def _week_news(db: Session, now: datetime) -> int:
    local = now.astimezone(SEOUL)
    monday = _start((local - timedelta(days=local.weekday())).date())
    q = sa.select(sa.func.count()).where(
        Notice.important.is_(True), Notice.published.is_(True), Notice.starts_at >= monday
    )
    return int(db.execute(q).scalar_one() or 0)


# ── 공지 ─────────────────────────────────────────────────────────


def _notice(n: Notice, reads: dict[str, int], now: datetime) -> dict:
    live = bool(n.published) and _live(n.starts_at, n.ends_at, now)
    state = (
        "hidden"
        if not n.published
        else ("live" if live else ("ended" if n.ends_at and _aw(n.ends_at) <= now else "waiting"))
    )
    return {
        "id": str(n.id),
        "title": n.title,
        "body": n.body,
        "link": n.link,
        "important": bool(n.important),
        "pinned": bool(n.pinned),
        "published": bool(n.published),
        "state": state,
        "starts": _day(n.starts_at),
        "ends": _day(n.ends_at, end=True),
        "reads": reads.get(str(n.id), 0),
        "updated_at": history.as_iso(n.updated_at),
    }


@router.get("/notices")
def notice_list(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    with bypass(db):  # notice_read · person · device는 RLS 표
        return _notice_list(db)


def _notice_list(db: Session) -> dict:
    now = history.now()
    reads = {
        str(nid): int(c)
        for nid, c in db.execute(sa.select(NoticeRead.notice_id, sa.func.count()).group_by(NoticeRead.notice_id))
    }
    items = [
        _notice(n, reads, now)
        for n in db.scalars(sa.select(Notice).order_by(Notice.pinned.desc(), Notice.starts_at.desc()).limit(100))
    ]
    return {
        "items": items,
        "audience": _audience(db),
        "week_news": _week_news(db, now),
        "week_limit": WEEK_LIMIT,
        "links": APP_LINKS,
    }


class NoticeIn(BaseModel):
    title: str = Field(min_length=1, max_length=60)
    body: str = Field(min_length=1, max_length=2000)
    link: str = Field(default="", max_length=60)
    starts: date
    ends: date | None = None
    pinned: bool = False
    important: bool = False
    published: bool = True
    confirm: bool = False  # 중요 공지 알림 확인


def _signal(db: Session, notice_id: str) -> dict:
    """중요 공지 신호(내용 없음, t=notice) → 아이 폰 빼고 가족 폰. push_log에 남김"""
    send = push.tester()
    p = TABLES["person"]
    q = (
        sa.select(Device)
        .join(p, p.c.id == Device.person_id)
        .where(Device.revoked_at.is_(None), p.c.phone_kind != "child")
    )
    sent = failed = 0
    for dev in db.scalars(q):
        ok, why = False, "no_fcm" if send is None else ("no_token" if not dev.push_token else None)
        if send is not None and dev.push_token:
            try:
                keys = crypto.keys_for(db, str(dev.person_id), create=False)
                token = crypto.decrypt(keys, "device", "push_token", str(dev.id), bytes(dev.push_token))
                ok, why = send.try_send(token, "notice")
            except Exception as e:  # noqa: BLE001 — 키가 없으면(파기됨) 보내지 못함
                ok, why = False, type(e).__name__
        history.push_logged(db, str(dev.id), "notice", ok, why, f"notice:{notice_id}"[:80])
        sent, failed = (sent + 1, failed) if ok else (sent, failed + 1)
    return {"sent": sent, "failed": failed}


def _save_notice(db: Session, admin: Admin, n: Notice, body: NoticeIn, *, was_loud: bool, action: str) -> dict:
    starts, ends = _period(body.starts, body.ends)
    link = _check_link(db, body.link)
    loud = body.important and body.published
    now = history.now()
    week = _week_news(db, now)
    if loud and not was_loud and not body.confirm:
        raise errors.fail(errors.ADMIN_CONFIRM_IMPORTANT, week_news=week, week_limit=WEEK_LIMIT, audience=_audience(db))
    n.title, n.body, n.link = body.title.strip(), body.body.strip(), link
    n.starts_at, n.ends_at = starts, ends
    n.pinned, n.important, n.published = body.pinned, body.important, body.published
    n.updated_at = now
    db.flush()
    signal = _signal(db, str(n.id)) if loud and not was_loud and _live(starts, ends, now) else None
    flags = (
        " · ".join(w for w, on in (("고정", n.pinned), ("중요", n.important), ("게시", n.published)) if on) or "숨김"
    )
    record(db, admin, action=action, target=f"공지 {str(n.id)[:8]}", reason=f"{n.title[:30]} ({flags})", ok=True)
    db.commit()
    out = _notice(n, {}, now)
    out["signal"] = signal
    out["week_warn"] = loud and not was_loud and week >= WEEK_LIMIT
    return out


@router.post("/notices")
def notice_create(body: NoticeIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    with bypass(db):
        n = Notice(title="", body="")
        db.add(n)
        return _save_notice(db, admin, n, body, was_loud=False, action="notice_create")


@router.patch("/notices/{notice_id}")
def notice_update(
    notice_id: str, body: NoticeIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    with bypass(db):
        n = db.get(Notice, notice_id)
        if n is None:
            raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
        was = bool(n.important) and bool(n.published)
        return _save_notice(db, admin, n, body, was_loud=was, action="notice_update")


# ── 배너 ─────────────────────────────────────────────────────────


def _banner(b: Banner, now: datetime) -> dict:
    return {
        "id": str(b.id),
        "title": b.title,
        "sub": b.sub,
        "alt_text": b.alt_text,
        "link": b.link,
        "kind": b.kind,
        "order": b.ord,
        "on": b.status == "on",
        "live": b.status == "on" and _live(b.starts_at, b.ends_at, now),
        "starts": _day(b.starts_at),
        "ends": _day(b.ends_at, end=True),
        "version": b.version,
    }


def _banner_list(db: Session) -> dict:
    now = history.now()
    items = [_banner(b, now) for b in db.scalars(sa.select(Banner).order_by(Banner.ord, Banner.starts_at))]
    live = [b for b in items if b["live"]]
    shown = {b["id"] for b in live[:MAX_BANNERS]}
    for b in items:
        b["shown"] = b["id"] in shown
    notices = [
        {"link": f"notice:{n.id}", "title": n.title}
        for n in db.scalars(
            sa.select(Notice).where(Notice.published.is_(True)).order_by(Notice.starts_at.desc()).limit(20)
        )
    ]
    return {"items": items, "live": len(live), "max": MAX_BANNERS, "links": APP_LINKS, "notices": notices}


@router.get("/banners")
def banner_list(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    with bypass(db):
        return _banner_list(db)


class BannerIn(BaseModel):
    title: str = Field(min_length=1, max_length=40)
    sub: str = Field(default="", max_length=60)
    alt_text: str = Field(default="", max_length=100)
    link: str = Field(min_length=1, max_length=60)
    starts: date
    ends: date | None = None
    order: int = Field(default=1, ge=1, le=99)
    on: bool = True


def _save_banner(db: Session, admin: Admin, b: Banner, body: BannerIn, action: str) -> dict:
    starts, ends = _period(body.starts, body.ends)
    link = _check_link(db, body.link)
    if not link:
        raise errors.fail(errors.ADMIN_BAD_LINK)
    b.title, b.sub, b.alt_text, b.link = body.title.strip(), body.sub.strip(), body.alt_text.strip(), link
    b.kind = "notice" if link.startswith("notice:") else "app"
    b.starts_at, b.ends_at, b.ord, b.status = starts, ends, body.order, "on" if body.on else "off"
    b.version = (b.version or 0) + 1
    db.flush()
    record(
        db,
        admin,
        action=action,
        target=f"배너 {str(b.id)[:8]}",
        reason=f"{b.title[:30]} · 판 {b.version} · {'켬' if body.on else '끔'}",
        ok=True,
    )
    db.commit()
    out = _banner_list(db)
    out["saved"] = str(b.id)
    out["over"] = out["live"] > MAX_BANNERS
    return out


@router.post("/banners")
def banner_create(body: BannerIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    with bypass(db):
        b = Banner(title="", version=0)
        db.add(b)
        return _save_banner(db, admin, b, body, "banner_create")


@router.patch("/banners/{banner_id}")
def banner_update(
    banner_id: str, body: BannerIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    with bypass(db):
        b = db.get(Banner, banner_id)
        if b is None:
            raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
        return _save_banner(db, admin, b, body, "banner_update")
