"""설정값 서버 전환 S0(아키텍처 P-6, 데이터 사전 v4.20 '설정 키 레지스트리', 희성님 12/20).

- GET /v1/app/version의 settings 블록: 줄이 없으면 기본값(= 지금까지 박혀 있던 값), 바꾸면 그 값, 범위 밖이면 기본값
- 예약(S4) 키는 보내지 않고 admin_setting에 줄이 있어도 무시
- 레지스트리(knobs.py) ↔ 데이터 사전 표 ↔ 앱 기본값(settings.ts)이 같은 키 · 기본값을 가진다
"""

import re
from pathlib import Path

from dana import knobs

ROOT = Path(__file__).resolve().parents[3]


def _put(client, key: str, value: str) -> None:
    from dana.db import session_factory
    from dana.models import AdminSetting

    with session_factory()() as db:
        row = db.get(AdminSetting, key)
        if row is None:
            db.add(AdminSetting(key=key, value=value))
        else:
            row.value = value
        db.commit()


def test_settings_block_defaults(client):
    s = client.get("/v1/app/version").json()["settings"]
    assert s["invite_link_days"] == 7
    assert s["invite_code_minutes"] == 10
    assert s["code_tries"] == 5
    assert s["transfer_hours"] == 24
    assert s["snooze_choices"] == [10, 20, 30, 60]
    # 예약(S4) 키는 앱에 가지 않는다
    for k in knobs.KNOBS.values():
        assert (k.key in s) is (not k.reserved)


def test_settings_follow_admin_value_and_fall_back(client):
    _put(client, "invite_link_days", "14")
    _put(client, "snooze_choices", "60,15,30")
    s = client.get("/v1/app/version").json()["settings"]
    assert s["invite_link_days"] == 14
    assert s["snooze_choices"] == [15, 30, 60]
    # 범위 밖 · 망가진 값 · 겹친 목록 · 항목 수 넘침은 기본값
    _put(client, "invite_link_days", "99")
    _put(client, "code_tries", "다섯")
    _put(client, "snooze_choices", "10,10")
    s = client.get("/v1/app/version").json()["settings"]
    assert s["invite_link_days"] == 7
    assert s["code_tries"] == 5
    assert s["snooze_choices"] == [10, 20, 30, 60]
    _put(client, "snooze_choices", "1,2,3,4,5,6,7")
    assert client.get("/v1/app/version").json()["settings"]["snooze_choices"] == [10, 20, 30, 60]


def test_reserved_key_ignored_even_if_row_exists(client):
    _put(client, "evening_hour", "21")
    assert "evening_hour" not in client.get("/v1/app/version").json()["settings"]
    assert knobs.value(None, "evening_hour") == 20
    from dana.db import session_factory

    with session_factory()() as db:
        assert knobs.value(db, "evening_hour") == 20


def test_server_reads_same_value_as_block(client):
    """서버 동작(초대 링크 유효)과 앱에 보내는 값이 같은 곳에서 나온다"""
    _put(client, "invite_link_days", "3")
    from dana import people
    from dana.db import session_factory

    with session_factory()() as db:
        assert people.link_days(db) == 3
    assert client.get("/v1/app/version").json()["settings"]["invite_link_days"] == 3


def test_value_and_choices_type_guard():
    import pytest

    with pytest.raises(TypeError):
        knobs.value(None, "snooze_choices")
    with pytest.raises(TypeError):
        knobs.choices(None, "invite_link_days")


def _dict_rows() -> dict[str, tuple[str, str]]:
    """데이터 사전 최신판 '설정 키 레지스트리' 표: 키 → (기본, 범위)"""
    files = sorted(
        (ROOT / "docs" / "model").glob("다나_데이터사전_v4.*.md"),
        key=lambda p: int(re.search(r"v4\.(\d+)\.md$", p.name).group(1)),  # type: ignore[union-attr]
    )
    text = files[-1].read_text(encoding="utf-8")
    sec = text.split("## 설정 키 레지스트리", 1)[1].split("\n## ", 1)[0]
    rows = {}
    for line in sec.splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) >= 5 and re.fullmatch(r"[a-z_]+", cells[0]) and cells[0] != "키":
            rows[cells[0]] = (cells[3], cells[4])
    return rows


def test_registry_matches_data_dictionary():
    rows = _dict_rows()
    live = {k.key: k for k in knobs.KNOBS.values() if not k.reserved}
    assert set(rows) == set(live)
    for key, (default, rng) in rows.items():
        k = live[key]
        want = ",".join(map(str, k.default)) if isinstance(k.default, tuple) else str(k.default)
        assert default == want, key
        lo, hi = re.search(r"(\d+)~(\d+)", rng).groups()  # type: ignore[union-attr]
        assert (int(lo), int(hi)) == (k.lo, k.hi), key
        if isinstance(k.default, tuple):  # 목록 키: '항목 1~180 · 2~6개'
            n = re.search(r"(\d+)~(\d+)개", rng)
            assert n and (int(n.group(1)), int(n.group(2))) == (k.n_lo, k.n_hi), key


def test_app_defaults_match_registry():
    """앱 settings.ts의 기본값(못 받았을 때)이 서버 레지스트리 기본값과 같다(어긋나면 받기 전 · 후 문구가 달라짐)"""
    ts = (ROOT / "apps" / "mobile" / "web" / "src" / "data" / "settings.ts").read_text(encoding="utf-8")
    block = ts.split("export const SETTING_DEFAULTS = {", 1)[1].split("} as const", 1)[0]
    app: dict[str, str] = {}
    for m in re.finditer(r"^\s*([a-z_]+):\s*(\[[\d,\s]+\]|\d+)", block, re.M):
        app[m.group(1)] = re.sub(r"[\[\]\s]", "", m.group(2))
    live = {k.key: k for k in knobs.KNOBS.values() if not k.reserved}
    assert set(app) == set(live)
    for key, k in live.items():
        want = ",".join(map(str, k.default)) if isinstance(k.default, tuple) else str(k.default)
        assert app[key] == want, key
