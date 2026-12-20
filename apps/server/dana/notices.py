"""공지 · 홈 배너 · 문서 판(B6: SRV-NTC-01 · SRV-BNR-01 · SRV-DOC-01).

- 공지(X17 · X17a): 운영자가 쓴 글. 읽음은 사람마다(notice_read). 중요 공지는 앱이 다나 소식 방(C12)에 한 줄로 보인다.
- 홈 배너(H1): 최대 3장. 기간 · 순서 · 켬/끔으로 거르고, 누르면 정해진 앱 화면 이름으로 간다.
- 문서 판(F-07): policy_doc 한 곳. 없으면 dana/legal/*.md(첫 판)를 읽는다. 다시 동의가 필요한 판은 reconsent_required.
"""

from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import knobs, legal, rows
from .models import Banner, Notice, NoticeRead, PolicyDoc
from .schema import TABLES

MAX_BANNERS = 3


def _iso(v: datetime | None) -> str | None:
    return rows.to_json("timestamptz", v)


def _live(n: Notice | Banner, now: datetime) -> bool:
    if n.ends_at is not None and rows._aware(n.ends_at) <= now:
        return False
    return rows._aware(n.starts_at) <= now


def notices_since(db: Session, pid: str | None, since: datetime | None, now: datetime | None = None) -> list[dict]:
    """since가 있으면 숨기거나 끝난 것도 보낸다(폰이 지우게: published=false). 처음 받을 때는 보이는 것만"""
    now = now or rows.now()
    q = sa.select(Notice)
    if since is not None:
        q = q.where(Notice.updated_at > since)
    read = set()
    if pid:
        read = set(db.scalars(sa.select(NoticeRead.notice_id).where(NoticeRead.person_id == pid)))
    out = []
    for n in db.scalars(q.order_by(Notice.pinned.desc(), Notice.starts_at.desc())):
        visible = bool(n.published) and _live(n, now)
        if since is None and not visible:
            continue
        out.append(
            {
                "id": str(n.id),
                "title": n.title,
                "body": n.body,
                "important": bool(n.important),
                "pinned": bool(n.pinned),
                "link": n.link,
                "starts_at": _iso(n.starts_at),
                "published": visible,
                "read": str(n.id) in read,
                "updated_at": _iso(n.updated_at),
            }
        )
    return out


def mark_read(db: Session, pid: str, notice_id: str) -> None:
    if db.get(Notice, notice_id) is None:
        from . import errors

        raise errors.fail(errors.NOT_FOUND)
    if db.get(NoticeRead, (pid, notice_id)) is None:
        db.add(NoticeRead(person_id=pid, notice_id=notice_id, read_at=rows.now()))


def banners(db: Session, now: datetime | None = None) -> list[dict]:
    now = now or rows.now()
    items = [
        b
        for b in db.scalars(sa.select(Banner).where(Banner.status == "on").order_by(Banner.ord, Banner.starts_at))
        if _live(b, now)
    ][:MAX_BANNERS]
    return [
        {
            "id": str(b.id),
            "kind": b.kind,
            "title": b.title,
            "sub": b.sub,
            "image_key": b.image_key,
            "alt_text": b.alt_text,
            "link": b.link,
            "version": b.version,
        }
        for b in items
    ]


# ── 문서 판(F-07)


def _doc_json(d: PolicyDoc, db: Session | None = None) -> dict:
    return {
        "kind": d.kind,
        "title": d.title,
        "version": d.version,
        "effective": d.effective,
        "body": knobs.fill(db, d.body),
        "changes": d.changes,
        "reconsent_required": bool(d.reconsent_required),
    }


def latest_doc(db: Session, kind: str) -> dict:
    d = db.scalars(
        sa.select(PolicyDoc)
        .where(PolicyDoc.kind == kind, PolicyDoc.published.is_(True))
        .order_by(PolicyDoc.effective.desc(), PolicyDoc.created_at.desc())
        .limit(1)
    ).first()
    if d is not None:
        return _doc_json(d, db)
    # 첫 판(파일): 글 속 {erase_days}일은 지금 설정값으로, 동의서 속 기간 숫자가 바뀌었으면 판 꼬리표가 붙어 올라간다
    doc = legal.load(kind)
    suffix = knobs.consent_suffix(db) if kind == "privacy" else ""
    return doc | {
        "body": knobs.fill(db, doc["body"]),
        "version": doc["version"] + suffix,
        "changes": "보관 기간 숫자가 바뀌었어요." if suffix else "",
        "reconsent_required": bool(suffix),
    }


def pending_consents(db: Session, pid: str) -> list[dict]:
    """다시 동의가 필요한 판: 이 사람이 마지막으로 동의한 문구 판이 최신 판과 다른 문서(없으면 빈 줄)"""
    c = TABLES["consent"]
    last = db.execute(
        sa.select(c.c.text_version)
        .where(c.c.given_by == pid, c.c.granted.is_(True), c.c.kind == "sensitive")
        .order_by(c.c.at.desc())
        .limit(1)
    ).first()
    if last is None:  # 아직 동의한 적 없는 사람(인트로 전)은 다시 동의 대상이 아니다
        return []
    out = []
    for d in db.scalars(
        sa.select(PolicyDoc).where(PolicyDoc.published.is_(True), PolicyDoc.reconsent_required.is_(True))
    ):
        if d.version != last[0]:
            out.append(_doc_json(d, db))
    # 첫 판(파일)이 숫자가 바뀐 채 올라간 경우: 이 사람이 동의한 문구 판에 그 꼬리표가 없으면 다시 동의
    suffix = knobs.consent_suffix(db)
    if suffix and not str(last[0]).endswith(suffix):
        doc = latest_doc(db, "privacy")
        if doc["version"].endswith(suffix) and all(x["version"] != doc["version"] for x in out):
            out.append(doc)
    return out
