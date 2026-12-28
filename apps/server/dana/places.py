"""아픈 곳 고르기(명세 v4.110 · 데이터 사전 '아픈 곳 고르기' · FR-SYT-001~008).

- 말 사전(place_word): 다나 말 하나에 약 문서에 적힌 말 · 비슷한 말 · 아이 말. 처음 말은 place_first.
- 병 · 묶음에 이은 말(place_word_condition): 출처가 꼭 있어야 한다. 병 이름이 들어가므로 저장소에 자료를 두지 않고
  csv로 싣는다(load_links, scripts/seed_place_words.py). 관리자 웹 N11에서도 고친다.
- 약의 말(drug_item.place_words): 밤 배치의 허가 상세(usage) 단계에서 채운다. 글에서 말만 뽑고 글은 두지 않는다.
- 맞추기는 폰에서만. 서버는 누구에게나 같은 자료를 약 이름 사전에 얹어 준다(payload). 병 · 약 이름을 묻는 API는 없다.
"""

import csv
import hashlib
import io
from collections.abc import Iterable, Sequence

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .community.filter import key
from .models import (
    CmCondGroup,
    CmCondition,
    CmConditionAlias,
    CmConditionGroup,
    DrugEasy,
    DrugItem,
    DrugSync,
    PlaceWord,
    PlaceWordCondition,
)
from .place_first import FIRST_WORDS, SAID, First
from .place_text import Matcher, build, side_effects

HOLDS = ("mind", "urgent")
SWITCH = "place_pick"


# ── 약의 말 채우기(글 읽기는 place_text) ────────────────────────────────


def matcher(ws: Iterable[PlaceWord]) -> Matcher:
    return build((w.code, w.doc_words or []) for w in sorted(ws, key=lambda w: (w.ord, w.code)))


def fill(db: Session, docs: dict[str, str | None], m: Matcher | None = None) -> int:
    """품목마다 말을 채운다. docs = {품목기준코드: 주의사항 문서 그대로}. 이상반응 글이 없으면 e약은요의 부작용 글로,
    둘 다 없으면 비워 둔다(아직 안 읽음 = null, 읽었지만 없음 = [])"""
    if not docs:
        return 0
    m = m or matcher(words(db))
    if m.rx is None:
        return 0
    easy = dict(
        db.execute(sa.select(DrugEasy.item_seq, DrugEasy.se).where(DrugEasy.item_seq.in_(docs), DrugEasy.se != ""))
        .tuples()
        .all()
    )
    n = 0
    for item in db.scalars(sa.select(DrugItem).where(DrugItem.item_seq.in_(docs))):
        text = side_effects(docs[item.item_seq]) or easy.get(item.item_seq)
        got = m.read(text) if text else None
        if item.place_words != got:
            item.place_words = got
            n += 1
    return n


# ── 폰이 받는 자료(약 이름 사전의 places 칸) ─────────────────────────────


def words(db: Session) -> list[PlaceWord]:
    return list(db.scalars(sa.select(PlaceWord).order_by(PlaceWord.ord, PlaceWord.code)))


def stamp(db: Session) -> str:
    """말 사전 · 이음 · 병 목록 · 허가 상세 바퀴가 바뀌면 달라지는 짧은 판"""
    cols: list = []
    for t in (PlaceWord, PlaceWordCondition, CmCondition, CmConditionAlias, CmConditionGroup, CmCondGroup):
        cols.append(sa.select(sa.func.count()).select_from(t).scalar_subquery())
        cols.append(sa.select(sa.func.max(t.updated_at)).scalar_subquery())
    cols.append(sa.select(DrugSync.finished_at).where(DrugSync.source == "usage").scalar_subquery())
    row = db.execute(sa.select(*cols)).one()
    return hashlib.sha256("|".join(map(str, row)).encode()).hexdigest()[:10]


def stamp_for(db: Session, person_id: str | None) -> str | None:
    """이 사람의 폰에 아픈 곳 고르기가 켜져 있으면 판, 아니면 없음"""
    from .support import switches_for

    return stamp(db) if switches_for(db, person_id)[SWITCH] else None


