"""약 목록 찾기(MD1 · MD1b · 약 정보). 서버 DB(하루 한 번 배치)에서만 답한다. 검색어는 로그에 남기지 않는다."""

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session

from .. import drugs, errors, ocrfix, places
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


@router.get("/usage")
def usage(
    base: str = Query(min_length=1, max_length=60),
    _: Device = Depends(current_device),
    db: Session = Depends(get_db),
) -> dict:
    """처방 약 읽기 lookup: 함량 뗀 약 이름으로 시작하는 허가 품목 30건까지(용법용량 글 · 취소 상태 포함)"""
    return {"items": drugs.usage_candidates(db, base)}


@router.get("/dict")
def name_dict(request: Request, device: Device = Depends(current_device), db: Session = Depends(get_db)) -> Response:
    """OCR 이름 맞추기용 약 이름 사전(drug_item 전부, 만료·취하 포함). 폰이 주 1회 받아 폰 안에서 맞춘다.
    gzip JSON · ETag(제품 허가 마지막 바퀴 끝난 시각 + 교정표 판) · 같으면 304. 본문은 로그에 남기지 않는다.
    A5: 교정표(fix 칸)는 시험 가구 폰이면 시험 판, 아니면 전체 판. 받아 간 판은 기기에 적는다(기기별 적용 결과)"""
    fix = ocrfix.payload(db, ocrfix.for_device(db, device))
    place = places.stamp_for(db, str(device.person_id) if device.person_id else None)
    etag = drugs.dict_etag(db, fix, place)
    head = {"ETag": etag, "Cache-Control": "private, no-cache"}
    if device.dict_etag != etag:
        device.dict_etag = etag
        device.dict_at = ocrfix.now()
        db.commit()
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=head)
    return Response(
        content=drugs.dict_gz(db, etag, fix, place=place is not None),
        media_type="application/json",
        headers={**head, "Content-Encoding": "gzip", "Vary": "Accept-Encoding"},
    )


@router.get("/{item_seq}")
def info(item_seq: str, _: Device = Depends(current_device), db: Session = Depends(get_db)) -> dict:
    out = drugs.info(db, item_seq[:20])
    if out is None:
        raise errors.fail(errors.NOT_FOUND)
    return out
