"""자주 묻는 질문 쓰기 · 게시 · 판(SRV-ADM-08, 관리자 와이어프레임 v4.2 N7-2, 옛 /admin 이관 + A4 제안 5).

- 고치기는 초안(draft_*)에만 쓴다. 앱은 게시된 질문 · 답만 받으므로, 고치는 동안에도 앱에는 앞 판이 그대로 보인다.
- 게시: 초안 → 게시 칸, 판 +1, updated_at을 새로 해 앱이 다음 실행 때 받는다(FR-COM-006). 내리기: 앱에서 숨김.
- 분류 · 순서는 저장 때 바로 바뀌지만 앱에는 다음 게시(또는 내리기) 때 함께 간다.
- '안 됐어요'가 30%를 넘으면(5명 이상 눌렀을 때) 주황 표시(N7-2 '반영').
- 내보내기 · 가져오기(JSON)는 옛 /admin의 백업 기능 그대로. 가져오기는 초안으로만 들어온다.
"""

from datetime import UTC, datetime

import sqlalchemy as sa
from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import errors, support
from ...db import get_db
from ...models import FaqFeedback, FaqItem
from ...rows import to_json
from .auth import Admin, current_admin, record

router = APIRouter(prefix="/faq", include_in_schema=False)

ID = r"^[a-z0-9-]{2,40}$"
WARN_RATIO = 0.3
WARN_MIN = 5


def _votes(db: Session) -> dict[str, tuple[int, int]]:
    out: dict[str, tuple[int, int]] = {}
    for fid, helpful, n in db.execute(
        sa.select(FaqFeedback.faq_id, FaqFeedback.helpful, sa.func.count()).group_by(
            FaqFeedback.faq_id, FaqFeedback.helpful
        )
    ):
        up, down = out.get(fid, (0, 0))
        out[fid] = (up + n, down) if helpful else (up, down + n)
    return out


def _row(f: FaqItem, votes: dict[str, tuple[int, int]]) -> dict:
    up, down = votes.get(f.id, (0, 0))
    n = up + down
    return {
        "id": f.id,
        "category": f.category,
        "order": f.ord,
        "question": f.question,
        "answer": f.answer,
        "published": bool(f.published),
        "version": f.version,
        "draft": f.draft_question is not None or f.draft_answer is not None,
        "draft_question": f.draft_question,
        "draft_answer": f.draft_answer,
        "helpful": up,
        "not_helpful": down,
        "warn": n >= WARN_MIN and down / n > WARN_RATIO,
        "updated_at": to_json("timestamptz", f.updated_at),
    }


def _get(db: Session, fid: str) -> FaqItem:
    f = db.get(FaqItem, fid)
    if f is None:
        raise errors.fail(errors.NOT_FOUND)
    return f


@router.get("")
def faq_list(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    votes = _votes(db)
    items = db.scalars(sa.select(FaqItem).order_by(FaqItem.ord, FaqItem.category, FaqItem.id))
    return {"items": [_row(f, votes) for f in items], "categories": {c: support.CAT_WORD[c] for c in support.FAQ_CATS}}


class FaqIn(BaseModel):
    id: str = Field(pattern=ID)
    category: str
    order: int = Field(default=0, ge=0, le=999)
    question: str = Field(min_length=1, max_length=200)
    answer: str = Field(min_length=1, max_length=2000)


def _save_draft(db: Session, body: FaqIn) -> FaqItem:
    if body.category not in support.FAQ_CATS:
        raise errors.fail(errors.INVALID_REQUEST)
    f = db.get(FaqItem, body.id)
    if f is None:  # 새 질문: 게시 전(앱에 안 보임). 게시 칸은 비울 수 없어 초안과 같은 글로 둔다
        f = FaqItem(
            id=body.id,
            question=body.question.strip(),
            answer=body.answer.strip(),
            published=False,
            version=0,
            updated_at=datetime.now(UTC),
        )
        db.add(f)
    f.category = body.category
    f.ord = body.order
    f.draft_question = body.question.strip()
    f.draft_answer = body.answer.strip()
    return f


@router.post("")
def faq_save(body: FaqIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    f = _save_draft(db, body)
    db.flush()
    record(db, admin, action="faq_save", target=f.id, reason=f"초안 저장 {f.id}", ok=True)
    db.commit()
    return _row(f, _votes(db))


@router.post("/{fid}/publish")
def faq_publish(fid: str, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    f = _get(db, fid)
    if f.draft_question is not None:
        f.question = f.draft_question
    if f.draft_answer is not None:
        f.answer = f.draft_answer
    f.draft_question = f.draft_answer = None
    f.published = True
    f.version = (f.version or 0) + 1
    f.updated_at = datetime.now(UTC)
    record(db, admin, action="faq_publish", target=f.id, reason=f"게시 판 {f.version} {f.id}", ok=True)
    db.commit()
    return _row(f, _votes(db))


@router.post("/{fid}/unpublish")
def faq_unpublish(fid: str, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    f = _get(db, fid)
    f.published = False
    f.updated_at = datetime.now(UTC)
    record(db, admin, action="faq_unpublish", target=f.id, reason=f"내리기 {f.id}", ok=True)
    db.commit()
    return _row(f, _votes(db))


@router.get("/export")
def faq_export(admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> JSONResponse:
    """게시된 글 기준 백업(옛 /admin/faq/export와 같은 모양 + version)"""
    out = [
        {
            "id": f.id,
            "category": f.category,
            "question": f.question,
            "answer": f.answer,
            "order": f.ord,
            "published": bool(f.published),
            "version": f.version,
        }
        for f in db.scalars(sa.select(FaqItem).order_by(FaqItem.category, FaqItem.ord))
    ]
    record(db, admin, action="faq_export", target=str(len(out)), reason="자주 묻는 질문 내보내기", ok=True)
    db.commit()
    return JSONResponse(out, headers={"Content-Disposition": 'attachment; filename="dana_faq.json"'})


@router.post("/import")
def faq_import(items: list[dict], admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """가져오기는 초안으로만(게시는 한 줄씩 사람이 확인 뒤)"""
    if len(items) > 200:
        raise errors.fail(errors.INVALID_REQUEST)
    try:
        bodies = [
            FaqIn(
                id=str(x["id"]).strip(),
                category=str(x["category"]),
                order=int(x.get("order") or 0),
                question=str(x["question"]),
                answer=str(x["answer"]),
            )
            for x in items
        ]
    except (KeyError, ValueError, TypeError):
        raise errors.fail(errors.INVALID_REQUEST) from None
    for b in bodies:
        _save_draft(db, b)
    record(db, admin, action="faq_import", target=str(len(bodies)), reason=f"가져오기 {len(bodies)}건(초안)", ok=True)
    db.commit()
    return {"imported": len(bodies)}