def _conditions(db: Session, live: set[str]) -> list[list]:
    """이은 말이 있고 보이는 병만: [[번호(합쳐진 옛 번호 포함)…], [이름 · 찾는 말 열쇠…], [바로 이은 말…],
    [[나이대, 말…]…]]. 이름은 견줄 때 쓰는 열쇠로만 싣는다"""
    direct: dict[str, list[str]] = {}
    by_group: dict[str, list[str]] = {}
    for x in db.scalars(sa.select(PlaceWordCondition).order_by(PlaceWordCondition.ord, PlaceWordCondition.id)):
        if x.word_code not in live:
            continue
        if x.condition_id:
            direct.setdefault(x.condition_id, []).append(x.word_code)
        elif x.cond_group_id:
            by_group.setdefault(x.cond_group_id, []).append(x.word_code)
    if not direct and not by_group:
        return []
    band = dict(
        db.execute(sa.select(CmCondGroup.id, CmCondGroup.band).order_by(CmCondGroup.ord, CmCondGroup.name))
        .tuples()
        .all()
    )
    rank = {gid: n for n, gid in enumerate(band)}
    groups: dict[str, list[str]] = {}
    if by_group:
        q = sa.select(CmConditionGroup).where(CmConditionGroup.cond_group_id.in_(by_group))
        for link in db.scalars(q):
            groups.setdefault(link.condition_id, []).append(link.cond_group_id)
    want = set(direct) | set(groups)
    old: dict[str, list[str]] = {}
    keys: dict[str, set[str]] = {}
    for c in db.scalars(sa.select(CmCondition).where(CmCondition.merged_into.in_(want))):
        old.setdefault(str(c.merged_into), []).append(c.id)
    for a in db.scalars(sa.select(CmConditionAlias).where(CmConditionAlias.condition_id.in_(want))):
        if getattr(a, "kind", "same") != "broad":  # 넓은 말은 여러 병에 걸려 맞추기에 쓰지 않는다
            keys.setdefault(a.condition_id, set()).add(a.alias_key)
    out = []
    shown = sa.select(CmCondition).where(CmCondition.id.in_(want), CmCondition.published.is_(True))
    for c in db.scalars(shown.order_by(CmCondition.name)):
        out.append(
            [
                [c.id, *sorted(old.get(c.id, []))],
                [key(c.name), *sorted(keys.get(c.id, set()) - {key(c.name)})],
                direct.get(c.id, []),
                [[band[g], *by_group[g]] for g in sorted(groups.get(c.id, []), key=lambda g: rank[g])],
            ]
        )
    return out


def payload(db: Session, item_seqs: Sequence[str]) -> dict:
    """약 이름 사전에 얹는 칸. 약의 말은 같은 묶음을 모아(sets) 품목마다 번호만(of, 없으면 -1).
    of의 차례는 사전 items와 같다"""
    ws = words(db)
    num = {w.code: n for n, w in enumerate(ws)}
    on = {w.code for w in ws if w.enabled}
    sets: dict[tuple[int, ...], int] = {}
    of: dict[str, int] = {}
    # JSON null도 비움으로 본다
    q = sa.select(DrugItem.item_seq, DrugItem.place_words).where(DrugItem.place_words.is_not(None))
    for seq, got in db.execute(q):
        pack = tuple(num[c] * 2 + (1 if often else 0) for c, often in got or [] if c in on)
        if pack:
            of[seq] = sets.setdefault(pack, len(sets))
    return {
        "v": 1,
        # [번호, 말, 아이 말, 미리 안 고르는 까닭, 기본 차례, 채우는 차례, 켜짐, 비슷한 말…]
        "words": [
            [
                w.code,
                w.name,
                w.kid_name,
                w.hold_kind,
                w.base_ord,
                w.fill_ord,
                1 if w.enabled else 0,
                *(w.find_words or []),
            ]
            for w in ws
        ],
        "cond": _conditions(db, on),
        "sets": [list(s) for s in sets],
        "of": [of.get(s, -1) for s in item_seqs] if of else [],
    }


# ── 싣기(언제든 다시 돌릴 수 있음) ───────────────────────────────────


def load_words(db: Session) -> int:
    """처음 말 중 없는 것만 더한다. 관리자 웹에서 고친 말은 건드리지 않는다"""
    have = set(db.scalars(sa.select(PlaceWord.code)))
    names = set(db.scalars(sa.select(PlaceWord.name)))
    n = 0
    for i, w in enumerate(FIRST_WORDS):
        if w.code in have or w.name in names:
            continue
        db.add(PlaceWord(**first_row(w, i)))
        n += 1
    db.flush()
    return n


