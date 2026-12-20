"""오류 신고 자동 처리 — CI만 부르는 내부 주소(설계안 v4.0 6 · 7절). 비밀은 기존 DANA_INTERNAL_SECRET.

- POST /internal/auto/fixed: 배포 뒤 PR 본문의 `Fixes-Report:` 번호들을 처리 완료로(수정 내용 · PR · 판).
- POST /internal/auto/questions: 자동 실행이 묻는 것을 올리고 관리자 웹 앱으로 푸시.
글에는 번호 · 화면 ID · 선택지 이름만 온다(공개 저장소 Actions를 지나므로 신고 글 · 약 이름 없음).
"""

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import autofix
from ..access import bypass
from ..db import get_db
from ..deps import require_internal

router = APIRouter(prefix="/internal/auto", include_in_schema=False, dependencies=[Depends(require_internal)])


class FixedIn(BaseModel):
    refs: list[str] = Field(min_length=1, max_length=20)
    summary: str = Field(min_length=1, max_length=200)
    pr_no: int | None = Field(default=None, ge=1)
    deploy_ver: str | None = Field(default=None, max_length=40)


@router.post("/fixed")
def fixed(body: FixedIn, db: Session = Depends(get_db)) -> dict:
    with bypass(db):
        out = autofix.record_fixed(db, body.refs, body.summary, body.pr_no, body.deploy_ver)
    db.commit()
    return out


class AskIn(BaseModel):
    qkey: str = Field(min_length=1, max_length=40)
    ref_no: str | None = Field(default=None, max_length=16)
    title: str = Field(min_length=1, max_length=120)
    detail: str | None = Field(default=None, max_length=400)
    options: list[str] = Field(min_length=2, max_length=4)
    recommended: int = 0


@router.post("/questions")
def questions(body: AskIn, db: Session = Depends(get_db)) -> dict:
    with bypass(db):
        out = autofix.ask(db, body.qkey, body.ref_no, body.title, body.detail, body.options, body.recommended)
    db.commit()
    return out
