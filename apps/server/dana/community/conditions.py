"""병 목록(SRV-COM-02, FR-COM-011): 나이대마다의 묶음 → 병 이름 → 찾는 말.

- 지우지 않는다. 숨기거나(published) 합친다(merged_into) — 이미 고른 사람이 끊기지 않게.
- 이름을 바꾸거나 합치면 옛 이름이 찾는 말로 남는다.
- 병 이름은 저장소에 두지 않는다. 첫 목록은 csv로 넣고(load_csv, scripts/seed_cm_conditions.py · 관리자 CMA3),
  몇 번을 다시 넣어도 같은 이름은 새로 만들지 않고, csv에 없는 것도 지우지 않는다.
"""

import csv
import hashlib
import io
import json
from dataclasses import dataclass, field

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import knobs
from ..models import (
    CmBoard,
    CmBoardCondition,
    CmCondGroup,
    CmCondition,
    CmConditionAlias,
    CmConditionGroup,
    CmGroup,
)
from . import codes
from .filter import key

BANDS = ("kid", "adult", "elder")
SECTIONS = ("care", "body")
ASKS = ("none", "care", "late")
SAME, BROAD = "same", "broad"
PICK, SEARCH = "pick", "search"

# csv 머리글(후보 csv v4.2)과 값. 나이대는 '어른(20~64살)'처럼 앞부분만 본다
_BAND = {"아이": "kid", "어른": "adult", "어르신": "elder"}
_SECTION = {"치료 상황": "care", "아픈 곳": "body"}
_USAGE = {"고르는 이름": PICK, "찾기 전용": SEARCH}
_ASK = {"치료 중": "care", "지금도 챙기는": "late"}
# '모임' 칸(있을 때만): 이 병을 보일 모임 범위. '범위 이름(마침); 범위 이름'처럼 적고, 괄호가 없으면 누구나
_CARE = {"누구나": "any", "치료 중": "active", "마침": "after"}

KIND_NAME = {"patient": "환우 모임", "family": "환우 가족 모임"}
PEER, PEER_NAME = "peer", "또래 모임"


class BadCsvError(ValueError):
    """몇 번째 줄이 왜 안 맞는지(본문은 싣지 않는다)"""


@dataclass
class Row:
    band: str
    section: str
    group: str
    name: str
    ask: str
    aliases: list[str]
    broad: list[str]
    grade: int | None
    usage: str
    boards: dict[str, str] = field(default_factory=dict)  # 모임 범위 이름 → 치료 상황


@dataclass
class Loaded:
    groups: int = 0
    conditions: int = 0
    links: int = 0
    aliases: int = 0
    boards: int = 0
    rows: int = 0


def find(db: Session, name: str) -> CmCondition | None:
    return db.scalar(sa.select(CmCondition).where(CmCondition.name == name))


def aliases_of(db: Session, condition_id: str) -> list[CmConditionAlias]:
    q = sa.select(CmConditionAlias).where(CmConditionAlias.condition_id == condition_id)
    return list(db.scalars(q.order_by(CmConditionAlias.alias)))


def add_alias(db: Session, condition: CmCondition, alias: str, kind: str = SAME) -> bool:
    """찾는 말 더하기. 병 이름과 같거나 이미 있으면 그대로"""
    alias = " ".join(alias.split())[:60]
    k = key(alias)
    if not k or k == key(condition.name) or any(a.alias_key == k for a in aliases_of(db, condition.id)):
        return False
    db.add(CmConditionAlias(condition_id=condition.id, alias=alias, alias_key=k, kind=kind))
    db.flush()
    return True


def set_aliases(db: Session, condition: CmCondition, words: list[str], broad: list[str]) -> None:
    """찾는 말을 이 목록으로 맞춘다. 두 쪽에 다 있으면 넓은 말"""
    want = {key(w): SAME for w in words} | {key(w): BROAD for w in broad}
    for a in aliases_of(db, condition.id):
        if a.alias_key in want:
            a.kind = want[a.alias_key]
        else:
            db.delete(a)
    db.flush()
    for w in [*words, *broad]:
        add_alias(db, condition, w, want[key(w)])


def rename(db: Session, condition: CmCondition, name: str) -> None:
    old = condition.name
    if name == old:
        return
    condition.name = name
    k = key(name)
    for a in aliases_of(db, condition.id):  # 찾는 말을 이름으로 올렸으면 그 찾는 말은 뺀다
        if a.alias_key == k:
            db.delete(a)
    db.flush()
    add_alias(db, condition, old)


def set_groups(db: Session, condition_id: str, group_ids: list[str]) -> None:
    """이 병이 든 묶음을 맞춘다. 새로 든 묶음에서는 맨 뒤"""
    now = {
        x.cond_group_id: x
        for x in db.scalars(sa.select(CmConditionGroup).where(CmConditionGroup.condition_id == condition_id))
    }
    for gid, row in now.items():
        if gid not in group_ids:
            db.delete(row)
    for gid in dict.fromkeys(group_ids):
        if gid not in now:
            _link(db, condition_id, gid)
    db.flush()


