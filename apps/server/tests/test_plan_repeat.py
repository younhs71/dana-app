"""B3 특수 주기 · 공휴일(데이터 사전 v4.1 · MN321a · MN7 CR-13)."""

import re
from datetime import date
from pathlib import Path
from types import SimpleNamespace

from dana.holidays import HOLIDAYS, day_off
from dana.plan import runs_on

ROOT = Path(__file__).resolve().parents[2]


def _s(kind, **kw):
    base = {"repeat_n": None, "repeat_weekdays": None, "repeat_day_from": None, "repeat_day_to": None}
    return SimpleNamespace(starts_date=date(2026, 12, 1), repeat_kind=kind, **{**base, **kw})


def test_runs_on_matches_phone_rules():
    assert runs_on(_s("every_n_days", repeat_n=2), date(2026, 12, 3))
    assert not runs_on(_s("every_n_days", repeat_n=2), date(2026, 12, 4))
    assert runs_on(_s("weekdays", repeat_weekdays=1 | 4), date(2026, 12, 7))
    assert not runs_on(_s("weekdays", repeat_weekdays=1 | 4), date(2026, 12, 8))
    assert runs_on(_s("every_n_weeks", repeat_n=2), date(2026, 12, 15))
    assert not runs_on(_s("every_n_weeks", repeat_n=2), date(2026, 12, 8))
    assert runs_on(_s("cycle_days", repeat_day_from=10, repeat_day_to=23), date(2026, 12, 10))
    assert not runs_on(_s("cycle_days", repeat_day_from=10, repeat_day_to=23), date(2026, 12, 9))
    assert runs_on(_s("cycle_days", repeat_n=28, repeat_day_from=1, repeat_day_to=21), date(2026, 12, 29))
    assert runs_on(_s("month_days", repeat_day_from=10, repeat_day_to=23), date(2027, 1, 23))
    assert not runs_on(_s("month_days", repeat_day_from=10, repeat_day_to=23), date(2027, 1, 24))
    assert runs_on(_s("daily"), date(2027, 1, 24))


def test_holidays_same_in_server_web_phone():
    assert day_off(date(2026, 12, 25)) and not day_off(date(2026, 12, 24)) and day_off(date(2026, 12, 26))
    web = (ROOT / "mobile/web/src/data/holidays.ts").read_text()
    kt = (ROOT / "mobile/android/app/src/main/java/com/yoonmaru/dana/dose/DosePlanner.kt").read_text()
    assert set(re.findall(r"'(\d{4}-\d\d-\d\d)'", web)) == HOLIDAYS
    ios = (ROOT / "mobile/ios/DanaKit/Sources/DanaKit/DosePlanner.swift").read_text()
    assert set(re.findall(r'"(\d{4}-\d\d-\d\d)"', kt)) == HOLIDAYS
    assert set(re.findall(r'"(\d{4}-\d\d-\d\d)"', ios)) == HOLIDAYS
