"""관리자 웹 N11 '아픈 곳 말'(명세 v4.110 · FR-SYT-005). 말 사전과 병 · 묶음에 이은 말을 고친다.

- 말은 지우지 않고 숨긴다(enabled) — 쓰던 목록과 지난 기록은 이름째 남는다.
- 병 · 묶음에 이은 말에는 출처(https 주소)가 꼭 있어야 한다. 의료 전문가가 확인한 날도 적는다(Q-63).
- 고치면 약 이름 사전의 판이 바뀌어 폰이 다음에 켤 때 받는다. 약 문서에 적힌 말을 고치면 밤 배치가 약마다 다시 읽는다.
"""

import re
from datetime import date
from typing import Literal

import sqlalchemy as sa
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import errors, places, support
from ...db import get_db
from ...models import CmCondGroup, CmCondition, DrugItem, PlaceWord, PlaceWordCondition
from .auth import Admin, current_admin, record
from .community import _get

router = APIRouter(prefix="/places", include_in_schema=False)


def _clean(text: str) -> str:
    return " ".join(text.split())


def _all(db: Session) -> dict:
    names = dict(db.execute(sa.select(CmCondition.id, CmCondition.name)).tuples().all())
    groups = {
        g.id: {"id": g.id, "band": g.band, "name": g.name}
        for g in db.scalars(sa.select(CmCondGroup).order_by(CmCondGroup.band, CmCondGroup.ord, CmCondGroup.name))
    }
    links = db.scalars(sa.select(PlaceWordCondition).order_by(PlaceWordCondition.ord, PlaceWordCondition.id))
    shown = sa.select(CmCondition).where(CmCondition.merged_into.is_(None)).order_by(CmCondition.name)
    read = sa.select(sa.func.count()).select_from(DrugItem).where(DrugItem.place_words.is_not(None))
    return {
        "on": support.switches(db)[places.SWITCH],
        "words": [places.as_json(w) for w in places.words(db)],
        "links": [
            {
                "id": x.id,
                "word_code": x.word_code,
                "condition_id": x.condition_id,
                "cond_group_id": x.cond_group_id,
                "target": names.get(x.condition_id or "") or groups.get(x.cond_group_id or "", {}).get("name", ""),
                "ord": x.ord,
                "rate": x.rate,
                "source_url": x.source_url,
                "source_note": x.source_note or "",
                "checked_date": x.checked_date.isoformat() if x.checked_date else None,
            }
            for x in links
        ],
        "conditions": [{"id": c.id, "name": c.name} for c in db.scalars(shown)],
        "groups": list(groups.values()),
        "drugs": {
            "all": db.scalar(sa.select(sa.func.count()).select_from(DrugItem)) or 0,
            "read": db.scalar(read) or 0,
        },
    }


