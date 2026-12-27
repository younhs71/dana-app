"""모임 정기 작업(SRV-COM-18): 5분마다 도는 tick이 행 보안 bypass 안에서 부른다."""

from sqlalchemy.orm import Session

from . import daily_card, posts, talk


def tick(db: Session) -> dict:
    return {
        "cm_asked": daily_card.ask_today(db),
        "cm_lights_purged": daily_card.purge(db),
        "cm_messages_purged": talk.purge(db),
        "cm_posts_purged": posts.purge(db),
    }