def _link(db: Session, condition_id: str, group_id: str) -> None:
    top = db.scalar(sa.select(sa.func.max(CmConditionGroup.ord)).where(CmConditionGroup.cond_group_id == group_id))
    db.add(CmConditionGroup(condition_id=condition_id, cond_group_id=group_id, ord=0 if top is None else top + 1))
    db.flush()


def merge(db: Session, source: CmCondition, into: CmCondition) -> None:
    """source를 into로 합친다: 이름 · 찾는 말 · 묶음 · 모임 범위가 into로 가고, source 줄은 숨긴 채 남는다"""
    from .. import places
    from ..models import CmRequest

    add_alias(db, into, source.name)
    for a in aliases_of(db, source.id):
        add_alias(db, into, a.alias, a.kind)
    codes.move(db, source.id, into.id)
    mine = set(db.scalars(sa.select(CmConditionGroup.cond_group_id).where(CmConditionGroup.condition_id == into.id)))
    for row in db.scalars(sa.select(CmConditionGroup).where(CmConditionGroup.condition_id == source.id)).all():
        if row.cond_group_id not in mine:
            _link(db, into.id, row.cond_group_id)
        db.delete(row)
    boards = set(db.scalars(sa.select(CmBoardCondition.board_id).where(CmBoardCondition.condition_id == into.id)))
    for b in db.scalars(sa.select(CmBoardCondition).where(CmBoardCondition.condition_id == source.id)).all():
        if b.board_id not in boards:
            db.add(CmBoardCondition(board_id=b.board_id, condition_id=into.id, care=b.care))
        db.delete(b)
    db.execute(sa.update(CmRequest).where(CmRequest.condition_id == source.id).values(condition_id=into.id))
    # 전에 source로 합친 병도 한 번에 끝을 가리키게
    db.execute(sa.update(CmCondition).where(CmCondition.merged_into == source.id).values(merged_into=into.id))
    places.move_links(db, source.id, into.id)  # 아픈 곳 말 이음도 남는 병으로
    source.merged_into = into.id
    source.published = False
    db.flush()


# ── 폰이 받는 목록 ───────────────────────────────────────────────


def phone_list(db: Session) -> dict:
    """{version, groups, conditions, merged}. 사람 정보가 없고 누가 받든 같다"""
    shown = list(db.scalars(sa.select(CmCondition).where(CmCondition.published.is_(True)).order_by(CmCondition.name)))
    ids = {c.id for c in shown if c.usage == PICK}  # 찾기 전용은 묶음 화면에 없다
    words: dict[tuple[str, str], list[str]] = {}
    for a in db.scalars(sa.select(CmConditionAlias).order_by(CmConditionAlias.alias)):
        words.setdefault((a.condition_id, a.kind), []).append(a.alias)
    first = codes.firsts(db)
    members: dict[str, list[str]] = {}
    for link in db.scalars(sa.select(CmConditionGroup).order_by(CmConditionGroup.ord)):
        if link.condition_id in ids:
            members.setdefault(link.cond_group_id, []).append(link.condition_id)
    order = sa.select(CmCondGroup).where(CmCondGroup.published.is_(True)).order_by(CmCondGroup.ord, CmCondGroup.name)
    body = {
        # 나이대를 가르는 나이(이 나이부터 어른 · 어르신)
        "ages": {"adult": knobs.value(db, "cm_adult_age"), "elder": knobs.value(db, "cm_elder_age")},
        "groups": [
            {
                "id": g.id,
                "band": g.band,
                "section": g.section,
                "name": g.name,
                "hint": g.hint,
                "ask": g.ask,
                "conditions": members.get(g.id, []),
            }
            for g in db.scalars(order)
        ],
        "conditions": [
            {
                "id": c.id,
                "name": c.name,
                "aliases": words.get((c.id, SAME), []),
                "broad": words.get((c.id, BROAD), []),
                "grade": codes.grade_of(c, first),
            }
            for c in shown
        ],
        # 합친 병: 전에 고른 번호 → 지금 번호
        "merged": {
            old: new
            for old, new in db.execute(
                sa.select(CmCondition.id, CmCondition.merged_into).where(CmCondition.merged_into.is_not(None))
            )
        },
    }
    raw = json.dumps(body, ensure_ascii=False, sort_keys=True).encode()
    return {"version": hashlib.sha256(raw).hexdigest()[:16], **body}


# ── 첫 목록 넣기 ─────────────────────────────────────────────────


def _split(cell: str) -> list[str]:
    return [w for w in (x.strip() for x in cell.split(",")) if w]


