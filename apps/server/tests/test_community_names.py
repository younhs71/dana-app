"""병 이름 넣기의 서버(COM-2 가, 요구사항 v4.35 FR-COM-011 · 028, 시나리오 커뮤니티 v4.1).

병 이름과 코드는 지어낸 것만 쓴다. 스위치와 상관없이 가입 전 폰에서도 된다.
"""

from datetime import date

import pytest
import sqlalchemy as sa

from tests.test_admin_a0 import admin  # noqa: F401
from tests.test_community import CM, CSV, _adm, _ok, _run
from tests.test_people_sync import Phone

DAY = date(2026, 12, 1)
DISEASE = [{"code": "X00", "name": "가짜 병"}, {"code": "X01", "name": "가짜 병 둘째", "special_code": "V000"}]
RARE = [
    {"name": "드문 병", "name_en": "Rare one", "special_code": "V001"},
    {"name": "가짜 드문 병", "name_en": "Rare 2"},
]


def _refs() -> None:
    from dana.community import codes

    _run(lambda s: codes.replace(s, codes.DISEASE, DISEASE, DAY))
    _run(lambda s: codes.replace(s, codes.RARE, RARE, DAY))


def _asks() -> list[tuple]:
    from dana.models import CmNameAsk as N

    return sorted(_run(lambda s: s.execute(sa.select(N.name, N.hits, N.created_by, N.updated_by)).all()))


@pytest.mark.scenario("IT-COM-28")
def test_name_migration_adds_only(client):  # noqa: ANN001, ARG001
    """0070 → 0071: 있던 병 이름과 찾는 말이 그대로. 새 표에 줄이 있으면 내리지 않는다"""
    from alembic import command
    from alembic.config import Config

    from dana.community import conditions

    _run(lambda s: conditions.load(s, conditions.read_csv(CSV)))

    def shot() -> list:
        q = (
            "SELECT id, name, published, merged_into FROM cm_condition",
            "SELECT id, condition_id, alias, alias_key FROM cm_condition_alias",
        )
        return [sorted(map(str, _run(lambda s, x=x: s.execute(sa.text(x)).all()))) for x in q]

    before = shot()
    assert all(before)
    cfg = Config("alembic.ini")
    command.downgrade(cfg, "0070")
    assert shot() == before
    command.upgrade(cfg, "head")
    assert shot() == before
    seen = _run(lambda s: s.execute(sa.text("SELECT DISTINCT usage, grade FROM cm_condition")).all())
    assert [tuple(x) for x in seen] == [("pick", None)]
    _refs()
    with pytest.raises(RuntimeError, match="ref_disease"):
        command.downgrade(cfg, "0070")


@pytest.mark.scenario("FR-COM-011")
def test_phone_list_grade_usage_and_ages(client):  # noqa: ANN001
    from dana.community import codes, conditions

    text = "나이대,묶음,병 이름,찾는 말,넓은 말,등급,쓰임\n"
    text += "어른,[큰 묶음 1],[병 1],별명,넓은말,2,\n어른,[큰 묶음 1],[병 2],,넓은말,,찾기 전용\n"
    _run(lambda s: conditions.load(s, conditions.read_csv(text)))
    p = Phone(client)
    got = p.c.get(f"{CM}/conditions", headers=p.h).json()
    one, two = got["conditions"]
    assert (one["aliases"], one["broad"], one["grade"]) == (["별명"], ["넓은말"], 2)
    assert (two["broad"], two["grade"]) == (["넓은말"], None)
    assert got["ages"] == {"adult": 20, "elder": 65}
    assert got["groups"][0]["conditions"] == [one["id"]]  # 찾기 전용은 묶음 화면에 없다
    # 코드가 이어지면 첫째, 떼면 고른 등급으로
    _refs()
    _run(lambda s: codes.link(s, one["id"], codes.DISEASE, "X01"))
    changed = p.c.get(f"{CM}/conditions?version={got['version']}", headers=p.h).json()
    assert changed["same"] is False and changed["conditions"][0]["grade"] == 1
    _run(lambda s: codes.unlink(s, one["id"], codes.DISEASE, "X01"))
    assert p.c.get(f"{CM}/conditions", headers=p.h).json() == got
    with pytest.raises(conditions.BadCsvError):
        conditions.read_csv("나이대,묶음,병 이름,등급\n어른,가,나,4\n")


def test_reference_reload_keeps_links(client):  # noqa: ANN001, ARG001
    from dana.community import codes
    from dana.models import CmCondition

    _refs()
    assert _run(codes.add_search_names) == (2, 0)
    assert _run(codes.add_search_names) == (0, 0)
    assert set(_run(lambda s: s.execute(sa.select(CmCondition.name, CmCondition.usage)).tuples().all())) == {
        ("드문 병", "search"),
        ("가짜 드문 병", "search"),
    }
    assert len(_run(codes.firsts)) == 2
    # 다시 실어도 번호가 같고, 새 파일에 없는 코드는 알려 준다
    again = _run(lambda s: codes.replace(s, codes.RARE, [RARE[0], RARE[0], {"name": ""}], DAY))
    assert (again.rows, again.skipped, again.gone) == (1, 2, [codes.rare_code("Rare 2")])
    assert len(_run(codes.firsts)) == 1
    with pytest.raises(ValueError, match="실을 줄"):
        _run(lambda s: codes.replace(s, codes.RARE, [], DAY))


