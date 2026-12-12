"""파일럿 지표 이벤트(FR-PLT-002, B5-9). 이름·약 이름·증상 내용은 받지 않고, 허용한 값만 남긴다.

- person_added: 관계(relation)만
- scenario_answered: 시나리오 번호(code)·답 종류(answer: 버튼 순서 0~4)
- first_list_opened: 처음 안내(C7a)를 본 뒤 처음 누른 탭(tab)
기기는 달마다 바뀌는 HMAC으로만 남기고(같은 달 안의 반복만 셀 수 있게), 시각은 시 단위로 내린다.
"""

import hashlib
import hmac
import uuid
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import current_device
from ..models import Device
from ..schema import TABLES

router = APIRouter(prefix="/v1", tags=["metrics"])

ALLOWED = {
    "person_added": {"relation": {"self", "child", "parent", "spouse", "other"}},
    "scenario_answered": {"code": {f"SC{n:02d}" for n in range(1, 30)}, "answer": {str(i) for i in range(5)}},
    "first_list_opened": {"tab": {"C7", "H1", "M6", "X2", "X1"}},
    # 홈 배너(B6): 어느 배너인지(banner 줄 id)만. 사람 · 건강 정보는 없다
    "banner_view": {},
    "banner_tap": {},
    "banner_close": {"days": {"0", "7"}},
}
_FREE = {"banner_view": "banner", "banner_tap": "banner", "banner_close": "banner"}


class MetricIn(BaseModel):
    name: Literal["person_added", "scenario_answered", "first_list_opened", "banner_view", "banner_tap", "banner_close"]
    props: dict[str, str] = Field(default_factory=dict)


def device_hash(device_id: str, now: datetime) -> bytes:
    key = f"{settings().internal_secret or 'dana'}:{now:%Y-%m}".encode()
    return hmac.new(key, device_id.encode(), hashlib.sha256).digest()


@router.post("/metrics", status_code=204)
def add_metric(body: MetricIn, device: Device = Depends(current_device), db: Session = Depends(get_db)) -> None:
    now = datetime.now(UTC)
    keep = ALLOWED[body.name]
    props = {k: v for k, v in body.props.items() if k in keep and v in keep[k]}
    if (
        (key := _FREE.get(body.name))
        and (bid := body.props.get(key, ""))
        and len(bid) <= 40
        and bid.replace("-", "").isalnum()
    ):
        props[key] = bid
    db.execute(
        TABLES["metric_event"]
        .insert()
        .values(
            id=str(uuid.uuid4()),
            name=body.name,
            at=now.replace(minute=0, second=0, microsecond=0),
            device_hash=device_hash(str(device.id), now),
            props=props,
        )
    )
    db.commit()
