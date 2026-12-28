"""아픈 곳 고르기 서버(명세 v4.110 · FR-SYT-001~008). 약 이름 · 병 이름은 지어낸 것만."""

import gzip
import importlib.util
import json
from pathlib import Path

import pytest
import sqlalchemy as sa

from dana import place_text, places
from tests.test_admin_a0 import HOST, admin, token  # noqa: F401
from tests.test_community import _db, _run
from tests.test_drugs import ITEMS, fake
from tests.test_people_sync import Phone

M = place_text.build((w.code, w.doc) for w in places.FIRST_WORDS)
DOC = (
    '<DOC title="주의"><SECTION title=""><ARTICLE title="1. 다음 환자에는 투여하지 말 것">'
    "<PARAGRAPH><![CDATA[경련이 있는 환자]]></PARAGRAPH></ARTICLE>"
    '<ARTICLE title="4. 이상반응"><PARAGRAPH><![CDATA[1) 소화기계 : 자주 구역, 설사, 때때로 변비, 드물게 구토]]>'
    "</PARAGRAPH>"
    "<PARAGRAPH><![CDATA[2) 기타 : 혈관부종, 권태감]]></PARAGRAPH></ARTICLE>"
    '<ARTICLE title="1) 시판 후"><PARAGRAPH><![CDATA[흔하게]]></PARAGRAPH>'
    "<PARAGRAPH><![CDATA[두통]]></PARAGRAPH></ARTICLE>"
    '<ARTICLE title="5. 일반적 주의"><PARAGRAPH><![CDATA[가려움이 있으면]]></PARAGRAPH></ARTICLE></SECTION></DOC>'
)


@pytest.mark.scenario("UT-SV-SYT-01")
def test_reads_only_side_effect_part():
    """이상반응 부분에서만, 흔함은 바로 앞의 빈도 말로"""
    got = dict(M.read(place_text.side_effects(DOC)))
    assert got == {"nausea": 1, "diarrhea": 1, "constipation": 0, "vomit": 0, "tired": 0, "head": 1}


@pytest.mark.scenario("UT-SV-SYT-02")
@pytest.mark.parametrize(
    ("text", "want"),
    [
        ("두통(흔하지 않게)", {"head": 0}),
        ("매우 흔하게(≥1/10): 두통, 피로", {"head": 1, "tired": 1}),
        ("1% 미만: 두통", {"head": 0}),
        ("1% 이상: 구강 건조", {"dry_mouth": 1}),
        ("복용 전 상의", {}),
        ("불안정협심증", {}),
        ("두통은 보고되지 않았다", {}),
        ("발진, 두드러기", {"skin": 0}),
    ],
)
def test_frequency_words(text, want):  # noqa: ANN001
    assert dict(M.read(text)) == want


def test_no_title_falls_back_to_line():
    text = "3. 부작용\n발진\n4. 상호작용\n두통"
    assert dict(M.read(place_text.side_effects(text))) == {"skin": 0}
    assert place_text.side_effects("이 약은 두통에 씁니다") is None
    assert place_text.side_effects(None) is None


def test_first_words_are_sane():
    """기본 셋 · 채우는 넷은 지금 여덟 개 안에 있고, 마음 · 급한 말은 기본이 아니다. 말이 겹치지 않는다"""
    from dana.people import PLACE_DEFAULTS

    now = {n for n, _ in PLACE_DEFAULTS} - {"그 밖"}
    ws = places.FIRST_WORDS
    assert {w.name for w in ws if w.base or w.fill} == now
    assert [w.name for w in sorted((w for w in ws if w.base), key=lambda w: w.base or 0)] == ["머리", "배", "열"]
    assert not [w for w in ws if w.hold and (w.base or w.fill)]
    assert len({w.name for w in ws}) == len({w.code for w in ws}) == len(ws)
    docs = [d.replace(" ", "") for w in ws for d in w.doc]
    assert len(docs) == len(set(docs))


def test_said_words_find_what_people_type():
    """D-1226-83: '저림'만이 아니라 '저려'처럼 말하는 대로 적어도 걸리는 비슷한 말. 관리자 웹의 길이 · 개수 안"""
    rows = {w.code: places.first_row(w, i)["find_words"] for i, w in enumerate(places.FIRST_WORDS)}
    assert set(places.SAID) <= set(rows)
    assert {"저려"} <= set(rows["numb_hand"]) and "어지러워" in rows["dizzy"] and "쑤셔" in rows["muscle"]
    for words in rows.values():
        assert len(words) == len(set(words)) <= 30 and max(map(len, words)) <= 20


def test_said_migration_only_adds(client):  # noqa: ANN001
    """있는 서버: 없는 말만 뒤에 붙고 운영자가 고친 말은 남는다. 두 번 돌려도 같다"""
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    from dana.models import PlaceWord

    path = Path(__file__).parents[1] / "alembic/versions/0081_place_said.py"
    spec = importlib.util.spec_from_file_location("m0081", path)
    assert spec and spec.loader
    up = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(up)
    with _db() as s:
        s.get_one(PlaceWord, "numb_hand").find_words = ["손끝", "운영자 말", "저려"]
        s.flush()
        for _ in range(2):
            with Operations.context(MigrationContext.configure(s.connection())):
                up.upgrade()
        s.expire_all()
        got = s.get_one(PlaceWord, "numb_hand").find_words
        assert got[:3] == ["손끝", "운영자 말", "저려"]
        assert len(got) == len(set(got)) == 2 + len(places.SAID["numb_hand"])


