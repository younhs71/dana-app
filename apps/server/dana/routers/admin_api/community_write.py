"""관리자 웹 '모임'에 넣는 것(SRV-COM-10): 안내 쓰기와 오늘의 질문(CMA4) · 고른 글(CMA6) · 이모티콘과 찾는 말(CMA7).

쓴 것 · 올린 것 · 내린 것은 감사 기록에 남는다. 지우는 단추는 없다: 내리거나 숨긴다.
"""

import base64
import binascii
import re
from datetime import date
from typing import Literal

import sqlalchemy as sa
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import InstrumentedAttribute, Session

from ... import crypto, errors, history, knobs, rows
from ...access import bypass
from ...community import board, conditions, filter, posts, stickers
from ...db import get_db
from ...models import (
    CmBoard,
    CmComment,
    CmCondition,
    CmDigestItem,
    CmDigestPost,
    CmGroup,
    CmNameAsk,
    CmNotice,
    CmPost,
    CmPostMark,
    CmQuestion,
    CmRequest,
    CmSticker,
    CmStickerPack,
    SupportTicket,
)
from .auth import Admin, current_admin, record
from .community import _get, _name
from .community_ops import ReasonIn, seen

router = APIRouter(prefix="/community", include_in_schema=False)
Topic = Literal["med", "side", "visit", "life", "work", "care", "money", "mind"]
Band = Literal["adult", "teen"]
IMAGE_MAX = 60 * 1024
# 폰은 <img>로만 그려 안의 코드가 돌지 않지만, 처음부터 받지 않는다
_SVG_BAD = re.compile(rb"<script|<foreignobject|<!entity|\son\w+\s*=|(?:href|src)\s*=\s*[\"'](?!#)", re.IGNORECASE)


# ── CMA4 안내 쓰기 ───────────────────────────────────────────────


def _state(n: CmNotice) -> str:
    return "down" if n.withdrawn_at is not None else "draft" if n.published_at is None else "up"


def _notices(db: Session) -> dict:
    items: dict[str, list[dict]] = {}
    linked: dict[str, list[str]] = {}
    for item_id, post_id in db.execute(sa.select(CmDigestPost.item_id, CmDigestPost.post_id)):
        linked.setdefault(item_id, []).append(post_id)
    for i in db.scalars(sa.select(CmDigestItem).order_by(CmDigestItem.ord)):
        items.setdefault(i.notice_id, []).append({"title": i.title, "body": i.body, "posts": linked.get(i.id, [])})
    old = set(board.recheck(db))
    scopes = {
        **{gid: name for gid, name in db.execute(sa.select(CmGroup.id, CmGroup.name))},
        **{bid: name for bid, name in db.execute(sa.select(CmBoard.id, CmBoard.name))},
    }
    waiting = sa.select(sa.func.count()).select_from(SupportTicket)
    with bypass(db):
        asked = db.scalar(waiting.where(SupportTicket.cm_group_id.is_not(None), SupportTicket.status == "received"))
    return {
        "items": [
            {
                "id": n.id,
                "place": n.place,
                "scope": n.scope,
                "scope_id": n.scope_id,
                "scope_name": scopes.get(n.scope_id or "", "모든 모임"),
                "topic": n.topic,
                "title": n.title,
                "body": n.body,
                "source": n.source or "",
                "checked": n.checked_date.isoformat() if n.checked_date else None,
                "link": n.link_url or "",
                "pinned": n.pinned,
                "state": _state(n),
                "recheck": n.id in old,
                "at": rows.to_json("timestamptz", n.updated_at),
                "items": items.get(n.id, []),
            }
            for n in db.scalars(sa.select(CmNotice).order_by(CmNotice.updated_at.desc()).limit(300))
        ],
        "asked": asked or 0,
        "recheck_days": knobs.value(db, "cm_recheck_days"),
        "questions": [
            {
                "id": q.id,
                "text": q.body,
                "band": q.age_band,
                "asked": q.asked_date.isoformat() if q.asked_date else None,
                "published": q.published,
            }
            for q in db.scalars(sa.select(CmQuestion).order_by(CmQuestion.age_band, CmQuestion.ord, CmQuestion.id))
        ],
        "groups": [
            {"id": gid, "name": name}
            for gid, name in db.execute(
                sa.select(CmGroup.id, CmGroup.name).where(CmGroup.status != "closed").order_by(CmGroup.name)
            )
        ],
        "boards": [
            {"id": bid, "name": name}
            for bid, name in db.execute(sa.select(CmBoard.id, CmBoard.name).order_by(CmBoard.ord))
        ],
    }


