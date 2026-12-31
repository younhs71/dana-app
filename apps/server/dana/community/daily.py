"""모임 정기 작업(SRV-COM-14 · 18): 5분마다 도는 tick이 행 보안 bypass 안에서 부른다.

스무 살이 되는 해의 또래 모임은 여기서 할 일이 없다: 나이대는 볼 때마다 태어난 해로 가른다(talk.aged_out).
"""

from sqlalchemy.orm import Session

from .. import knobs
from . import check, daily_card, guard, keeping, notify, posts, seats, signals, stage, talk


def tick(db: Session) -> dict:
    return {
        "cm_asked": daily_card.ask_today(db),
        "cm_lights_purged": daily_card.purge(db),
        "cm_messages_purged": talk.purge(db),
        "cm_posts_purged": posts.purge(db),
        "cm_left_swept": keeping.sweep(db),
        "cm_seats_freed": seats.free_idle(db),
        "cm_signals_purged": signals.purge(db, knobs.value(db, "cm_keep_days")),
        "cm_stage_changed": stage.tick(db),
        **guard.tick(db),
        "cm_checks_purged": check.purge(db),
        "cm_pushed": notify.tick(db),
    }
