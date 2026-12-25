"""약 · OCR(SRV-ADM-09, 관리자 와이어프레임 v4.2 ②-2 · ②-3, 희성님 12/13 23:29 A5 제안 6가지).

- ②-2 원인 확인: 관리자 화면이 폰의 drugDict.ts를 그대로 돌린다. 서버는 사전(+ 고른 교정표 판)만 준다.
  넣어 본 글은 서버로 오지 않는다.
- ②-3 교정표: 초안 하나를 고치고(항목 = 오인식 교정 · 늘 확인), 같은 시험 자료로 낸 채점 결과(summary.json 숫자)를
  올려 전후 비교. 조건(잘못 매칭 늘지 않음 · 정확 일치율 1%p 넘게 안 떨어짐)을 넘어야 시험 가구에 발행할 수 있다.
- ②-4: 시험 판 → 전체 적용, 지난 판으로 바로 복원(데이터라 폰이 다음 판 확인 때 받음). 재시험 결과 적기.
- 쓰기는 모두 감사(admin_audit). 응답에는 약 사전(공개 자료) 이름 · 품목 번호 · 숫자만, 사람 기록은 없다.
"""

import gzip
import json

import sqlalchemy as sa
from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import drugs, errors, history, ocrfix
from ...code_word import Words
from ...db import get_db
from ...models import Device, DrugItem, DrugSync, OcrEvalRun, OcrFixItem, OcrFixSet
from .auth import Admin, current_admin, record

router = APIRouter(include_in_schema=False)

MAX_ITEMS = 200


def _set_json(db: Session, s: OcrFixSet | None, with_items: bool = False) -> dict | None:
    if s is None:
        return None
    rows = ocrfix.items(db, s)
    out = {
        "version": s.version,
        "status": s.status,
        "ref_ticket": s.ref_ticket,
        "count": len(rows),
        "misread": sum(1 for r in rows if r.kind == "misread"),
        "check": sum(1 for r in rows if r.kind == "check"),
        "created_at": history.as_iso(s.created_at),
        "test_at": history.as_iso(s.test_at),
        "live_at": history.as_iso(s.live_at),
        "retest": {"result": s.retest_result, "note": s.retest_note, "at": history.as_iso(s.retest_at)}
        if s.retest_result
        else None,
    }
    if with_items:
        names: dict[str, str] = dict(
            db.execute(
                sa.select(DrugItem.item_seq, DrugItem.item_name).where(
                    DrugItem.item_seq.in_({r.item_seq for r in rows})
                )
            )
            .tuples()
            .all()
        )
        out["items"] = [
            {
                "kind": r.kind,
                "read_text": r.read_text,
                "item_seq": r.item_seq,
                "item_name": names.get(r.item_seq),
                "memo": r.memo,
            }
            for r in rows
        ]
    return out


def _live_version(db: Session) -> int:
    live = ocrfix.by_status(db, "live")
    return live.version if live else 0