@router.get("/notices")
def notice_list(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    return _notices(db)


class ItemIn(BaseModel):
    title: str = Field(max_length=80)
    body: str = Field(default="", max_length=2000)
    posts: list[str] = Field(default_factory=list, max_length=100)


class NoticeIn(BaseModel):
    place: Literal["room", "share", "digest", "guide", "rule"]
    scope: Literal["group", "board", "all"] = "all"
    scope_id: str | None = None
    topic: Topic | None = None
    title: str = Field(max_length=80)
    body: str = Field(default="", max_length=4000)
    source: str = Field(default="", max_length=80)
    checked: date | None = None
    link: str = Field(default="", max_length=500)
    pinned: bool = False
    items: list[ItemIn] = Field(default_factory=list, max_length=20)


def _bad(why: str) -> errors.DanaError:
    return errors.fail(errors.ADMIN_CM_BAD, detail=why)


def _save_notice(db: Session, body: NoticeIn, n: CmNotice | None) -> CmNotice:
    scope_id = None
    if body.scope != "all":
        scope_id = body.scope_id or ""
        _get(db, CmGroup if body.scope == "group" else CmBoard, scope_id)
    if body.link and not body.link.startswith("https://"):
        raise _bad("주소는 https://로 시작해야 해요")
    if n is None:
        n = CmNotice(title="", place=body.place, scope=body.scope)
        db.add(n)
    n.place, n.scope, n.scope_id, n.topic = body.place, body.scope, scope_id, body.topic
    n.title, n.body, n.pinned = _name(body.title), body.body.strip(), body.pinned
    n.source, n.link_url, n.checked_date = body.source.strip() or None, body.link or None, body.checked
    n.updated_at = history.now()
    db.flush()
    mine = sa.select(CmDigestItem.id).where(CmDigestItem.notice_id == n.id)
    db.execute(sa.delete(CmDigestPost).where(CmDigestPost.item_id.in_(mine)))
    db.execute(sa.delete(CmDigestItem).where(CmDigestItem.notice_id == n.id))
    if body.place == "digest":
        for i, x in enumerate(body.items):
            item = CmDigestItem(notice_id=n.id, ord=i, title=_name(x.title), body=x.body.strip())
            db.add(item)
            db.flush()
            with bypass(db):
                live = db.scalars(sa.select(CmPost.id).where(CmPost.id.in_(x.posts), CmPost.deleted_at.is_(None))).all()
            for pid in live:
                db.add(CmDigestPost(item_id=item.id, post_id=pid))
    if _state(n) == "up":
        _ready(db, n)
    db.flush()
    return n


def _ready(db: Session, n: CmNotice) -> None:
    """올릴 수 있는가: 공식 글은 출처와 확인한 날, 모아 보기 글은 주제와 요약"""
    if n.place == "guide" and (not n.source or n.checked_date is None):
        raise _bad("공식 글은 출처와 확인한 날이 있어야 올릴 수 있어요")
    if n.place == "digest":
        some = db.scalar(sa.select(CmDigestItem.id).where(CmDigestItem.notice_id == n.id).limit(1))
        if n.topic is None or some is None:
            raise _bad("모아 보기 글은 주제와 요약이 하나는 있어야 해요")
    elif not n.body and n.link_url is None:
        raise _bad("내용을 적어 주세요")


@router.post("/notices")
def add_notice(body: NoticeIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    n = _save_notice(db, body, None)
    record(db, admin, action="cm_notice_set", target=n.title, reason="안내 새로 씀", ok=True)
    out = {"id": n.id, **_notices(db)}
    db.commit()
    return out


@router.put("/notices/{nid}")
def set_notice(nid: str, body: NoticeIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    n = _save_notice(db, body, _get(db, CmNotice, nid))
    record(db, admin, action="cm_notice_set", target=n.title, reason="안내 고침", ok=True)
    out = {"id": n.id, **_notices(db)}
    db.commit()
    return out


class UpIn(BaseModel):
    up: bool


@router.post("/notices/{nid}/up")
def put_up(nid: str, body: UpIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """올리기 · 내리기"""
    n = _get(db, CmNotice, nid)
    if body.up:
        _ready(db, n)
        n.published_at, n.withdrawn_at = history.now(), None
    else:
        n.withdrawn_at = history.now()
    record(db, admin, action="cm_notice_set", target=n.title, reason="안내 올림" if body.up else "안내 내림", ok=True)
    db.flush()
    out = {"id": n.id, **_notices(db)}
    db.commit()
    return out


# ── CMA4 오늘의 질문 ─────────────────────────────────────────────


class QuestionIn(BaseModel):
    text: str = Field(max_length=80)
    band: Band = "adult"
    published: bool = True


def _order(db: Session, band: str) -> list[CmQuestion]:
    q = sa.select(CmQuestion).where(CmQuestion.age_band == band, CmQuestion.asked_date.is_(None))
    return list(db.scalars(q.order_by(CmQuestion.ord, CmQuestion.created_at)))


def _question_done(db: Session, admin: Admin, said: str) -> dict:
    record(db, admin, action="cm_question_set", target="오늘의 질문", reason=said, ok=True)
    db.flush()
    out = _notices(db)
    db.commit()
    return out


@router.post("/questions")
def add_question(body: QuestionIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    last = db.scalar(sa.select(sa.func.max(CmQuestion.ord)).where(CmQuestion.age_band == body.band)) or 0
    db.add(CmQuestion(body=_name(body.text), age_band=body.band, ord=last + 1, published=body.published))
    return _question_done(db, admin, "질문 더함")


@router.put("/questions/{qid}")
def set_question(
    qid: str, body: QuestionIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    """고치기 · 쉬게 하기. 쉬는 질문은 차례를 건너뛴다"""
    q = _get(db, CmQuestion, qid)
    q.body, q.age_band, q.published = _name(body.text), body.band, body.published
    return _question_done(db, admin, "질문 고침")


class MoveIn(BaseModel):
    up: bool


@router.post("/questions/{qid}/move")
def move_question(qid: str, body: MoveIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    q = _get(db, CmQuestion, qid)
    line = _order(db, q.age_band)
    i = next((n for n, x in enumerate(line) if x.id == q.id), -1)
    j = i - 1 if body.up else i + 1
    if i < 0 or not 0 <= j < len(line):
        raise errors.fail(errors.ADMIN_CM_BAD)
    line[i], line[j] = line[j], line[i]
    for n, x in enumerate(line):
        x.ord = n
    return _question_done(db, admin, "질문 차례 바꿈")


# ── CMA6 고른 글 ─────────────────────────────────────────────────


def _count(db: Session, column: InstrumentedAttribute[str], *where: sa.ColumnElement[bool]) -> dict[str, int]:
    return {k: n for k, n in db.execute(sa.select(column, sa.func.count()).where(*where).group_by(column))}


def _posts(db: Session, board_id: str | None, topic: str | None) -> dict:
    q = sa.select(CmPost).where(CmPost.deleted_at.is_(None))
    if board_id is not None:
        q = q.where(CmPost.board_id == board_id)
    if topic is not None:
        q = q.where(CmPost.topic == topic)
    first = (CmPost.picked_ord.is_(None), CmPost.picked_ord, CmPost.created_at.desc())
    lines = list(db.scalars(q.order_by(*first).limit(200)))
    ids = [p.id for p in lines]
    helped = _count(db, CmPostMark.post_id, CmPostMark.post_id.in_(ids), CmPostMark.code == "helped")
    tried = _count(db, CmPostMark.post_id, CmPostMark.post_id.in_(ids), CmPostMark.code == "tried")
    said = _count(db, CmComment.post_id, CmComment.post_id.in_(ids), CmComment.deleted_at.is_(None))
    boards = {bid: name for bid, name in db.execute(sa.select(CmBoard.id, CmBoard.name).order_by(CmBoard.ord))}
    return {
        "picked_max": knobs.value(db, "cm_picked_max"),
        "boards": [{"id": bid, "name": name} for bid, name in boards.items()],
        "posts": [
            {
                "id": p.id,
                "board_id": p.board_id,
                "board": boards.get(p.board_id, ""),
                "topic": p.topic,
                "title": posts.text_of(db, p, "title"),
                "text": "\n\n".join(t for c in posts.CELLS if (t := posts.text_of(db, p, c))),
                "nickname": posts.writer_name(db, p),
                "helped": helped.get(p.id, 0),
                "tried": tried.get(p.id, 0),
                "comments": said.get(p.id, 0),
                "picked": p.picked_ord,
                "folded": p.folded_at is not None,
                "patients_only": p.audience == "patient",
                "at": rows.to_json("timestamptz", p.created_at),
            }
            for p in lines
        ],
    }


@router.get("/posts")
def post_list(
    board_id: str | None = Query(default=None, max_length=40),
    topic: Topic | None = None,
    admin: Admin = Depends(current_admin),
    db: Session = Depends(get_db),
) -> dict:
    seen(db, admin, "cm_post_read", board_id or "모두")
    with bypass(db):
        out = _posts(db, board_id, topic)
    db.commit()
    return out


class PickIn(BaseModel):
    # 이 묶음에서 고른 글을 차례대로. 빠진 글은 고르기에서 빠진다
    posts: list[str] = Field(max_length=20)


@router.put("/boards/{bid}/picked")
def pick(bid: str, body: PickIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    b = _get(db, CmBoard, bid)
    wanted = list(dict.fromkeys(body.posts))
    if len(wanted) > (most := knobs.value(db, "cm_picked_max")):
        raise _bad(f"큰 묶음마다 {most}개까지 고를 수 있어요")
    with bypass(db):
        live = {
            p.id: p
            for p in db.scalars(
                sa.select(CmPost).where(
                    CmPost.id.in_(wanted),
                    CmPost.board_id == b.id,
                    CmPost.deleted_at.is_(None),
                    CmPost.folded_at.is_(None),
                )
            )
        }
        if len(live) != len(wanted):
            raise errors.fail(errors.ADMIN_CM_BAD)
        db.execute(sa.update(CmPost).where(CmPost.board_id == b.id).values(picked_ord=None))
        for i, pid in enumerate(wanted):
            live[pid].picked_ord = i + 1
        db.flush()
        out = _posts(db, bid, None)
    record(db, admin, action="cm_post_pick", target=b.name, reason=f"고른 글 {len(wanted)}개", ok=True)
    db.commit()
    return out


class FoldIn(ReasonIn):
    on: bool


@router.post("/posts/{pid}/fold")
def fold(pid: str, body: FoldIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """글 가리기 · 다시 보이기. 가리면 고른 글에서도 빠진다"""
    with bypass(db):
        p = _get(db, CmPost, pid)
        p.folded_at = history.now() if body.on else None
        p.picked_ord = None if body.on else p.picked_ord
        db.flush()
        said = "가림" if body.on else "다시 보임"
        record(db, admin, action="cm_post_fold", target=f"{said} {pid}", reason=body.reason, ok=True)
        out = _posts(db, p.board_id, None)
    db.commit()
    return out


# ── CMA7 이모티콘 ────────────────────────────────────────────────


def _packs(db: Session) -> dict:
    by: dict[str, list[dict]] = {}
    for s in db.scalars(sa.select(CmSticker).order_by(CmSticker.ord, CmSticker.created_at)):
        one = {"id": s.id, "name": s.name, "published": s.published, **stickers.picture(s)}
        by.setdefault(s.pack_id, []).append(one)
    return {
        "packs": [
            {"id": p.id, "name": p.name, "published": p.published, "stickers": by.get(p.id, [])}
            for p in db.scalars(sa.select(CmStickerPack).order_by(CmStickerPack.ord, CmStickerPack.created_at))
        ],
        "image_kb": IMAGE_MAX // 1024,
    }


def _sticker_done(db: Session, admin: Admin, target: str, said: str) -> dict:
    record(db, admin, action="cm_sticker_set", target=target, reason=said, ok=True)
    db.flush()
    out = _packs(db)
    db.commit()
    return out


@router.get("/stickers")
def sticker_list(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    return _packs(db)


class PackIn(BaseModel):
    name: str = Field(max_length=40)
    published: bool = False


@router.post("/packs")
def add_pack(body: PackIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    last = db.scalar(sa.select(sa.func.max(CmStickerPack.ord))) or 0
    db.add(CmStickerPack(name=_name(body.name), ord=last + 1, published=body.published))
    return _sticker_done(db, admin, body.name, "묶음 더함")


@router.put("/packs/{pid}")
def set_pack(pid: str, body: PackIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    p = _get(db, CmStickerPack, pid)
    p.name, p.published = _name(body.name), body.published
    return _sticker_done(db, admin, p.name, "묶음 보임" if p.published else "묶음 숨김")


class StickerIn(BaseModel):
    name: str = Field(max_length=40)
    mime: Literal["image/svg+xml", "image/png"]
    image: str = Field(max_length=IMAGE_MAX * 2)  # base64


def _picture(body: StickerIn) -> bytes:
    try:
        raw = base64.b64decode(body.image, validate=True)
    except (binascii.Error, ValueError) as e:
        raise _bad("그림을 읽지 못했어요") from e
    if not raw or len(raw) > IMAGE_MAX:
        raise _bad(f"그림은 {IMAGE_MAX // 1024}KB까지예요")
    png = raw.startswith(b"\x89PNG\r\n\x1a\n")
    svg = b"<svg" in raw[:1000].lower() and not _SVG_BAD.search(raw)
    if not (png if body.mime == "image/png" else svg):
        raise _bad("SVG나 PNG 그림만 올릴 수 있어요")
    return raw


@router.post("/packs/{pid}/stickers")
def add_sticker(
    pid: str, body: StickerIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    p = _get(db, CmStickerPack, pid)
    last = db.scalar(sa.select(sa.func.max(CmSticker.ord)).where(CmSticker.pack_id == p.id)) or 0
    db.add(CmSticker(pack_id=p.id, name=_name(body.name), mime=body.mime, image=_picture(body), ord=last + 1))
    return _sticker_done(db, admin, p.name, f"이모티콘 더함: {body.name}")


class StickerSetIn(BaseModel):
    name: str = Field(max_length=40)
    published: bool


@router.put("/stickers/{sid}")
def set_sticker(
    sid: str, body: StickerSetIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    s = _get(db, CmSticker, sid)
    s.name, s.published = _name(body.name), body.published
    return _sticker_done(db, admin, s.name, "이모티콘 보임" if s.published else "이모티콘 숨김")


class MoveKindIn(MoveIn):
    kind: Literal["pack", "sticker"]


@router.post("/stickers/{sid}/move")
def move_sticker(
    sid: str, body: MoveKindIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    line: list[CmStickerPack] | list[CmSticker]
    if body.kind == "pack":
        line = list(db.scalars(sa.select(CmStickerPack).order_by(CmStickerPack.ord, CmStickerPack.created_at)))
    else:
        s = _get(db, CmSticker, sid)
        q = sa.select(CmSticker).where(CmSticker.pack_id == s.pack_id)
        line = list(db.scalars(q.order_by(CmSticker.ord, CmSticker.created_at)))
    ids = [x.id for x in line]
    i = ids.index(sid) if sid in ids else -1
    j = i - 1 if body.up else i + 1
    if i < 0 or not 0 <= j < len(ids):
        raise errors.fail(errors.ADMIN_CM_BAD)
    ids[i], ids[j] = ids[j], ids[i]
    for x in line:
        x.ord = ids.index(x.id)
    return _sticker_done(db, admin, "차례", "이모티콘 차례 바꿈")


# ── CMA7 찾는 말로 잇기 ──────────────────────────────────────────


def _typed(db: Session) -> dict[str, list[tuple[CmRequest, str]]]:
    """요청에 직접 적은 이름. 풀어서 같은 이름끼리 모으고, 누가 보냈는지는 화면에 주지 않는다"""
    q = sa.select(CmRequest).where(
        CmRequest.typed_name.is_not(None), CmRequest.condition_id.is_(None), CmRequest.status == "waiting"
    )
    out: dict[str, list[tuple[CmRequest, str]]] = {}
    for r in db.scalars(q):
        keys = crypto.keys_for(db, r.person_id, create=False)
        name = crypto.decrypt(keys, "cm_request", "typed_name", r.id, r.typed_name or b"")
        out.setdefault(filter.key(name), []).append((r, name))
    return out


def _names(db: Session) -> dict:
    with bypass(db):
        by = {x["key"]: {**x, "asked": 0} for x in board.names(db)}
        for k, lines in _typed(db).items():
            one = by.setdefault(k, {"key": k, "name": lines[0][1], "near": None, "count": 0, "asked": 0, "ripe": False})
            one["asked"] = len({r.person_id for r, _ in lines})
    q = sa.select(CmCondition.id, CmCondition.name).where(CmCondition.merged_into.is_(None))
    return {
        "names": sorted(by.values(), key=lambda x: (-(x["count"] + x["asked"]), x["name"])),
        "name_max": knobs.value(db, "cm_name_ask_max"),
        "conditions": [{"id": cid, "name": name} for cid, name in db.execute(q.order_by(CmCondition.name))],
    }


@router.get("/names")
def name_list(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    return _names(db)


class TieIn(BaseModel):
    key: str = Field(min_length=2, max_length=60)
    # 비우면 잇지 않고 닫는다(병 이름이 아닌 것)
    condition_id: str | None = None


@router.post("/names/tie")
def tie(body: TieIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """보낸 이름을 병에 잇는다: 찾는 말이 생기고, 그 이름으로 요청한 사람이 그 병을 기다리는 수에 합쳐진다"""
    c = _get(db, CmCondition, body.condition_id) if body.condition_id is not None else None
    if c is not None and c.merged_into is not None:
        raise errors.fail(errors.ADMIN_CM_BAD)
    asks = list(db.scalars(sa.select(CmNameAsk).where(CmNameAsk.name_key == body.key, CmNameAsk.closed_at.is_(None))))
    name = asks[0].name if asks else ""
    for a in asks:
        a.closed_at = history.now()
        a.condition_id = c.id if c is not None else None
    with bypass(db):
        lines = _typed(db).get(body.key, [])
        if not asks and not lines:
            raise errors.fail(errors.NOT_FOUND)
        name = name or lines[0][1]
        if c is not None:
            have = set(
                db.scalars(
                    sa.select(CmRequest.person_id).where(
                        CmRequest.condition_id == c.id, CmRequest.status == "waiting", CmRequest.group_id.is_(None)
                    )
                )
            )
            for r, _ in lines:
                if r.person_id in have:
                    r.status = "withdrawn"
                r.condition_id, r.typed_name = c.id, None
                have.add(r.person_id)
        db.flush()
    if c is not None:
        conditions.add_alias(db, c, name)
    record(
        db,
        admin,
        action="cm_name_tie",
        target=c.name if c is not None else "닫음",
        reason="보낸 이름을 찾는 말로 이음" if c is not None else "보낸 이름을 잇지 않고 닫음",
        ok=True,
    )
    out = _names(db)
    db.commit()
    return out
