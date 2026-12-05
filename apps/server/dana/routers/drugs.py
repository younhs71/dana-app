"""약 목록 찾기(MD1 · MD1b · 약 정보). 서버 DB(하루 한 번 배치)에서만 답한다. 검색어는 로그에 남기지 않는다."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from .. import drugs, errors
from ..db import get_db
from ..deps import current_device
from ..models import Device

router = APIRouter(prefix="/v1/drugs", tags=["drugs"])


@router.get("/search")
def search(
    q: str = Query(min_length=1, max_length=40),
    _: Device = Depends(current_device),
    db: Session = Depends(get_db),
) -> dict:
    """MD1 약 이름 자동완성(두 글자 이상 · 초성 · 띄어쓰기 무시, 10개)"""
    return {"items": drugs.search(db, q)}


@router.get("/identify")
def identify(
    mark: str = Query(default="", max_length=20),
    shape: str = Query(default="", max_length=20),
    color: list[str] = Query(default=[]),
    form: str = Query(default="", max_length=20),
    line: str = Query(default="", pattern=r"^(|-|\+|none)$"),
    _: Device = Depends(current_device),
    db: Session = Depends(get_db),
) -> dict:
    """MD1b 낱알식별(아는 것만). 결과는 약 확인을 돕는 참고 정보"""
    return {"items": drugs.identify(db, mark, shape, color[:3], form, line)}


@router.get("/{item_seq}")
def info(item_seq: str, _: Device = Depends(current_device), db: Session = Depends(get_db)) -> dict:
    out = drugs.info(db, item_seq[:20])
    if out is None:
        raise errors.fail(errors.NOT_FOUND)
    return out