def first_row(w: First, i: int) -> dict:
    return {
        "code": w.code,
        "name": w.name,
        "kid_name": w.kid if w.kid != w.name else None,
        "doc_words": list(w.doc),
        "find_words": [*w.find, *SAID.get(w.code, ())],
        "hold_kind": w.hold,
        "base_ord": w.base,
        "fill_ord": w.fill,
        "ord": i,
        "enabled": True,
    }


class BadLinksError(ValueError):
    """몇 번째 줄이 왜 안 맞는지"""


_BAND = {"아이": "kid", "어른": "adult", "어르신": "elder"}


def load_links(db: Session, text: str) -> dict:
    """병 · 묶음과 이은 말 csv(대상 병|묶음 · 나이대 · 이름 · 말 · 비율 · 출처 · 출처 설명).
    이미 이은 것은 비율 · 출처만 맞춘다.
    목록에 없는 병 · 묶음은 만들지 않고 건너뛴 수만 센다(병 목록은 커뮤니티 쪽 자료)"""
    out = {"rows": 0, "added": 0, "skipped": 0}
    by_name = {w.name: w.code for w in words(db)}
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    need = {"대상", "나이대", "이름", "말", "출처"}
    if not need <= set(reader.fieldnames or ()):
        raise BadLinksError("머리글에 대상 · 나이대 · 이름 · 말 · 출처가 있어야 해요")
    for n, r in enumerate(reader, start=2):
        cell = {k: " ".join((v or "").split()) for k, v in r.items() if isinstance(k, str) and not isinstance(v, list)}
        out["rows"] += 1
        code = by_name.get(cell["말"])
        if code is None or not cell["출처"].startswith("https://") or cell["대상"] not in ("병", "묶음"):
            raise BadLinksError(f"{n}번째 줄의 말 · 출처 · 대상이 맞지 않아요")
        try:
            rate = float(cell["비율"]) if cell.get("비율") else None
        except ValueError:
            raise BadLinksError(f"{n}번째 줄의 비율이 숫자가 아니에요") from None
        cid = gid = None
        if cell["대상"] == "병":
            c = db.scalar(sa.select(CmCondition).where(CmCondition.name == cell["이름"]))
            while c is not None and c.merged_into:
                c = db.get_one(CmCondition, c.merged_into)
            cid = c.id if c else None
        else:
            gid = db.scalar(
                sa.select(CmCondGroup.id).where(
                    CmCondGroup.band == _BAND.get(cell["나이대"], ""), CmCondGroup.name == cell["이름"]
                )
            )
        if cid is None and gid is None:
            out["skipped"] += 1
            continue
        same = PlaceWordCondition.condition_id == cid if cid else PlaceWordCondition.cond_group_id == gid
        now = list(db.scalars(sa.select(PlaceWordCondition).where(same).order_by(PlaceWordCondition.ord)))
        row = next((x for x in now if x.word_code == code), None)
        if row is None:
            row = PlaceWordCondition(
                word_code=code, condition_id=cid, cond_group_id=gid, ord=now[-1].ord + 1 if now else 0, source_url=""
            )
            db.add(row)
            out["added"] += 1
        row.rate, row.source_url, row.source_note = rate, cell["출처"], cell.get("출처 설명") or None
        db.flush()
    return out


def move_links(db: Session, source_id: str, into_id: str) -> None:
    """병을 합칠 때 이은 말도 남는 병으로(같은 말이 이미 있으면 버린다)"""
    q = sa.select(PlaceWordCondition).order_by(PlaceWordCondition.ord)
    have = list(db.scalars(q.where(PlaceWordCondition.condition_id == into_id)))
    codes = {x.word_code for x in have}
    top = max((x.ord for x in have), default=-1)
    for x in db.scalars(q.where(PlaceWordCondition.condition_id == source_id)).all():
        if x.word_code in codes:
            db.delete(x)
        else:
            top += 1
            x.condition_id, x.ord = into_id, top
    db.flush()


def as_json(w: PlaceWord) -> dict:
    return {
        "code": w.code,
        "name": w.name,
        "kid_name": w.kid_name or "",
        "doc_words": list(w.doc_words or []),
        "find_words": list(w.find_words or []),
        "hold_kind": w.hold_kind,
        "base_ord": w.base_ord,
        "fill_ord": w.fill_ord,
        "ord": w.ord,
        "enabled": w.enabled,
    }
