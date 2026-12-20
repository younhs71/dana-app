"""관리자 웹 '자동 처리 질문'(/support/auto, 설계안 v4.0 6절) · 웹 푸시 구독.

관리자 웹은 와이어프레임과 다르게 개선해도 된다(희성님 12/13 18:46) → 문의·결함 메뉴 안 화면 하나로 둔다.
"""

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import autofix, webpush
from ...access import bypass
from ...db import get_db
from .auth import Admin, current_admin, record

router = APIRouter(prefix="/auto", include_in_schema=False)


@router.get("/push-key")
def push_key(admin: Admin = Depends(current_admin)) -> dict:
    return {"public_key": webpush.public_key()}


class SubIn(BaseModel):
    endpoint: str = Field(min_length=10, max_length=600)


@router.post("/push-subscribe")
def push_subscribe(body: SubIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    autofix.subscribe(db, admin.id, body.endpoint)
    record(db, admin, action="push_subscribe", target=admin.alias, reason="관리자 웹 앱 알림 받기", ok=True)
    db.commit()
    return {"ok": True}


@router.post("/push-test")
def push_test(admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    sent = autofix.push_all(db)
    db.commit()
    return {"sent": sent}


@router.get("/questions")
def questions(admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    with bypass(db):
        items = autofix.questions(db)
    return {"items": items, "open": sum(1 for q in items if q["status"] == "open")}


class AnswerIn(BaseModel):
    choice: int = Field(ge=0, le=3)


@router.post("/questions/{qid}/answer")
def answer(qid: str, body: AnswerIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    with bypass(db):
        out = autofix.answer(db, qid, body.choice, admin.id)
    record(
        db,
        admin,
        action="auto_answer",
        target=out["ref_no"] or out["id"][:8],
        reason=f"자동 처리 답 {body.choice + 1}번",
        ok=True,
    )
    db.commit()
    return out
