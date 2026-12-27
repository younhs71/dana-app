"""OCR 약 이름 교정표(관리자 웹 A5 · 계획서 v4.0 SRV-ADM-09 · 희성님 12/13 23:29 제안 6가지).

- 교정표는 서버 데이터다. 폰은 약 이름 사전(GET /v1/drugs/dict)의 fix 칸으로 받아 폰 안에서만 쓴다.
  항목 kind: misread(읽은 글 → 품목, 폰은 이름을 바꾸지 않고 '혹시 ○○?'만) · check(그 품목은 맞아도 늘 확인 필요).
- 판의 상태: draft(초안) → test(시험 가구 폰만 받음) → live(전체) → old(지난 판). 지난 판은 다시 live로 복원할 수 있다.
- 시험 가구(test_household, A2)의 폰은 test 판을, 나머지는 live 판을 받는다. 사전 판(ETag)에 교정표 판이 붙어
  바뀌면 폰이 7일을 기다리지 않고 바로 받는다(F-06).
- 사진 · 읽은 글 원문은 서버로 오지 않는다. 채점 결과도 숫자만(ocr_eval_run).
"""

from datetime import UTC, datetime

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import history
from .access import bypass
from .models import Device, DrugItem, HouseholdAlias, OcrEvalRun, OcrFixItem, OcrFixSet, TestHousehold

KINDS = ("misread", "check")
# 발행 조건(와이어프레임 ②-3): 잘못 매칭이 늘지 않고, 정확 일치율이 1%p 넘게 떨어지지 않을 것
EXACT_DROP_MAX = 1.0


def by_status(db: Session, status: str) -> OcrFixSet | None:
    return db.scalar(sa.select(OcrFixSet).where(OcrFixSet.status == status).order_by(OcrFixSet.version.desc()))


def by_version(db: Session, version: int) -> OcrFixSet | None:
    return db.scalar(sa.select(OcrFixSet).where(OcrFixSet.version == version))


def items(db: Session, s: OcrFixSet) -> list[OcrFixItem]:
    return list(db.scalars(sa.select(OcrFixItem).where(OcrFixItem.set_id == s.id).order_by(OcrFixItem.ord)))


def payload(db: Session, s: OcrFixSet | None) -> dict | None:
    """사전 파일 fix 칸: {v, items: [{k, t?, s, n}]}. n은 사전의 허가 이름(폰이 '혹시 ○○?'로 보여 줌)"""
    if s is None:
        return None
    rows = items(db, s)
    names: dict[str, str] = dict(
        db.execute(
            sa.select(DrugItem.item_seq, DrugItem.item_name).where(DrugItem.item_seq.in_({r.item_seq for r in rows}))
        )
        .tuples()
        .all()
    )
    out = []
    for r in rows:
        if r.item_seq not in names:
            continue  # 사전에서 사라진 품목(허가 취소 등)은 보내지 않는다
        it: dict = {"k": r.kind, "s": r.item_seq, "n": names[r.item_seq]}
        if r.kind == "misread" and r.read_text:
            it["t"] = r.read_text
        out.append(it)
    return {"v": s.version, "items": out}


def is_test_device(db: Session, device: Device | None) -> bool:
    """이 폰이 시험 가구의 폰인가(가명 가구를 새로 만들지 않고 찾기만)"""
    return bool(device is not None and device.person_id and is_test_person(db, str(device.person_id)))


def is_test_person(db: Session, person_id: str) -> bool:
    """이 사람이 시험 가구에 있는가"""
    with bypass(db):  # 가구의 기준 사람 찾기(care_link)만. 기록 내용은 읽지 않는다
        root = history.anchor(db, person_id)
    hid = db.scalar(sa.select(HouseholdAlias.id).where(HouseholdAlias.person_id == root))
    return bool(hid and db.scalar(sa.select(TestHousehold.id).where(TestHousehold.household_id == hid)))


def for_device(db: Session, device: Device | None) -> OcrFixSet | None:
    """이 폰이 받을 교정표: 시험 가구면 test 판(없으면 live), 아니면 live"""
    test = by_status(db, "test")
    if test is not None and is_test_device(db, device):
        return test
    return by_status(db, "live")


def next_version(db: Session) -> int:
    return (db.scalar(sa.select(sa.func.max(OcrFixSet.version))) or 0) + 1


def latest_run(db: Session, version: int) -> OcrEvalRun | None:
    return db.scalar(
        sa.select(OcrEvalRun).where(OcrEvalRun.fix_version == version).order_by(OcrEvalRun.created_at.desc())
    )


def compare(db: Session, base_version: int, new_version: int) -> dict:
    """같은 시험 자료(dataset 이름이 같음)로 낸 두 판의 최근 채점 결과를 견준다. 없으면 발행 불가"""
    new = latest_run(db, new_version)
    base = None
    if new is not None:
        base = db.scalar(
            sa.select(OcrEvalRun)
            .where(OcrEvalRun.fix_version == base_version, OcrEvalRun.dataset == new.dataset)
            .order_by(OcrEvalRun.created_at.desc())
        )
    ok = (
        new is not None
        and base is not None
        and new.wrong_match <= base.wrong_match
        and new.name_exact >= base.name_exact - EXACT_DROP_MAX
    )
    why = None
    if new is None:
        why = "no_new"
    elif base is None:
        why = "no_base"
    elif not ok:
        why = "worse"
    return {"base": run_json(base), "new": run_json(new), "ok": ok, "why": why}


def run_json(r: OcrEvalRun | None) -> dict | None:
    if r is None:
        return None
    return {
        "fix_version": r.fix_version,
        "dataset": r.dataset,
        "photos": r.photos,
        "ref_meds": r.ref_meds,
        "name_exact": r.name_exact,
        "wrong_match": r.wrong_match,
        "needs_check": r.needs_check,
        "sure_ok": r.sure_ok,
        "fake_matched": r.fake_matched,
        "at": history.as_iso(r.created_at),
    }


def now() -> datetime:
    return datetime.now(UTC)
