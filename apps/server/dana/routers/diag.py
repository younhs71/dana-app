"""진단 조회 — CI(diag 워크플로)만 부르는 내부 주소. 비밀은 기존 DANA_INTERNAL_SECRET.

POST /internal/diag: 정해진 조회 하나(dana/diag.py)를 읽기 전용으로 돌려 가명 · 상태 · 때만 돌려준다.
저장소가 공개라 Actions 로그도 누구나 본다 → 워크플로가 부른 쪽 공개키로 암호화한 것만 로그에 남긴다.
"""

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import azure_health, diag
from ..access import bypass
from ..db import get_db
from ..deps import require_internal
from ..models import AdminAudit

router = APIRouter(prefix="/internal/diag", include_in_schema=False, dependencies=[Depends(require_internal)])


class DiagIn(BaseModel):
    query: Literal["families", "link", "sync", "dose", "notify", "chat", "ticket", "server", "shared", "azure"]
    target: str = Field(default="", max_length=40)
    days: int = Field(default=7, ge=1, le=90)
    reason: str = Field(min_length=2, max_length=100)


@router.post("")
def read(body: DiagIn, db: Session = Depends(get_db)) -> dict:
    # 누가 무엇을 봤는지 먼저 남긴다(admin_id 비움 = 자동). 남기지 못하면 조회도 하지 않는다
    target = f"{body.query} {body.target}".strip()
    db.add(AdminAudit(action="diag_read", target=target, reason=body.reason, result="ok"))
    db.commit()
    if body.query == "azure":  # DB가 아니라 Azure가 모은 숫자 · 상태 · 재시작 이유
        return azure_health.read(body.target, body.days)
    diag.read_only(db)
    try:
        with bypass(db):
            return diag.run(db, body.query, body.target, body.days)
    finally:
        db.rollback()