@router.get("")
def read_all(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    return _all(db)


def _done(db: Session, admin: Admin, action: str, target: str, reason: str) -> dict:
    record(db, admin, action=action, target=target, reason=reason, ok=True)
    db.commit()
    return _all(db)


class WordIn(BaseModel):
    name: str = Field(max_length=20)
    kid_name: str = Field(default="", max_length=30)
    doc_words: list[str] = Field(default_factory=list, max_length=30)
    find_words: list[str] = Field(default_factory=list, max_length=30)
    hold_kind: Literal["mind", "urgent"] | None = None
    ord: int = Field(default=0, ge=0, le=999)
    enabled: bool = True


def _list(items: list[str]) -> list[str]:
    out = list(dict.fromkeys(w for w in map(_clean, items) if w))
    if any(len(w) > 20 for w in out):
        raise errors.fail(errors.ADMIN_CM_BAD)
    return out


def _save(db: Session, w: PlaceWord, body: WordIn) -> None:
    name = _clean(body.name)
    if not name:
        raise errors.fail(errors.ADMIN_CM_BAD)
    same = db.scalar(sa.select(PlaceWord.code).where(PlaceWord.name == name))
    if same is not None and same != w.code:
        raise errors.fail(errors.ADMIN_CM_EXISTS)
    docs = _list(body.doc_words)
    # 한 글자는 거의 모든 문서에 걸린다
    if any(len(d.replace(" ", "")) < 2 for d in docs):
        raise errors.fail(errors.ADMIN_CM_BAD)
    w.name, w.kid_name = name, _clean(body.kid_name) or None
    w.doc_words, w.find_words = docs, _list(body.find_words)
    w.hold_kind, w.ord, w.enabled = body.hold_kind, body.ord, body.enabled


@router.post("/words")
def add_word(body: WordIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    used = [int(m[1]) for c in db.scalars(sa.select(PlaceWord.code)) if (m := re.fullmatch(r"w(\d+)", c))]
    w = PlaceWord(code=f"w{max(used, default=0) + 1}")
    _save(db, w, body)
    db.add(w)
    return _done(db, admin, "place_word_set", w.name, "말 더함")


@router.put("/words/{code}")
def set_word(code: str, body: WordIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    w = db.get(PlaceWord, code)
    if w is None:
        raise errors.fail(errors.NOT_FOUND)
    _save(db, w, body)
    return _done(db, admin, "place_word_set", w.name, "말 고침" if w.enabled else "말 숨김")


class LinkIn(BaseModel):
    word_code: str = Field(max_length=20)
    condition_id: str | None = None
    cond_group_id: str | None = None
    ord: int = Field(default=0, ge=0, le=999)
    rate: float | None = Field(default=None, ge=0, le=100)
    source_url: str = Field(max_length=500, pattern=r"^https://\S+$")
    source_note: str = Field(default="", max_length=300)
    checked_date: date | None = None


def _link_name(db: Session, x: PlaceWordCondition) -> str:
    row = db.get(CmCondition, x.condition_id) if x.condition_id else db.get(CmCondGroup, x.cond_group_id)
    word = db.get(PlaceWord, x.word_code)
    if row is None or word is None:
        raise errors.fail(errors.NOT_FOUND)
    if isinstance(row, CmCondition) and row.merged_into:
        raise errors.fail(errors.ADMIN_CM_BAD)
    return f"{row.name} · {word.name}"


def _set_link(db: Session, x: PlaceWordCondition, body: LinkIn) -> str:
    if (body.condition_id is None) == (body.cond_group_id is None):
        raise errors.fail(errors.ADMIN_CM_BAD)
    where = (
        PlaceWordCondition.condition_id == body.condition_id
        if body.condition_id
        else PlaceWordCondition.cond_group_id == body.cond_group_id
    )
    same = db.scalar(sa.select(PlaceWordCondition.id).where(where, PlaceWordCondition.word_code == body.word_code))
    if same is not None and same != x.id:
        raise errors.fail(errors.ADMIN_CM_EXISTS)
    x.word_code, x.condition_id, x.cond_group_id = body.word_code, body.condition_id, body.cond_group_id
    x.ord, x.rate, x.source_url = body.ord, body.rate, body.source_url
    x.source_note, x.checked_date = _clean(body.source_note) or None, body.checked_date
    return _link_name(db, x)


@router.post("/links")
def add_link(body: LinkIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    x = PlaceWordCondition()
    said = _set_link(db, x, body)
    db.add(x)
    return _done(db, admin, "place_link_set", said, "이음 더함")


class LinksIn(BaseModel):
    csv: str = Field(max_length=200_000)
    dry_run: bool = True


@router.post("/links/import")
def import_links(body: LinksIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """이은 말 csv 올리기. dry_run이면 무엇이 더해질지 세어만 보고 되돌린다. 병 목록에 없는 줄은 건너뛴다"""
    try:
        result = places.load_links(db, body.csv)
    except places.BadLinksError as e:
        db.rollback()
        raise errors.fail(errors.ADMIN_CM_BAD, detail=str(e)) from None
    if body.dry_run:
        db.rollback()
        return {"result": result}
    said = f"{result['rows']}줄 · 새 이음 {result['added']} · 건너뜀 {result['skipped']}"
    return {"result": result, **_done(db, admin, "place_link_set", "csv", said)}


@router.put("/links/{lid}")
def set_link(lid: str, body: LinkIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    x = _get(db, PlaceWordCondition, lid)
    return _done(db, admin, "place_link_set", _set_link(db, x, body), "이음 고침")


@router.delete("/links/{lid}")
def remove_link(lid: str, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    x = _get(db, PlaceWordCondition, lid)
    said = _link_name(db, x)
    db.delete(x)
    return _done(db, admin, "place_link_set", said, "이음 뺌")