def _boards(cell: str) -> dict[str, str] | None:
    """'모임' 칸 → {범위 이름: 치료 상황}. 맞지 않으면 None"""
    out = {}
    for word in (w.strip() for w in cell.split(";")):
        name, _, care = word.removesuffix(")").partition("(")
        if not word:
            continue
        if not name.strip() or len(name.strip()) > 60 or (care or "누구나") not in _CARE:
            return None
        out[name.strip()] = _CARE[care or "누구나"]
    return out


def read_csv(text: str) -> list[Row]:
    rows = []
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    need = {"나이대", "묶음", "병 이름"}
    if not need <= set(reader.fieldnames or ()):
        raise BadCsvError("머리글에 나이대 · 묶음 · 병 이름이 있어야 해요")
    for n, r in enumerate(reader, start=2):
        cell = {k: " ".join((v or "").split()) for k, v in r.items() if isinstance(k, str) and not isinstance(v, list)}
        band = next((v for k, v in sorted(_BAND.items(), key=lambda x: -len(x[0])) if cell["나이대"].startswith(k)), "")
        section = _SECTION.get(cell.get("구분") or "치료 상황", "")
        ask = next((v for k, v in _ASK.items() if cell.get("함께 묻는 것", "").startswith(k)), "none")
        name, group = cell["병 이름"], cell["묶음"]
        grade, usage = cell.get("등급", ""), _USAGE.get(cell.get("쓰임") or "고르는 이름", "")
        ok = band and section and group and name and usage and grade in ("", "1", "2", "3")
        boards = _boards(cell.get("모임", ""))
        if not ok or boards is None or len(name) > 60 or len(group) > 40:
            raise BadCsvError(f"{n}번째 줄의 값이 맞지 않아요")
        same, broad = (_split(cell.get(h, "")) for h in ("찾는 말", "넓은 말"))
        rows.append(Row(band, section, group, name, ask, same, broad, int(grade) if grade else None, usage, boards))
    return rows


def ready_groups(db: Session, b: CmBoard) -> None:
    """환우 · 환우 가족 모임 줄을 '준비'로 만든다 — 열기 전에도 보이고 알림 받기를 켤 수 있다. 이름은 범위를 따른다"""
    now = {g.kind: g for g in db.scalars(sa.select(CmGroup).where(CmGroup.board_id == b.id))}
    has = sa.select(CmBoardCondition.condition_id).where(CmBoardCondition.board_id == b.id).limit(1)
    scoped = db.scalar(has) is not None
    for kind, word in KIND_NAME.items():
        if kind not in now and scoped:
            now[kind] = CmGroup(board_id=b.id, kind=kind, age_band="adult", name="")
            db.add(now[kind])
        if kind in now:
            now[kind].name = f"{b.name} {word}"
    if PEER in now:
        now[PEER].name = f"{b.name} {PEER_NAME}"
    db.flush()


def _board(db: Session, c: CmCondition, name: str, care: str) -> bool:
    """이 병을 모임 범위에 잇는다. 새 범위를 만들었으면 True. 열지는 않고, 이미 이은 것은 그대로"""
    b = db.scalar(sa.select(CmBoard).where(CmBoard.name == name))
    new = b is None
    if b is None:
        top = db.scalar(sa.select(sa.func.max(CmBoard.ord)))
        b = CmBoard(name=name, ord=0 if top is None else top + 1)
        db.add(b)
        db.flush()
    if db.get(CmBoardCondition, (b.id, c.id)) is None:
        db.add(CmBoardCondition(board_id=b.id, condition_id=c.id, care=care))
        db.flush()
    if new:
        ready_groups(db, b)
    return new


def load(db: Session, rows: list[Row]) -> Loaded:
    """없는 것만 더한다. 있는 묶음 · 병 · 모임 범위 · 순서 · 숨김은 건드리지 않는다"""
    out = Loaded(rows=len(rows))
    for r in rows:
        where = (CmCondGroup.band == r.band, CmCondGroup.section == r.section, CmCondGroup.name == r.group)
        g = db.scalar(sa.select(CmCondGroup).where(*where))
        if g is None:
            top = db.scalar(sa.select(sa.func.max(CmCondGroup.ord)).where(CmCondGroup.band == r.band))
            g = CmCondGroup(band=r.band, section=r.section, name=r.group, ask=r.ask, ord=0 if top is None else top + 1)
            db.add(g)
            db.flush()
            out.groups += 1
        c = find(db, r.name)
        if c is None:
            c = CmCondition(name=r.name, grade=r.grade, usage=r.usage)
            db.add(c)
            db.flush()
            out.conditions += 1
        while c.merged_into:  # 합친 병을 다시 넣으면 남은 병에 붙인다
            c = db.get_one(CmCondition, c.merged_into)
        if db.get(CmConditionGroup, (c.id, g.id)) is None:
            _link(db, c.id, g.id)
            out.links += 1
        out.aliases += sum(add_alias(db, c, w, BROAD) for w in r.broad)
        out.aliases += sum(add_alias(db, c, w) for w in r.aliases)
        out.boards += sum(_board(db, c, name, care) for name, care in r.boards.items())
    return out
