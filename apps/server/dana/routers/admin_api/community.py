"""관리자 웹 '모임'(SRV-COM-16, FR-COM-024). COM-1은 CMA3 병 목록 · CMA8 거를 낱말과 설정값.

- 병 목록은 지우지 않는다: 숨기기 · 합치기만. 고치면 폰이 다음에 목록을 받을 때 바로 바뀐다.
- 모임이 보일 병(cm_board_condition)은 병 고르기 묶음과 따로 정한다.
- 숫자를 바꾸면 확인(confirm), 스위치를 켜면 '법률 검토를 마쳤나요?' 확인과 까닭이 있어야 한다.
- 회원은 여기에 나오지 않는다. 요청은 병마다 몇 명인지만 센다.
"""

import uuid
from typing import Any, Literal

import sqlalchemy as sa
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import errors, history, knobs
from ...access import bypass
from ...community import codes, conditions, filter, gate, notify, stage
from ...community.people import SEOUL
from ...db import get_db
from ...models import (
    AdminSetting,
    CmBoard,
    CmBoardCondition,
    CmCondGroup,
    CmCondition,
    CmConditionAlias,
    CmConditionCode,
    CmConditionGroup,
    CmGroup,
    CmRequest,
    CmRoom,
    CmWord,
)
from .auth import Admin, current_admin, record

router = APIRouter(prefix="/community", include_in_schema=False)

KIND_NAME = {"patient": "환우 모임", "family": "환우 가족 모임"}
PEER, PEER_NAME = "peer", "또래 모임"


def _clean(text: str) -> str:
    return " ".join(text.split())


def _name(text: str) -> str:
    out = _clean(text)
    if not out:
        raise errors.fail(errors.ADMIN_CM_BAD)
    return out


# ── CMA3 병 목록 ─────────────────────────────────────────────────


def _pairs(db: Session, key: Any, value: Any, order: Any) -> dict[str, list]:
    out: dict[str, list] = {}
    for k, v in db.execute(sa.select(key, value).order_by(order)):
        out.setdefault(k, []).append(v)
    return out


def _all(db: Session) -> dict:
    in_groups = _pairs(db, CmConditionGroup.condition_id, CmConditionGroup.cond_group_id, CmConditionGroup.ord)
    words: dict[tuple[str, str], list[str]] = {}
    for a in db.scalars(sa.select(CmConditionAlias).order_by(CmConditionAlias.alias)):
        words.setdefault((a.condition_id, a.kind), []).append(a.alias)
    first = codes.firsts(db)
    tied = dict(
        db.execute(sa.select(CmConditionCode.condition_id, sa.func.count()).group_by(CmConditionCode.condition_id))
        .tuples()
        .all()
    )
    with bypass(db):  # 요청 수만(누가 보냈는지는 읽지 않는다)
        waiting = dict(
            db.execute(
                sa.select(CmRequest.condition_id, sa.func.count(sa.distinct(CmRequest.person_id)))
                .where(CmRequest.status == "waiting", CmRequest.condition_id.is_not(None))
                .group_by(CmRequest.condition_id)
            )
            .tuples()
            .all()
        )
        wants = dict(
            db.execute(
                sa.select(CmRequest.group_id, sa.func.count(sa.distinct(CmRequest.person_id)))
                .where(CmRequest.status == "waiting", CmRequest.group_id.is_not(None))
                .group_by(CmRequest.group_id)
            )
            .tuples()
            .all()
        )
    scope: dict[str, list[dict]] = {}
    for b in db.scalars(sa.select(CmBoardCondition)):
        scope.setdefault(b.board_id, []).append({"condition_id": b.condition_id, "care": b.care})
    groups: dict[str, list[dict]] = {}
    everyone: set[str] = set()
    for m in db.scalars(sa.select(CmGroup).order_by(CmGroup.kind.desc())):
        line = {"id": m.id, "kind": m.kind, "name": m.name, "status": m.status, "want": wants.get(m.id, 0)}
        groups.setdefault(m.board_id, []).append(line)
        if m.kind == "all":  # 모두의 방 · 또래 방은 보일 병이 없어 이 화면에서 다루지 않는다
            everyone.add(m.board_id)
    order = sa.select(CmCondGroup).order_by(CmCondGroup.band, CmCondGroup.ord, CmCondGroup.name)
    return {
        "groups": [
            {
                "id": g.id,
                "band": g.band,
                "section": g.section,
                "name": g.name,
                "hint": g.hint or "",
                "ask": g.ask,
                "order": g.ord,
                "published": g.published,
            }
            for g in db.scalars(order)
        ],
        "conditions": [
            {
                "id": c.id,
                "name": c.name,
                "published": c.published,
                "merged_into": c.merged_into,
                "group_ids": in_groups.get(c.id, []),
                "aliases": words.get((c.id, conditions.SAME), []),
                "broad": words.get((c.id, conditions.BROAD), []),
                "usage": c.usage,
                "official_url": c.official_url or "",
                "grade": c.grade,
                "first_by_code": c.id in first,
                "codes": tied.get(c.id, 0),
                "waiting": waiting.get(c.id, 0),
            }
            for c in db.scalars(sa.select(CmCondition).order_by(CmCondition.name))
        ],
        "boards": [
            {
                "id": b.id,
                "name": b.name,
                "order": b.ord,
                "conditions": scope.get(b.id, []),
                "groups": groups.get(b.id, []),
            }
            for b in db.scalars(sa.select(CmBoard).order_by(CmBoard.ord, CmBoard.name))
            if b.id not in everyone
        ],
        "refs": codes.about(db),
    }


