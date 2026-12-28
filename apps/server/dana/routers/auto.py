"""오류 신고 자동 처리 — CI만 부르는 내부 주소(설계안 v4.0 6 · 7절). 비밀은 기존 DANA_INTERNAL_SECRET.

- POST /internal/auto/fixed: 배포 뒤 PR 본문의 `Fixes-Report:` 번호들을 처리 완료로(수정 내용 · PR · 판).
- POST /internal/auto/questions: 자동 실행이 묻는 것을 올리고 관리자 웹 앱으로 푸시.
- GET · POST /internal/auto/community: 모임 자동 점검(닫아 둠, community/check.py).
글에는 번호 · 화면 ID · 선택지 이름만 온다(공개 저장소 Actions를 지나므로 신고 글 · 약 이름 없음).
"""

import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy.orm import Session

from .. import autofix
from ..access import bypass
from ..community import check, signals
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


# ── 모임 자동 점검(닫아 둠) ─────────────────────────────────────


def _checking(db: Session = Depends(get_db)) -> None:
    """법률 검토를 마치고 cm_autocheck를 켜기 전에는 없는 주소와 같다"""
    if not check.is_on(db):
        raise HTTPException(status_code=404)


@router.get("/community", dependencies=[Depends(_checking)])
def community_due(db: Session = Depends(get_db)) -> dict:
    with bypass(db):
        out = check.due(db)
    return {"rooms": out}


class WorryIn(BaseModel):
    id: uuid.UUID
    reason: str = Field(min_length=1, max_length=40)


class CheckIn(BaseModel):
    room_id: uuid.UUID
    from_at: AwareDatetime
    to_at: AwareDatetime
    summary: str = Field(min_length=1, max_length=check.SUMMARY_MAX)
    worry: list[WorryIn] = Field(default=[], max_length=50)


@router.post("/community", dependencies=[Depends(_checking)])
def community_report(body: CheckIn, db: Session = Depends(get_db)) -> dict:
    with bypass(db):
        worry = [{"id": str(x.id), "reason": x.reason} for x in body.worry]
        c = check.report(db, str(body.room_id), body.from_at, body.to_at, body.summary, worry)
        if c is None:
            raise HTTPException(status_code=404)
        out = {"id": c.id, "worry": len(c.worry)}
    db.commit()
    signals.flush_alerts(db)
    return out
