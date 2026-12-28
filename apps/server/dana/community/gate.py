"""모임 여닫기(SRV-COM-01, FR-COM-003): 스위치가 꺼져 있으면 시험 가구만 통과한다."""

from fastapi import Depends
from sqlalchemy.orm import Session

from .. import errors, knobs, ocrfix
from ..access import Actor, current_actor
from ..db import get_db
from ..models import Device

# 켤 때 확인과 까닭이 있어야 하는 스위치(관리자 CMA8)
SWITCHES = ("cm_open", "cm_all_open", "cm_autocheck", "cm_peer")
# 이 가운데 법률 검토를 마치기 전에도 켤 수 있는 것(희성님 12/28 09:34). 감사 기록에 검토를 마쳤다고 적지 않는다
BEFORE_LEGAL = ("cm_open", "cm_all_open")


def is_open(db: Session, device_id: str) -> bool:
    return bool(knobs.value(db, "cm_open")) or ocrfix.is_test_device(db, db.get(Device, device_id))


def community_actor(actor: Actor = Depends(current_actor), db: Session = Depends(get_db)) -> Actor:
    """모임 주소(병 목록 빼고)가 모두 거치는 문. 아이 폰에는 시험 가구라도 모임이 없다"""
    if actor.is_child_phone or not is_open(db, actor.device_id):
        raise errors.fail(errors.CM_CLOSED)
    return actor