@router.get("/conditions")
def read_all(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    return _all(db)


def _done(db: Session, admin: Admin, action: str, target: str, reason: str) -> dict:
    record(db, admin, action=action, target=target, reason=reason, ok=True)
    db.commit()
    return _all(db)


class GroupIn(BaseModel):
    band: Literal["kid", "adult", "elder"]
    section: Literal["care", "body"]
    name: str = Field(max_length=40)
    hint: str = Field(default="", max_length=120)
    ask: Literal["none", "care", "late"] = "none"
    order: int = Field(default=0, ge=0, le=999)
    published: bool = True


def _save_group(db: Session, body: GroupIn, g: CmCondGroup | None) -> CmCondGroup:
    name = _name(body.name)
    same = db.scalar(
        sa.select(CmCondGroup.id).where(
            CmCondGroup.band == body.band, CmCondGroup.section == body.section, CmCondGroup.name == name
        )
    )
    if same is not None and (g is None or same != g.id):
        raise errors.fail(errors.ADMIN_CM_EXISTS)
    if g is None:
        g = CmCondGroup(band=body.band, section=body.section, name=name)
        db.add(g)
    g.band, g.section, g.name, g.ask = body.band, body.section, name, body.ask
    g.hint, g.ord, g.published = _clean(body.hint) or None, body.order, body.published
    db.flush()
    return g


@router.post("/cond-groups")
def add_group(body: GroupIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    g = _save_group(db, body, None)
    return _done(db, admin, "cm_condition_set", f"묶음 {g.name}", "묶음 더함")


@router.put("/cond-groups/{gid}")
def set_group(gid: str, body: GroupIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    g = _get(db, CmCondGroup, gid)
    _save_group(db, body, g)
    return _done(db, admin, "cm_condition_set", f"묶음 {g.name}", "묶음 고침" if g.published else "묶음 숨김")


def _get[T](db: Session, model: type[T], key: str) -> T:
    row = db.get(model, key) if _is_uuid(key) else None
    if row is None:
        raise errors.fail(errors.NOT_FOUND)
    return row


def _is_uuid(text: str) -> bool:
    try:
        uuid.UUID(text)
    except ValueError:
        return False
    return True


class ConditionIn(BaseModel):
    name: str = Field(max_length=60)
    group_ids: list[str] = Field(default_factory=list, max_length=60)
    aliases: list[str] = Field(default_factory=list, max_length=60)
    broad: list[str] = Field(default_factory=list, max_length=60)
    usage: Literal["pick", "search"] = "pick"
    grade: int | None = Field(default=None, ge=1, le=3)
    official_url: str = Field(default="", max_length=300)
    published: bool = True


def _apply(db: Session, c: CmCondition, body: ConditionIn) -> None:
    for gid in body.group_ids:
        _get(db, CmCondGroup, gid)
    url = body.official_url.strip()
    if any(len(a) > 60 for a in [*body.aliases, *body.broad]) or (url and not url.startswith("https://")):
        raise errors.fail(errors.ADMIN_CM_BAD)
    conditions.set_groups(db, c.id, body.group_ids)
    conditions.set_aliases(db, c, body.aliases, body.broad)
    c.usage, c.grade, c.official_url = body.usage, body.grade, url or None
    c.published = body.published


@router.post("/conditions")
def add_condition(body: ConditionIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    name = _name(body.name)
    if conditions.find(db, name) is not None:
        raise errors.fail(errors.ADMIN_CM_EXISTS)
    c = CmCondition(name=name)
    db.add(c)
    db.flush()
    _apply(db, c, body)
    return _done(db, admin, "cm_condition_set", name, "병 더함")


@router.put("/conditions/{cid}")
def set_condition(
    cid: str, body: ConditionIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    c = _get(db, CmCondition, cid)
    if c.merged_into is not None:
        raise errors.fail(errors.ADMIN_CM_BAD)
    name = _name(body.name)
    same = conditions.find(db, name)
    if same is not None and same.id != c.id:
        raise errors.fail(errors.ADMIN_CM_EXISTS)
    _apply(db, c, body)
    conditions.rename(db, c, name)  # 찾는 말을 맞춘 뒤 — 옛 이름이 남도록
    return _done(db, admin, "cm_condition_set", name, "병 고침" if c.published else "병 숨김")


class MergeIn(BaseModel):
    into: str
    reason: str = Field(max_length=500)


@router.post("/conditions/{cid}/merge")
def merge_condition(
    cid: str, body: MergeIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    a, b = _get(db, CmCondition, cid), _get(db, CmCondition, body.into)
    if a.id == b.id or a.merged_into is not None or b.merged_into is not None:
        raise errors.fail(errors.ADMIN_CM_BAD)
    with bypass(db):  # 이 병으로 보낸 요청도 남은 병으로 옮긴다
        conditions.merge(db, a, b)
    return _done(db, admin, "cm_condition_merge", f"{a.name} → {b.name}", body.reason)


# ── CMAC 병 이름과 코드 잇기 ─────────────────────────────────────


def _codes(db: Session, c: CmCondition) -> dict:
    now = codes.linked(db, c.id)
    words = [c.name, *(a.alias for a in conditions.aliases_of(db, c.id) if a.kind == conditions.SAME)]
    return {"linked": now, "candidates": codes.candidates(db, words, {(x["source"], x["code"]) for x in now})}


@router.get("/conditions/{cid}/codes")
def read_codes(cid: str, _: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    return _codes(db, _get(db, CmCondition, cid))


class CodeIn(BaseModel):
    source: Literal["disease", "rare"]
    code: str = Field(max_length=20)
    on: bool


@router.put("/conditions/{cid}/codes")
def set_code(cid: str, body: CodeIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    c = _get(db, CmCondition, cid)
    if c.merged_into is not None:
        raise errors.fail(errors.ADMIN_CM_BAD)
    if not body.on:
        codes.unlink(db, c.id, body.source, body.code)
    elif not codes.link(db, c.id, body.source, body.code):
        raise errors.fail(errors.NOT_FOUND)
    said = f"코드 {body.code} {'이음' if body.on else '뗌'}"
    lists = _done(db, admin, "cm_condition_code", c.name, said)
    return {**_codes(db, c), "lists": lists}


class ImportIn(BaseModel):
    csv: str = Field(max_length=500_000)
    dry_run: bool = True


@router.post("/conditions/import")
def import_conditions(body: ImportIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """후보 csv 올리기. dry_run이면 무엇이 더해질지 세어만 보고 되돌린다"""
    try:
        rows = conditions.read_csv(body.csv)
    except conditions.BadCsvError as e:
        raise errors.fail(errors.ADMIN_CM_BAD, detail=str(e)) from None
    got = conditions.load(db, rows)
    result = {
        "rows": got.rows,
        "groups": got.groups,
        "conditions": got.conditions,
        "links": got.links,
        "aliases": got.aliases,
    }
    if body.dry_run:
        db.rollback()
        return {"result": result}
    said = f"{got.rows}줄 · 새 묶음 {got.groups} · 새 병 {got.conditions}"
    return {"result": result, **_done(db, admin, "cm_condition_import", "csv", said)}


class ScopeIn(BaseModel):
    condition_id: str
    care: Literal["any", "active", "after"] = "any"


class BoardIn(BaseModel):
    name: str = Field(max_length=60)
    order: int | None = Field(default=None, ge=0, le=999)
    conditions: list[ScopeIn] = Field(default_factory=list, max_length=300)


def _save_board(db: Session, body: BoardIn, b: CmBoard | None) -> CmBoard:
    name = _name(body.name)
    same = db.scalar(sa.select(CmBoard.id).where(CmBoard.name == name))
    if same is not None and (b is None or same != b.id):
        raise errors.fail(errors.ADMIN_CM_EXISTS)
    if b is None:
        b = CmBoard(name=name)
        db.add(b)
        db.flush()
    b.name = name
    if body.order is not None:
        b.ord = body.order
    want = {x.condition_id: x.care for x in body.conditions}
    now = {x.condition_id: x for x in db.scalars(sa.select(CmBoardCondition).where(CmBoardCondition.board_id == b.id))}
    for cid, row in now.items():
        if cid not in want:
            db.delete(row)
    for cid, care in want.items():
        if _get(db, CmCondition, cid).merged_into is not None:
            raise errors.fail(errors.ADMIN_CM_BAD)
        if cid in now:
            now[cid].care = care
        else:
            db.add(CmBoardCondition(board_id=b.id, condition_id=cid, care=care))
    # 모임 줄은 여기서 '준비'로 만든다 — 열기 전에도 사용자에게 보이고 알림 받기를 켤 수 있다. 이름은 범위를 따른다
    now_groups = {g.kind: g for g in db.scalars(sa.select(CmGroup).where(CmGroup.board_id == b.id))}
    for kind, word in KIND_NAME.items():
        if kind not in now_groups and want:
            now_groups[kind] = CmGroup(board_id=b.id, kind=kind, age_band="adult", name="")
            db.add(now_groups[kind])
        if kind in now_groups:
            now_groups[kind].name = f"{name} {word}"
    if PEER in now_groups:
        now_groups[PEER].name = f"{name} {PEER_NAME}"
    db.flush()
    return b


@router.post("/boards")
def add_board(body: BoardIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    b = _save_board(db, body, None)
    return _done(db, admin, "cm_board_set", b.name, "모임 범위 더함")


@router.put("/boards/{bid}")
def set_board(bid: str, body: BoardIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    b = _save_board(db, body, _get(db, CmBoard, bid))
    return _done(db, admin, "cm_board_set", b.name, "모임 범위 고침")


class OpenIn(BaseModel):
    reason: str = Field(max_length=500)
    # 비우면 환우 모임 · 환우 가족 모임 둘. 또래 모임은 따로 연다
    kinds: list[Literal["patient", "family", "peer"]] = Field(default=["patient", "family"], max_length=3)


def open_kinds(db: Session, b: CmBoard, kinds: list[str]) -> list[str]:
    """이 범위의 모임을 열고(대화방 하나씩) 기다리던 '알림 받기' 줄을 마친다. 연 모임 번호를 돌려준다"""
    opened: list[str] = []
    for kind in dict.fromkeys(kinds):
        band = "teen" if kind == PEER else "adult"
        g = db.scalar(sa.select(CmGroup).where(CmGroup.board_id == b.id, CmGroup.kind == kind))
        if g is None:
            word = PEER_NAME if kind == PEER else KIND_NAME[kind]
            g = CmGroup(board_id=b.id, kind=kind, age_band=band, name=f"{b.name} {word}")
            db.add(g)
        if g.status != "open":
            g.status, g.opened_at = "open", history.now()
        db.flush()
        if db.scalar(sa.select(CmRoom.id).where(CmRoom.group_id == g.id).limit(1)) is None:
            db.add(CmRoom(group_id=g.id, ord=0))
        opened.append(g.id)
    with bypass(db):  # '알림 받기'를 켠 줄을 마치고 그 사람들에게 알린다
        waiting = sa.select(CmRequest.group_id, CmRequest.person_id).where(
            CmRequest.group_id.in_(opened), CmRequest.status == "waiting"
        )
        for gid, pid in list(db.execute(waiting)):
            notify.opened(db, gid, [pid])
        db.execute(
            sa.update(CmRequest)
            .where(CmRequest.group_id.in_(opened), CmRequest.status == "waiting")
            .values(status="opened", answered_at=history.now())
        )
        db.flush()
    return opened


@router.post("/boards/{bid}/open")
def open_groups(bid: str, body: OpenIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """고른 모임을 연다(대화방 하나씩). 스위치 cm_open(또래는 cm_peer)이 꺼져 있으면 시험 가구에만 보인다"""
    b = _get(db, CmBoard, bid)
    if db.scalar(sa.select(CmBoardCondition.condition_id).where(CmBoardCondition.board_id == b.id).limit(1)) is None:
        raise errors.fail(errors.ADMIN_CM_BAD)
    open_kinds(db, b, list(body.kinds))
    return _done(db, admin, "cm_group_open", b.name, body.reason)


# ── CMA8 거를 낱말 · 설정값 · 스위치 ─────────────────────────────


def _guard(db: Session) -> dict:
    words = db.scalars(sa.select(CmWord).order_by(CmWord.kind, CmWord.word))
    return {
        "words": [{"id": w.id, "kind": w.kind, "word": w.word} for w in words],
        "settings": [
            {
                "key": k.key,
                "label": k.label,
                "unit": k.unit,
                "value": stage.value(db, k.key),
                # 단계마다 다른 값인가, 운영팀이 따로 고쳐 단계 값 대신 쓰는가
                "staged": k.key in stage.KEYS,
                "fixed": knobs.is_set(db, k.key),
                "default": k.default,
                "lo": k.lo,
                "hi": k.hi,
                "switch": k.key in gate.SWITCHES,
            }
            for k in knobs.KNOBS.values()
            if k.key.startswith("cm_") and not k.is_list
        ],
        "stages": stage.table(db),
    }


@router.get("/guard")
def read_guard(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    return _guard(db)


class WordIn(BaseModel):
    kind: Literal["block", "care", "urgent"]
    word: str = Field(max_length=40)


@router.post("/words")
def add_word(body: WordIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    word = _name(body.word)
    key = filter.key(word)
    if len(key) < 2:  # 한 글자는 거의 모든 말에 걸린다
        raise errors.fail(errors.ADMIN_CM_BAD)
    if db.scalar(sa.select(CmWord.id).where(CmWord.word_key == key)) is not None:
        raise errors.fail(errors.ADMIN_CM_EXISTS)
    db.add(CmWord(kind=body.kind, word=word, word_key=key))
    record(db, admin, action="cm_word_add", target=body.kind, reason=f"낱말 더함: {word}", ok=True)
    db.commit()
    return _guard(db)


@router.delete("/words/{wid}")
def remove_word(wid: str, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    w = _get(db, CmWord, wid)
    record(db, admin, action="cm_word_remove", target=w.kind, reason=f"낱말 뺌: {w.word}", ok=True)
    db.delete(w)
    db.commit()
    return _guard(db)


class TryIn(BaseModel):
    text: str = Field(max_length=1000)


@router.post("/words/try")
def try_words(body: TryIn, _: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """시험해 보기: 걸리는지만 보여 주고 아무것도 저장하지 않는다"""
    return {"hits": [{"kind": h.kind, "by": h.by, "word": h.word} for h in filter.check(db, body.text)]}


def change_stage(db: Session, admin: Admin, to: int, reason: str) -> None:
    here = stage.now(db)
    c = stage.change(db, to, reason)
    said = f"운영 단계 {here}→{to}"
    if to > here:
        said += f" · {c.apply_at.astimezone(SEOUL):%m/%d}부터 · 법률 검토 확인"
    record(db, admin, action="cm_stage", target=said, reason=reason, ok=True)


class KnobIn(BaseModel):
    value: int
    reason: str = Field(default="", max_length=500)
    confirm: bool = False
    # 스위치를 켤 때 '법률 검토를 마쳤나요?'
    legal: bool = False


@router.put("/settings/{key}")
def set_knob(key: str, body: KnobIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    k = knobs.KNOBS.get(key)
    if k is None or not key.startswith("cm_") or k.is_list:
        raise errors.fail(errors.NOT_FOUND)
    if not k.lo <= body.value <= k.hi:
        raise errors.fail(errors.ADMIN_SETTING_RANGE, key=key, lo=k.lo, hi=k.hi)
    now = stage.value(db, key)
    if body.value == now:
        return _guard(db)
    switch = key in gate.SWITCHES
    is_stage = key == "cm_stage"
    up = is_stage and body.value > now
    if ((switch and body.value) or up) and not body.legal:
        raise errors.fail(errors.ADMIN_CM_LEGAL)
    if not body.confirm:
        raise errors.fail(errors.ADMIN_CM_NEED_CONFIRM, before=now, after=body.value)
    if is_stage:  # 운영 한 장의 '단계 올리기'와 같은 길: 올리기는 예약, 내리기는 바로
        change_stage(db, admin, body.value, body.reason)
        db.commit()
        return _guard(db)
    row = db.get(AdminSetting, key)
    if row is None:
        row = AdminSetting(key=key, value=str(body.value))
        db.add(row)
    row.value = str(body.value)
    row.updated_by = admin.id
    row.updated_at = history.now()
    said = f"{k.label} {now}→{body.value}"
    if switch and body.value:
        said += " · 법률 검토 확인"
    record(
        db,
        admin,
        action="cm_switch" if switch else "cm_setting_set",
        target=said,
        reason=body.reason,
        ok=True,
    )
    db.commit()
    return _guard(db)
