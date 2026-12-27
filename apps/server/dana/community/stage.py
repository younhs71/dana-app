"""운영 단계(SRV-COM-20, FR-COM-028): 1 파일럿 / 2 열린 시범 / 3 정식.

단계마다 다른 설정값 아홉은 여기로만 읽는다: 운영팀이 따로 고친 값(admin_setting) → 지금 단계의 값(cm_stage_value)
→ 기본값(knobs, 1단계와 같음). 한도 0은 '제한 없음 · 끔'. 단계는 저절로 오르지 않는다(운영 한 장 CMAH에서 사람이 정함).
"""

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import knobs
from ..models import CmStageValue

KEYS = (
    "cm_join_days",
    "cm_new_days",
    "cm_profile_need",
    "cm_room_active_max",
    "cm_room_total_max",
    "cm_repeat_max",
    "cm_vote_member_days",
    "cm_vote_daily_max",
    "cm_peer_linked",
)


def now(db: Session) -> int:
    return knobs.value(db, "cm_stage")


def _of(db: Session, stage: int, key: str) -> int:
    raw = db.scalar(sa.select(CmStageValue.value).where(CmStageValue.stage == stage, CmStageValue.key == key))
    k = knobs.KNOBS[key]
    v = knobs.parse_int(k, raw)
    if v is not None:
        return v
    return knobs.value(None, key)


def value(db: Session, key: str) -> int:
    if key not in KEYS or knobs.is_set(db, key):
        return knobs.value(db, key)
    return _of(db, now(db), key)


def table(db: Session) -> dict[str, list[int]]:
    """{설정 키: [1단계, 2단계, 3단계]} — 관리자 웹이 단계마다 무엇이 바뀌는지 보인다"""
    return {key: [_of(db, n, key) for n in (1, 2, 3)] for key in KEYS}