USAGE = [
    {"ITEM_SEQ": "100", "ITEM_NAME": "약에이정 500밀리그램", "UD_DOC_DATA": "1일 1회", "NB_DOC_DATA": DOC},
    {"ITEM_SEQ": "101", "ITEM_NAME": "약에이정 250밀리그램", "UD_DOC_DATA": "1일 1회", "NB_DOC_DATA": DOC},
    {"ITEM_SEQ": "104", "ITEM_NAME": "비타민비정", "UD_DOC_DATA": "1일 1회"},
    {"ITEM_SEQ": "102", "ITEM_NAME": "다른약에이시럽", "NB_DOC_DATA": '<ARTICLE title="4. 이상반응">없음</ARTICLE>'},
]
EASY = [{"itemSeq": "104", "itemName": "비타민비정", "seQesitm": "<p>가려움, 졸음</p>"}]


def _sync() -> None:
    from dana import drugs

    with _db() as s:
        f = fake({"item": ITEMS, "easy": EASY, "usage": USAGE}, per=100)
        drugs.step(s, fetch=f, budget_s=60)


@pytest.mark.scenario("UT-SV-SYT-03")
def test_batch_fills_words_not_text(client):  # noqa: ANN001
    from dana.models import DrugItem, DrugUsage

    _sync()
    with _db() as s:
        got = dict(s.execute(sa.select(DrugItem.item_seq, DrugItem.place_words)).tuples().all())
        assert got["100"] == got["101"] and ["nausea", 1] in got["100"]
        assert got["104"] == [["sleepy", 0], ["itch", 0]]  # 주의사항 글이 없으면 e약은요
        assert got["102"] == [] and got["103"] is None  # 읽었지만 없음 · 아직 안 읽음
        assert "구역" not in "".join(u.ud_text or "" for u in s.scalars(sa.select(DrugUsage)))


def _dict(p: Phone) -> dict:
    r = p.c.get("/v1/drugs/dict", headers=p.h)
    assert r.status_code == 200
    raw = r.content
    return json.loads(gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw)


def _switch(on: bool) -> None:
    from dana import support

    with _db() as s:
        support.set_switches(s, {"place_pick": on})
        s.commit()


@pytest.mark.scenario("UT-SV-SYT-04")
def test_dict_unchanged_until_switch_on(client):  # noqa: ANN001
    """꺼져 있으면 사전도 판(ETag)도 예전 그대로"""
    _sync()
    p = Phone(client)
    off = client.get("/v1/app/version", headers=p.h).json()
    assert off["switches"]["place_pick"] is False and ".p" not in off["drug_dict"]
    assert "places" not in _dict(p)
    _switch(True)
    on = client.get("/v1/app/version", headers=p.h).json()
    assert on["switches"]["place_pick"] is True and ".p" in on["drug_dict"]
    body = _dict(p)
    pl = body["places"]
    assert len(pl["of"]) == len(body["items"])
    at = [r[0] for r in body["items"]]
    codes = [w[0] for w in pl["words"]]
    assert pl["of"][at.index("100")] == pl["of"][at.index("101")]  # 같은 묶음은 한 번만
    pack = pl["sets"][pl["of"][at.index("100")]]
    assert codes.index("nausea") * 2 + 1 in pack
    assert pl["of"][at.index("102")] == -1


@pytest.mark.scenario("UT-SV-SYT-05")
def test_conditions_payload_and_merge(client):  # noqa: ANN001
    from dana.community import conditions
    from dana.models import CmCondition, CmConditionAlias, CmConditionGroup, PlaceWordCondition

    csv_text = (
        "나이대,구분,묶음,병 이름,찾는 말\n아이,아픈 곳,[묶음 1],[병 1],별명 하나\n"
        "어른,아픈 곳,[묶음 1],[병 1],\n어른,아픈 곳,[묶음 2],[병 2],\n"
    )
    links = (
        "대상,나이대,이름,말,비율,출처,출처 설명\n"
        "병,,[병 1],가려움,51,https://example.org/a,\n"
        "묶음,어른,[묶음 1],피곤함,,https://example.org/b,약한 근거\n"
        "병,,[없는 병],변비,,https://example.org/c,\n"
    )

    def make(s):  # noqa: ANN001, ANN202
        conditions.load(s, conditions.read_csv(csv_text))
        assert places.load_links(s, links) == {"rows": 3, "added": 2, "skipped": 1}
        assert places.load_links(s, links)["added"] == 0  # 다시 돌려도 같은 결과
        assert places.load_words(s) == 0

    _run(make)
    with _db() as s:
        cond = places.payload(s, [])["cond"]
        assert len(cond) == 1
        ids, keys, direct, bands = cond[0]
        assert keys == ["병1", "별명하나"] and direct == ["itch"] and bands == [["adult", "tired"]]
        before = places.stamp(s)
    with pytest.raises(places.BadLinksError):
        _run(lambda s: places.load_links(s, "대상,나이대,이름,말,비율,출처\n병,,[병 1],가려움,,출처 없음\n"))

    def merge(s):  # noqa: ANN001, ANN202
        a, b = conditions.find(s, "[병 1]"), conditions.find(s, "[병 2]")
        assert a and b
        conditions.merge(s, a, b)
        return a.id, b.id

    a, b = _run(merge)
    with _db() as s:
        assert places.stamp(s) != before
        row = places.payload(s, [])["cond"][0]
        assert row[0] == [b, a] and row[2] == ["itch"]
        assert s.scalar(sa.select(PlaceWordCondition.condition_id).where(PlaceWordCondition.word_code == "itch")) == b
        assert s.scalars(sa.select(CmCondition)).all() and s.scalars(sa.select(CmConditionAlias)).all()
        assert s.scalars(sa.select(CmConditionGroup)).all()


