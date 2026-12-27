"""D-1226-49: 연결 전 회차 · 약 넣기 전 회차는 알리지 않고, 정말 놓친 약은 알린다."""

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import sqlalchemy as sa

from tests.test_people_sync import add_med_and_schedule, backdate, consent_all

SEOUL = ZoneInfo("Asia/Seoul")
EIGHT = datetime.combine(date.today(), datetime.min.time().replace(hour=8), SEOUL)


def _set(table: str, column: str, at: datetime) -> None:
    from dana import db as dbm
    from dana.access import bypass
    from dana.schema import TABLES

    with dbm.session_factory()() as s, bypass(s):
        s.execute(sa.update(TABLES[table]).values({column: at.astimezone(UTC)}))
        s.commit()


def _missed(at: datetime) -> int:
    from dana import alerts
    from dana import db as dbm

    with dbm.session_factory()() as s:
        return alerts.tick(s, at)["no_record"]


def _family_with_med(family):  # noqa: ANN001, ANN202
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    add_med_and_schedule(mom, kid)
    backdate()


def test_no_alert_for_dose_overdue_before_link(family):  # noqa: ANN001
    _family_with_med(family)
    _set("care_link", "updated_at", EIGHT + timedelta(hours=4, minutes=37))  # 12:37에 연결
    assert _missed(EIGHT + timedelta(hours=4, minutes=40)) == 0


def test_alert_when_overdue_after_link(family):  # noqa: ANN001
    _family_with_med(family)
    _set("care_link", "updated_at", EIGHT + timedelta(minutes=10))  # 알릴 때(8:30) 전에 연결
    assert _missed(EIGHT + timedelta(minutes=31)) == 1


def test_no_alert_for_dose_before_med_was_added(family):  # noqa: ANN001
    _family_with_med(family)
    _set("dose_schedule", "created_at", EIGHT + timedelta(hours=1))  # 9:00에 약을 넣음
    assert _missed(EIGHT + timedelta(hours=2)) == 0
