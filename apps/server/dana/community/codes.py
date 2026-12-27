"""병 이름과 기준 코드(SRV-COM-21, FR-COM-011 · 024).

기준 표 둘(ref_disease · ref_rare_disease)은 공공 파일을 scripts/load_ref_disease.py가 통째로 바꾼다.
코드가 열쇠라 다시 실어도 이어 둔 것(cm_condition_code)은 그대로다. 앱은 이 표를 보지 않고 공공 주소도 부르지 않는다.

등급: 이어진 코드가 희귀질환 목록에 있거나 산정특례 대상이면 첫째. 저장하지 않고 볼 때마다 정하므로
코드를 떼면 운영팀이 고른 등급(cm_condition.grade, 없으면 비움)으로 돌아간다.
"""

import hashlib
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import date

import sqlalchemy as sa
from sqlalchemy.orm import Session

from ..models import CmCondition, CmConditionCode, RefDisease, RefRareDisease
from .filter import key

DISEASE, RARE = "disease", "rare"
_REF: dict[str, type[RefDisease] | type[RefRareDisease]] = {DISEASE: RefDisease, RARE: RefRareDisease}
_SHOW = 20
NAME_MAX = 60  # cm_condition.name


def firsts(db: Session) -> set[str]:
    """코드 때문에 등급 첫째인 병"""
    link = CmConditionCode
    by_rare = sa.select(link.condition_id).join(
        RefRareDisease, sa.and_(link.source == RARE, link.code == RefRareDisease.code)
    )
    by_special = sa.select(link.condition_id).join(
        RefDisease,
        sa.and_(link.source == DISEASE, link.code == RefDisease.code, RefDisease.special_code.is_not(None)),
    )
    return set(db.scalars(sa.union(by_rare, by_special)))


def grade_of(condition: CmCondition, first: set[str]) -> int | None:
    return 1 if condition.id in first else condition.grade


def _row(source: str, r: RefDisease | RefRareDisease) -> dict:
    return {"source": source, "code": r.code, "name": r.name, "special": r.special_code or ""}


def linked(db: Session, condition_id: str) -> list[dict]:
    q = sa.select(CmConditionCode).where(CmConditionCode.condition_id == condition_id)
    out = []
    for x in db.scalars(q.order_by(CmConditionCode.source, CmConditionCode.code)):
        ref = db.get(RefRareDisease, x.code) if x.source == RARE else db.get(RefDisease, x.code)
        # 새 파일에서 없어진 코드도 보여 준다(운영팀이 뗄 수 있게)
        out.append(
            _row(x.source, ref)
            if ref
            else {"source": x.source, "code": x.code, "name": "", "special": "", "gone": True}
        )
    return out


def candidates(db: Session, words: Iterable[str], skip: set[tuple[str, str]]) -> list[dict]:
    """이름이 비슷한 코드. 똑같은 것 → 앞부분 → 안에 든 것, 짧은 이름 먼저"""
    keys = [k for k in dict.fromkeys(key(w) for w in words) if len(k) >= 2]
    found: dict[tuple[str, str], tuple[tuple[int, int, str], dict]] = {}
    for source, model in _REF.items():
        flat = sa.func.lower(sa.func.replace(model.name, " ", ""))
        for k in keys:
            q = sa.select(model).where(flat.contains(k, autoescape=True)).order_by(sa.func.length(model.name))
            rows: Iterable[RefDisease | RefRareDisease] = db.scalars(q.limit(_SHOW * 3))
            for r in rows:
                at = (source, r.code)
                name = key(r.name)
                rank = (0 if name == k else 1 if name.startswith(k) else 2, len(name), r.code)
                if at not in skip and (at not in found or rank < found[at][0]):
                    found[at] = (rank, _row(source, r))
    return [row for _, row in sorted(found.values(), key=lambda x: x[0])][:_SHOW]


