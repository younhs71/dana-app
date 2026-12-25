"""아픈 곳 사진 (도메인: 몸 SYM, FR-SYE-006). 화면 S1 · C2 · R1. 동영상은 서버에 오지 않는다(폰에만)."""

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import knobs, symptom_photos
from ..access import Actor, current_actor
from ..db import get_db

router = APIRouter(prefix="/v1/symptom-photos", tags=["symptom-photos"])

UUID = r"^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$"
# base64는 바이트의 4/3. 설정 최대(symptom_photo_mb)보다 큰 본문은 읽기 전에 거른다
MAX_B64 = knobs.KNOBS["symptom_photo_mb"].hi * 1024 * 1024 * 4 // 3 + 8


class PhotoIn(BaseModel):
    id: str = Field(pattern=UUID)
    record_id: str = Field(pattern=UUID)
    data: str = Field(max_length=MAX_B64)  # JPEG base64(폰에서 줄이고 위치 정보를 뺀 것)


@router.post("", status_code=201)
def add(body: PhotoIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    p = symptom_photos.add(db, actor, body.id, body.record_id, body.data)
    out = {"id": str(p.id), "record_id": str(p.record_id)}
    db.commit()
    return out


@router.get("")
def listed(person_id: str, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    """이 사람의 사진 목록(어느 기록의 사진인지만). 사진은 하나씩 따로 받는다"""
    return {"items": symptom_photos.listed(db, actor, person_id)}


@router.get("/{photo_id}")
def read(photo_id: str, res: Response, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> dict:
    res.headers["Cache-Control"] = "no-store"
    return {"id": photo_id, "mime": "image/jpeg", "data": symptom_photos.read(db, actor, photo_id)}


@router.delete("/{photo_id}", status_code=204)
def remove(photo_id: str, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> None:
    symptom_photos.remove(db, actor, photo_id)
    db.commit()
