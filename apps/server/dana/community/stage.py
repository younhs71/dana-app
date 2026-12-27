"""운영 단계(SRV-COM-20, FR-COM-028): 1 파일럿 / 2 열린 시범 / 3 정식.

단계마다 다른 설정값 아홉은 여기로만 읽는다: 운영팀이 따로 고친 값(admin_setting) → 지금 단계의 값(cm_stage_value)
→ 기본값(knobs, 1단계와 같음). 한도 0은 '제한 없음 · 끔'. 단계는 저절로 오르지 않는다(운영 한 장 CMAH에서 사람이 정함).
"""

from datetime import timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import errors, knobs, rows
from ..models import AdminSetting, CmStageChange, CmStageValue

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


# ── 단계 바꾸기(CMAH) ────────────────────────────────────────────


def pending(db: Session) -> CmStageChange | None:
    """예약해 둔 올리기. 한 번에 하나만"""
    q = sa.select(CmStageChange).where(CmStageChange.applied_at.is_(None), CmStageChange.cancelled_at.is_(None))
    return db.scalar(q.order_by(CmStageChange.apply_at).limit(1))


def _apply(db: Session, c: CmStageChange) -> None:
    """단계를 바꾸고, 따로 고쳐 둔 값은 지워 그 단계의 값으로"""
    db.execute(sa.delete(AdminSetting).where(AdminSetting.key.in_(KEYS)))
    row = db.get(AdminSetting, "cm_stage")
    if row is None:
        db.add(AdminSetting(key="cm_stage", value=str(c.to_stage), updated_by=c.created_by, updated_at=rows.now()))
    else:
        row.value, row.updated_by, row.updated_at = str(c.to_stage), c.created_by, rows.now()
    c.applied_at = rows.now()
    db.flush()


def change(db: Session, to: int, reason: str) -> CmStageChange:
    """올리기는 며칠(cm_stage_notice_days) 뒤로 예약하고, 내리기는 바로"""
    here = now(db)
    old = pending(db)
    up = to > here
    if to == here or not 1 <= to <= 3 or (up and old is not None):
        raise errors.fail(errors.ADMIN_CM_BAD)
    if old is not None:  # 내리면 예약해 둔 올리기는 거둔다
        old.cancelled_at = rows.now()
    at = rows.now() + timedelta(days=knobs.value(db, "cm_stage_notice_days") if up else 0)
    c = CmStageChange(from_stage=here, to_stage=to, reason=reason, apply_at=at)
    db.add(c)
    db.flush()
    if not up:
        _apply(db, c)
    return c


def cancel(db: Session) -> CmStageChange:
    c = pending(db)
    if c is None:
        raise errors.fail(errors.NOT_FOUND)
    c.cancelled_at = rows.now()
    db.flush()
    return c


def tick(db: Session) -> int:
    c = pending(db)
    if c is None or rows._aware(c.apply_at) > rows.now():
        return 0
    _apply(db, c)
    return 1


# 바뀌는 것을 모임 사람들에게 알리는 말. 0은 '제한 없음'
_SAID = {
    "cm_join_days": ("가입하고 {n}일이 지나면 새로 들어올 수 있어요", "가입하면 바로 들어올 수 있어요"),
    "cm_new_days": (
        "새로 온 분은 처음 {n}일 동안 하루에 보내는 말 수가 정해져요",
        "새로 온 분의 말 수를 정하지 않아요",
    ),
    "cm_room_active_max": ("한 대화방에서 요즘 이야기하는 분은 {n}명까지예요", "한 대화방의 사람 수를 정하지 않아요"),
    "cm_repeat_max": ("같은 말은 하루에 {n}번까지 보낼 수 있어요", "같은 말을 되풀이해 보내도 막지 않아요"),
    "cm_vote_member_days": (
        "들어온 지 {n}일이 지나면 내보내기를 추천할 수 있어요",
        "누구나 내보내기를 추천할 수 있어요",
    ),
    "cm_vote_daily_max": ("내보내기 추천은 하루에 {n}번까지예요", "내보내기 추천 수를 정하지 않아요"),
}


def said(db: Session, c: CmStageChange) -> list[str]:
    values = table(db)
    out = []
    for key, (some, none) in _SAID.items():
        n = values[key][c.to_stage - 1]
        if value(db, key) != n:
            out.append(some.format(n=n) if n else none)
    return out