def link(db: Session, condition_id: str, source: str, code: str) -> bool:
    """잇기. 기준 표에 없는 코드면 False"""
    if db.get(_REF[source], code) is None:
        return False
    if db.get(CmConditionCode, (condition_id, source, code)) is None:
        db.add(CmConditionCode(condition_id=condition_id, source=source, code=code))
        db.flush()
    return True


def unlink(db: Session, condition_id: str, source: str, code: str) -> None:
    row = db.get(CmConditionCode, (condition_id, source, code))
    if row is not None:
        db.delete(row)
        db.flush()


def move(db: Session, source_id: str, into_id: str) -> None:
    """병을 합칠 때 코드도 남는 병으로"""
    for x in db.scalars(sa.select(CmConditionCode).where(CmConditionCode.condition_id == source_id)).all():
        if db.get(CmConditionCode, (into_id, x.source, x.code)) is None:
            db.add(CmConditionCode(condition_id=into_id, source=x.source, code=x.code))
        db.delete(x)
    db.flush()


def about(db: Session) -> dict:
    """기준 표를 실었는지: {disease: {rows, date}, rare: …}"""
    out = {}
    for source, model in _REF.items():
        n, day = db.execute(sa.select(sa.func.count(), sa.func.max(model.source_date)).select_from(model)).one()
        out[source] = {"rows": n, "date": day.isoformat() if day else ""}
    return out


# ── 공공 파일 싣기 ───────────────────────────────────────────────


@dataclass
class Loaded:
    rows: int
    skipped: int
    # 이어 둔 코드 가운데 새 파일에 없는 것
    gone: list[str]


def rare_code(name_en: str) -> str:
    """희귀질환 목록에는 번호가 없다. 겹치지 않는 영문 이름으로 늘 같은 번호를 만든다"""
    return "H" + hashlib.sha256(key(name_en).encode()).hexdigest()[:15] if key(name_en) else ""


def replace(db: Session, source: str, rows: Iterable[Mapping[str, str]], day: date) -> Loaded:
    """기준 표 하나를 통째로 바꾼다. rows는 표의 칸 이름을 열쇠로 한다"""
    model = _REF[source]
    names = {"code", "name", "special_code"} | ({"name_en", "disease_code"} if source == RARE else set())
    fresh: dict[str, dict] = {}
    skipped = 0
    for r in rows:
        v = {n: " ".join((r.get(n) or "").split()) or None for n in names}
        if source == RARE and not v["code"]:
            v["code"] = rare_code(v["name_en"] or "")
        if not v["code"] or not v["name"] or len(v["code"]) > 20 or len(v["name"]) > 300 or v["code"] in fresh:
            skipped += 1
            continue
        fresh[v["code"]] = {**v, "source_date": day}
    if not fresh:
        raise ValueError("실을 줄이 없어요")
    db.execute(sa.delete(model))
    db.execute(sa.insert(model), list(fresh.values()))
    codes = db.scalars(sa.select(CmConditionCode.code).where(CmConditionCode.source == source).distinct())
    return Loaded(len(fresh), skipped, sorted(c for c in codes if c not in fresh))


def add_search_names(db: Session) -> tuple[int, int]:
    """희귀질환 목록에서 아직 없는 이름을 '찾기 전용'으로 더한다. (더한 수, 이름이 길어 뺀 수)"""
    have = {key(n) for n in db.scalars(sa.select(CmCondition.name))}
    tied = set(db.scalars(sa.select(CmConditionCode.code).where(CmConditionCode.source == RARE)))
    added = long = 0
    for r in db.scalars(sa.select(RefRareDisease).order_by(RefRareDisease.code)).all():
        if r.code in tied or key(r.name) in have:
            continue
        if len(r.name) > NAME_MAX:
            long += 1
            continue
        c = CmCondition(name=r.name, usage="search")
        db.add(c)
        db.flush()
        db.add(CmConditionCode(condition_id=c.id, source=RARE, code=r.code))
        have.add(key(r.name))
        added += 1
    db.flush()
    return added, long