@router.get("/drugs/overview")
def overview(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """②-2 머리: 사전 건수 · 원천별 마지막 바퀴 · 지금 사전 판 · 교정표 판들"""
    total = db.scalar(sa.select(sa.func.count()).select_from(DrugItem)) or 0
    live_items = db.scalar(sa.select(sa.func.count()).select_from(DrugItem).where(DrugItem.canceled.is_(False))) or 0
    words = Words(db)
    sources = [
        {
            "source": s.source,
            "source_word": words.word("job_run.source", s.source),
            "finished_at": history.as_iso(s.finished_at),
            "rows": s.rows,
            "error": bool(s.last_error),
        }
        for s in db.scalars(sa.select(DrugSync).order_by(DrugSync.source))
    ]
    live = ocrfix.by_status(db, "live")
    return {
        "dict": {"items": total, "live_items": live_items, "etag": drugs.dict_etag(db, ocrfix.payload(db, live))},
        "sources": sources,
        "fix": {
            "live": _set_json(db, live),
            "test": _set_json(db, ocrfix.by_status(db, "test")),
            "draft": _set_json(db, ocrfix.by_status(db, "draft")),
        },
    }


@router.get("/drugs/dict")
def dict_file(
    fix: str = Query(default="live", pattern=r"^(live|test|draft|none|\d{1,6})$"),
    _: Admin = Depends(current_admin),
    db: Session = Depends(get_db),
) -> Response:
    """폰과 같은 모양의 사전(+ 고른 교정표 판). 관리자 화면의 맞춰 보기와 PC 채점기(parse --dict)가 쓴다.
    채점 결과를 올릴 때 이 파일의 fix.v가 어느 판인지 알려 준다(없으면 0)"""
    if fix == "none":
        s = None
    elif fix.isdigit():
        s = ocrfix.by_version(db, int(fix))
        if s is None:
            raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
    else:
        s = ocrfix.by_status(db, fix)
    payload = ocrfix.payload(db, s)
    raw = json.dumps(drugs.dict_body(db, payload), ensure_ascii=False, separators=(",", ":")).encode()
    name = f"dana-dict-f{payload['v'] if payload else 0}.json"
    return Response(
        gzip.compress(raw, 6, mtime=0),
        media_type="application/json",
        headers={
            "Content-Encoding": "gzip",
            "Content-Disposition": f'attachment; filename="{name}"',
            "Cache-Control": "no-store",
            "X-Dana-Fix": str(payload["v"] if payload else 0),
        },
    )


@router.get("/ocr-fix")
def fix_state(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """②-3 · ②-4: 지금 판 · 시험 판 · 초안(항목 포함) · 지난 판 목록 · 전후 비교"""
    draft = ocrfix.by_status(db, "draft")
    test = ocrfix.by_status(db, "test")
    live_v = _live_version(db)
    target = draft or test
    sets = db.scalars(sa.select(OcrFixSet).order_by(OcrFixSet.version.desc()).limit(20))
    return {
        "live": _set_json(db, ocrfix.by_status(db, "live"), True),
        "test": _set_json(db, test, True),
        "draft": _set_json(db, draft, True),
        "history": [_set_json(db, s) for s in sets],
        "compare": ocrfix.compare(db, live_v, target.version) if target else None,
        "live_version": live_v,
        "exact_drop_max": ocrfix.EXACT_DROP_MAX,
    }


class ReasonIn(BaseModel):
    reason: str = Field(min_length=1, max_length=500)


@router.post("/ocr-fix/draft")
def new_draft(body: ReasonIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """새 초안: 지금 전체 판 항목을 베껴 시작한다. 초안 · 시험 판이 이미 있으면 그것부터 끝낸다"""
    if ocrfix.by_status(db, "draft") or ocrfix.by_status(db, "test"):
        raise errors.fail(errors.ADMIN_FIX_STATE)
    s = OcrFixSet(version=ocrfix.next_version(db), status="draft", created_by=admin.id)
    db.add(s)
    db.flush()
    live = ocrfix.by_status(db, "live")
    if live is not None:
        s.ref_ticket = None
        for r in ocrfix.items(db, live):
            db.add(
                OcrFixItem(set_id=s.id, kind=r.kind, read_text=r.read_text, item_seq=r.item_seq, memo=r.memo, ord=r.ord)
            )
    record(db, admin, action="ocr_fix_draft", target=f"v{s.version}", reason=body.reason, ok=True)
    db.commit()
    return _set_json(db, s, True) or {}


class ItemIn(BaseModel):
    kind: str
    read_text: str | None = Field(default=None, max_length=80)
    item_seq: str = Field(min_length=1, max_length=20)
    memo: str | None = Field(default=None, max_length=100)


class DraftIn(BaseModel):
    items: list[ItemIn] = Field(max_length=MAX_ITEMS)
    ref_ticket: str | None = Field(default=None, pattern=r"^$|^[RQ]-[0-9A-Z-]{2,13}$")


@router.put("/ocr-fix/draft")
def save_draft(body: DraftIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """초안 저장: 항목을 통째로 바꾼다. 품목은 사전에 있어야 하고, 오인식 교정은 읽은 글이 있어야 한다.
    항목이 바뀌면 그 판의 채점 결과는 더 이상 맞지 않으므로 지운다(다시 채점)"""
    s = ocrfix.by_status(db, "draft")
    if s is None:
        raise errors.fail(errors.ADMIN_FIX_STATE)
    seqs = {i.item_seq for i in body.items}
    known = set(db.scalars(sa.select(DrugItem.item_seq).where(DrugItem.item_seq.in_(seqs))))
    for i in body.items:
        text = (i.read_text or "").strip()
        if i.kind not in ocrfix.KINDS or i.item_seq not in known or (i.kind == "misread" and not text):
            raise errors.fail(errors.ADMIN_FIX_BAD_ITEM)
    before = [(r.kind, r.read_text, r.item_seq) for r in ocrfix.items(db, s)]
    after = [
        (i.kind, ((i.read_text or "").strip() or None) if i.kind == "misread" else None, i.item_seq) for i in body.items
    ]
    db.execute(sa.delete(OcrFixItem).where(OcrFixItem.set_id == s.id))
    for n, (i, a) in enumerate(zip(body.items, after, strict=True)):
        db.add(OcrFixItem(set_id=s.id, kind=a[0], read_text=a[1], item_seq=a[2], memo=(i.memo or None), ord=n))
    s.ref_ticket = body.ref_ticket or None
    if before != after:
        db.execute(sa.delete(OcrEvalRun).where(OcrEvalRun.fix_version == s.version))
    record(db, admin, action="ocr_fix_save", target=f"v{s.version}", reason=f"초안 저장 항목 {len(after)}개", ok=True)
    db.commit()
    return _set_json(db, s, True) or {}


@router.post("/ocr-fix/draft/test")
def publish_test(body: ReasonIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """시험 가구에 발행: 전후 비교 조건을 넘어야 한다. 시험 가구 폰만 이 판을 받는다"""
    s = ocrfix.by_status(db, "draft")
    if s is None or ocrfix.by_status(db, "test") is not None:
        raise errors.fail(errors.ADMIN_FIX_STATE)
    if not ocrfix.compare(db, _live_version(db), s.version)["ok"]:
        raise errors.fail(errors.ADMIN_FIX_GATE)
    s.status = "test"
    s.test_at = ocrfix.now()
    record(db, admin, action="ocr_fix_test", target=f"v{s.version}", reason=body.reason, ok=True)
    db.commit()
    return _set_json(db, s, True) or {}


@router.post("/ocr-fix/test/cancel")
def cancel_test(body: ReasonIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """시험 판 거두기: 초안으로 되돌린다(시험 가구 폰은 다음 판 확인 때 전체 판으로)"""
    s = ocrfix.by_status(db, "test")
    if s is None or ocrfix.by_status(db, "draft") is not None:
        raise errors.fail(errors.ADMIN_FIX_STATE)
    s.status = "draft"
    s.test_at = None
    record(db, admin, action="ocr_fix_test_cancel", target=f"v{s.version}", reason=body.reason, ok=True)
    db.commit()
    return _set_json(db, s, True) or {}


@router.post("/ocr-fix/none/live")
def clear_live(body: ReasonIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """교정표 없음으로 복원(첫 판을 되돌릴 때)"""
    live = ocrfix.by_status(db, "live")
    if live is None:
        raise errors.fail(errors.ADMIN_FIX_STATE)
    live.status = "old"
    record(db, admin, action="ocr_fix_restore", target=f"v0 ← v{live.version}", reason=body.reason, ok=True)
    db.commit()
    return {"version": 0}


@router.post("/ocr-fix/{version}/live")
def make_live(
    version: int, body: ReasonIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    """전체 가구에 적용(시험 판) 또는 지난 판으로 복원(old 판). 지금 전체 판은 지난 판이 된다"""
    s = ocrfix.by_version(db, version)
    if s is None or s.status not in ("test", "old"):
        raise errors.fail(errors.ADMIN_FIX_STATE)
    restore = s.status == "old"
    live = ocrfix.by_status(db, "live")
    if live is not None:
        live.status = "old"
        db.flush()
    s.status = "live"
    s.live_at = ocrfix.now()
    record(
        db,
        admin,
        action="ocr_fix_restore" if restore else "ocr_fix_live",
        target=f"v{s.version}" + (f" ← v{live.version}" if live else ""),
        reason=body.reason,
        ok=True,
    )
    db.commit()
    return _set_json(db, s, True) or {}


class RetestIn(BaseModel):
    result: str = Field(pattern=r"^(pass|fail)$")
    note: str = Field(default="", max_length=200)
    reason: str = Field(min_length=1, max_length=500)


@router.post("/ocr-fix/{version}/retest")
def retest(version: int, body: RetestIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """같은 봉투 재시험 결과(실기기 · 시험 가구)를 적는다. 판정과 짧은 메모만(약 이름 · 사진은 적지 않는다)"""
    s = ocrfix.by_version(db, version)
    if s is None or s.status not in ("test", "live"):
        raise errors.fail(errors.ADMIN_FIX_STATE)
    s.retest_result = body.result
    s.retest_note = body.note.strip() or None
    s.retest_at = ocrfix.now()
    record(db, admin, action="ocr_fix_retest", target=f"v{s.version} {body.result}", reason=body.reason, ok=True)
    db.commit()
    return _set_json(db, s, True) or {}


class EvalIn(BaseModel):
    fix_version: int = Field(ge=0)
    dataset: str = Field(min_length=1, max_length=40)
    summary: dict


def _num(d: dict, k: str) -> float:
    v = d.get(k)
    if not isinstance(v, int | float) or isinstance(v, bool) or v < 0:
        raise errors.fail(errors.ADMIN_EVAL_BAD)
    return float(v)


@router.post("/ocr-eval")
def upload_eval(body: EvalIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """PC 채점기(score.mts)의 summary.json을 올린다. 숫자만 골라 담고 나머지는 버린다"""
    if body.fix_version and ocrfix.by_version(db, body.fix_version) is None:
        raise errors.fail(errors.ADMIN_TARGET_NOT_FOUND)
    sm = body.summary
    d = sm.get("dict")
    if not isinstance(d, dict):
        raise errors.fail(errors.ADMIN_EVAL_BAD)
    real_ok, real_wrong, fake_matched = _num(d, "realOk"), _num(d, "realWrong"), _num(d, "fakeMatched")
    sure = real_ok + real_wrong + fake_matched
    run = OcrEvalRun(
        fix_version=body.fix_version,
        dataset=body.dataset.strip(),
        photos=int(_num(sm, "photos")),
        ref_meds=int(_num(sm, "refMeds")),
        name_exact=_num(sm, "nameExact"),
        wrong_match=int(real_wrong + fake_matched),
        needs_check=int(_num(d, "realCheck") + _num(d, "fakeCheck")),
        sure_ok=round(100 * real_ok / sure, 1) if sure else None,
        fake_matched=int(fake_matched),
        uploaded_by=admin.id,
    )
    db.add(run)
    record(
        db,
        admin,
        action="ocr_eval_upload",
        target=f"v{body.fix_version} {run.dataset}"[:40],
        reason=f"채점 결과 올림 사진 {run.photos}장",
        ok=True,
    )
    db.commit()
    return ocrfix.run_json(run) or {}


def dict_counts(db: Session) -> list[dict]:
    """기기별 적용 결과: 받아 간 사전 판(ETag)마다 기기 수(풀린 폰 빼고)"""
    rows = db.execute(
        sa.select(Device.dict_etag, sa.func.count())
        .where(Device.revoked_at.is_(None), Device.dict_etag.is_not(None))
        .group_by(Device.dict_etag)
    ).all()
    return [{"etag": e, "devices": n} for e, n in sorted(rows, key=lambda r: -r[1])]