@pytest.mark.scenario("UT-OP7n-02")
def test_ask_name_leaves_no_person(client, caplog):  # noqa: ANN001
    from dana.community import conditions, names
    from dana.models import CmWord

    names._sent.clear()
    _run(lambda s: conditions.load(s, conditions.read_csv(CSV)))
    _run(lambda s: s.add(CmWord(kind="block", word="나쁜말", word_key="나쁜말")))
    a, b = Phone(client), Phone(client)
    gid = a.c.get(f"{CM}/conditions", headers=a.h).json()["groups"][0]["id"]

    def send(p: Phone, name: str, group: str | None = None) -> None:
        r = p.c.post(f"{CM}/names", json={"name": name, "cond_group_id": group}, headers=p.h)
        assert r.status_code == 204 and not r.content

    send(a, "[새 병 9]")
    send(b, " [새  병 9] ")  # 띄어쓰기만 다르면 같은 이름
    send(a, "[새 병 9]", gid)
    send(a, "나쁜말 병")  # 거르기에 걸리면 조용히 버린다
    send(a, "010-1234-5678")
    send(a, "[다른 병]", "00000000-0000-4000-8000-000000000000")  # 없어진 묶음이면 묶음 없이
    assert _asks() == [("[다른 병]", 1, None, None), ("[새 병 9]", 1, None, None), ("[새 병 9]", 2, None, None)]
    assert "새 병 9" not in caplog.text
    assert client.post(f"{CM}/names", json={"name": "[병]"}).status_code == 401


def test_ask_name_daily_limit(client):  # noqa: ANN001
    from dana.community import names

    names._sent.clear()
    p = Phone(client)
    for n in range(22):
        assert p.c.post(f"{CM}/names", json={"name": f"[이름 {n}]"}, headers=p.h).status_code == 204
    assert len(_asks()) == 20


@pytest.mark.scenario("UT-CMAC-01")
def test_admin_links_codes(admin):  # noqa: ANN001, F811
    c, _ = admin
    _refs()
    body = {"name": "가짜 병", "aliases": ["드문 병"], "broad": ["넓은말"], "grade": 3}
    row = _ok(_adm(c, "POST", "/conditions", body))["conditions"][0]
    assert (row["grade"], row["first_by_code"], row["codes"], row["broad"]) == (3, False, 0, ["넓은말"])
    path = f"/conditions/{row['id']}/codes"
    got = _ok(_adm(c, "GET", path))
    assert got["linked"] == [] and {x["name"] for x in got["candidates"][:2]} == {"가짜 병", "드문 병"}
    rare = next(x for x in got["candidates"] if x["name"] == "드문 병")
    on = {"source": "rare", "code": rare["code"], "on": True}
    got = _ok(_adm(c, "PUT", path, on))
    assert [x["name"] for x in got["linked"]] == ["드문 병"] and rare not in got["candidates"]
    assert got["lists"]["conditions"][0]["first_by_code"] is True and got["lists"]["conditions"][0]["codes"] == 1
    assert got["lists"]["refs"]["rare"] == {"rows": 2, "date": "2026-12-01"}
    assert _adm(c, "PUT", path, on | {"code": "없는코드"}).status_code == 404
    # 합치면 코드도 남는 병으로
    two = _ok(_adm(c, "POST", "/conditions", {"name": "[병 2]"}))["conditions"]
    into = next(x["id"] for x in two if x["name"] == "[병 2]")
    _ok(_adm(c, "POST", f"/conditions/{row['id']}/merge", {"into": into, "reason": "같은 병"}))
    assert [x["code"] for x in _ok(_adm(c, "GET", f"/conditions/{into}/codes"))["linked"]] == [rare["code"]]
    got = _ok(_adm(c, "PUT", f"/conditions/{into}/codes", on | {"on": False}))
    assert got["linked"] == []
    acts = _run(lambda s: s.execute(sa.text("SELECT action FROM admin_audit")).scalars().all())
    assert acts.count("cm_condition_code") == 2


@pytest.mark.scenario("UT-CMA3-02")
def test_admin_condition_new_fields(admin):  # noqa: ANN001, F811
    c, _ = admin
    body = {"name": "[병 1]", "aliases": ["가나", "다라"], "usage": "search", "official_url": "https://example.go.kr/a"}
    row = _ok(_adm(c, "POST", "/conditions", body))["conditions"][0]
    assert (row["usage"], row["official_url"]) == ("search", "https://example.go.kr/a")
    body |= {"aliases": ["가나"], "broad": ["다라"], "official_url": ""}
    row = _ok(_adm(c, "PUT", f"/conditions/{row['id']}", body))["conditions"][0]
    assert (row["aliases"], row["broad"], row["official_url"]) == (["가나"], ["다라"], "")
    assert _adm(c, "POST", "/conditions", body | {"name": "[병 2]", "official_url": "http://a"}).status_code == 422
    assert _adm(c, "POST", "/conditions", body | {"name": "[병 2]", "grade": 4}).status_code == 422