def _call(c, method: str, path: str, body: dict | None = None):  # noqa: ANN001, ANN202
    h = {"host": HOST, "Cf-Access-Jwt-Assertion": token()}
    return c.request(method, f"/admin/api/places{path}", json=body, headers=h)


@pytest.mark.scenario("UT-SV-SYT-06")
def test_admin_words_and_links(admin):  # noqa: ANN001, F811
    from dana.models import CmCondition

    c, _ = admin
    cid = _run(lambda s: (s.add(x := CmCondition(name="[병 1]")), s.flush(), x.id)[-1])
    body = _call(c, "GET", "").json()
    assert body["on"] is False and len(body["words"]) == len(places.FIRST_WORDS) and body["links"] == []
    head = next(w for w in body["words"] if w["code"] == "head")
    send = {k: head[k] for k in ("name", "kid_name", "doc_words", "find_words", "hold_kind", "ord")}
    out = _call(c, "PUT", "/words/head", {**send, "find_words": ["골치", "골치 "], "enabled": False})
    assert next(w for w in out.json()["words"] if w["code"] == "head")["find_words"] == ["골치"]
    assert _call(c, "PUT", "/words/head", {**send, "name": "배"}).status_code == 409
    assert _call(c, "PUT", "/words/head", {**send, "doc_words": ["열"]}).status_code >= 400
    assert _call(c, "POST", "/words", {"name": "귀", "doc_words": ["이명"]}).json()["words"][-1]
    link = {"word_code": "itch", "condition_id": cid, "source_url": "https://example.org/a", "rate": 51}
    assert _call(c, "POST", "/links", {**link, "source_url": "책에서 봄"}).status_code == 422
    assert _call(c, "POST", "/links", {**link, "condition_id": None}).status_code >= 400
    got = _call(c, "POST", "/links", link).json()["links"]
    assert got[0]["target"] == "[병 1]" and got[0]["rate"] == 51
    assert _call(c, "POST", "/links", link).status_code == 409
    lid = got[0]["id"]
    done = _call(c, "PUT", f"/links/{lid}", {**link, "checked_date": "2026-12-28"}).json()
    assert done["links"][0]["checked_date"] == "2026-12-28"
    assert _call(c, "DELETE", f"/links/{lid}").json()["links"] == []
    assert _call(c, "DELETE", f"/links/{lid}").status_code == 404


def test_admin_uploads_links(admin):  # noqa: ANN001, F811
    from dana.models import CmCondition

    c, _ = admin
    _run(lambda s: s.add(CmCondition(name="[병 1]")))
    head = "대상,나이대,이름,말,비율,출처,출처 설명\n"
    csv = head + "병,,[병 1],가려움,51,https://example.org/a,연구\n병,,[없는 병],가려움,,https://example.org/a,\n"
    want = {"rows": 2, "added": 1, "skipped": 1}
    assert _call(c, "POST", "/links/import", {"csv": csv}).json() == {"result": want}
    assert _call(c, "GET", "").json()["links"] == []  # 미리 보기는 남기지 않는다
    done = _call(c, "POST", "/links/import", {"csv": csv, "dry_run": False}).json()
    assert done["result"] == want and done["links"][0]["target"] == "[병 1]"
    assert _call(c, "POST", "/links/import", {"csv": csv, "dry_run": False}).json()["result"]["added"] == 0
    bad = _call(c, "POST", "/links/import", {"csv": head + "병,,[병 1],가려움,,책,\n"})
    assert bad.status_code >= 400 and "2번째 줄" in bad.text


def test_test_household_gets_it_first(client, monkeypatch):  # noqa: ANN001
    from dana import ocrfix, support

    monkeypatch.setattr(ocrfix, "is_test_person", lambda db, pid: pid == "t")
    with _db() as s:
        assert support.switches_for(s, "t")["place_pick"] is True
        assert support.switches_for(s, "x")["place_pick"] is False
        assert places.stamp_for(s, "x") is None and places.stamp_for(s, "t")
