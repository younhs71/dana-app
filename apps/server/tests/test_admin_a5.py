"""관리자 웹 A5 약 · OCR · 배포(계획서 v4.0 SRV-ADM-09 · 10, 희성님 12/13 23:29 제안 6가지).

시험 ID: AT-ADM-F2-2-01~ · AT-ADM-F2-3-01~ · AT-ADM-F2-4-01~. 약 이름은 [약 이름]정 · A~F약 같은 가짜 이름만.
"""

import contextlib
import gzip
import json
from datetime import UTC, datetime

from tests.test_admin_a0 import HOST, get, token
from tests.test_admin_a1 import post, sql
from tests.test_admin_a2 import _marked

ITEMS = [
    ("A-5", "a약정5mg", "A약정5밀리그램", 0),
    ("A-10", "a약정10mg", "A약정10밀리그램", 0),
    ("A-50", "a약정50mg", "A약정50밀리그램", 0),
    ("B-1", "b약정", "B약정", 0),
]
SUMMARY = {
    "photos": 216,
    "refMeds": 540,
    "nameExact": 64.8,
    "dict": {"realOk": 480, "realWrong": 1, "realCheck": 14, "fakeMatched": 0, "fakeCheck": 20, "realMissing": 3},
}


def _seed_dict():
    for seq, k, n, c in ITEMS:
        sql(
            "INSERT INTO drug_item (item_seq, name_key, chosung, item_name, canceled, updated_at, seen_run) "
            "VALUES (:s, :k, :k, :n, :c, :t, 1)",
            s=seq,
            k=k,
            n=n,
            c=bool(c),
            t=datetime.now(UTC),
        )
    sql(
        "INSERT INTO drug_sync (source, run, page, rows, finished_at) VALUES ('item', 2, 1, 4, :t)",
        t=datetime(2026, 12, 6, 15, 0, tzinfo=UTC),
    )


def put(c, path, body):
    return c.put(path, json=body, headers={"host": HOST, "Cf-Access-Jwt-Assertion": token()})


def patch(c, path, body):
    return c.patch(path, json=body, headers={"host": HOST, "Cf-Access-Jwt-Assertion": token()})


def _dict_of(r) -> dict:
    raw = r.content
    with contextlib.suppress(OSError):  # 시험 클라이언트가 이미 풀었으면 그대로
        raw = gzip.decompress(raw)
    return json.loads(raw)


def _eval(c, version: int, exact: float, wrong: int, dataset: str = "실물15+합성200"):
    sm = json.loads(json.dumps(SUMMARY))
    sm["nameExact"] = exact
    sm["dict"]["realWrong"] = wrong
    return post(c, "/admin/api/ocr-eval", {"fix_version": version, "dataset": dataset, "summary": sm})


def test_overview_and_dict_download(admin):
    """AT-ADM-F2-2-01: 사전 건수 · 원천 · 지금 판, 관리자 화면이 쓸 사전 파일(폰과 같은 모양)"""
    c, _ = admin
    _seed_dict()
    j = get(c, "/admin/api/drugs/overview", token()).json()
    fin = int(datetime(2026, 12, 6, 15, tzinfo=UTC).timestamp())
    assert j["dict"]["items"] == 4 and j["dict"]["etag"] == f'"{fin}"'
    assert j["sources"][0]["source_word"] == "허가 목록(item)" and j["fix"]["live"] is None
    r = get(c, "/admin/api/drugs/dict?fix=none", token())
    assert r.status_code == 200 and r.headers["x-dana-fix"] == "0"
    d = _dict_of(r)
    assert d["v"] == 1 and len(d["items"]) == 4 and "fix" not in d
    assert get(c, "/admin/api/drugs/dict?fix=99", token()).status_code == 404


def test_fix_draft_gate_test_live_restore(admin, family):
    """AT-ADM-F2-3-01~05 · F2-4-01~03: 초안 → 채점 비교 조건 → 시험 가구만 → 전체 → 복원. 모두 감사"""
    c, _ = admin
    _seed_dict()
    mom = family["mom"]
    alias = _marked(c, family)  # 엄마 · 하늘이 가구 = 시험 가구 T-01
    assert alias.startswith("H-")

    r = post(c, "/admin/api/ocr-fix/draft", {"reason": "R-1207-03 함량 오인식"})
    assert r.status_code == 200, r.text
    v = r.json()["version"]
    assert v == 1 and r.json()["status"] == "draft"
    assert post(c, "/admin/api/ocr-fix/draft", {"reason": "둘째"}).status_code == 409

    # 항목 검사: 사전에 없는 품목 · 읽은 글 없는 오인식은 422
    bad = {"items": [{"kind": "misread", "read_text": "", "item_seq": "A-50"}]}
    assert put(c, "/admin/api/ocr-fix/draft", bad).status_code == 422
    bad = {"items": [{"kind": "check", "item_seq": "ZZZ"}]}
    assert put(c, "/admin/api/ocr-fix/draft", bad).status_code == 422
    body = {
        "ref_ticket": "R-1207-03",
        "items": [
            {"kind": "check", "item_seq": "A-50", "memo": "R-1207-03"},
            {"kind": "misread", "read_text": "A약정50mq", "item_seq": "A-50", "memo": "실물 표본 7"},
        ],
    }
    r = put(c, "/admin/api/ocr-fix/draft", body)
    assert r.status_code == 200, r.text
    dj = r.json()
    assert dj["misread"] == 1 and dj["check"] == 1 and dj["items"][1]["item_name"] == "A약정50밀리그램"

    # 채점 결과 없이는 발행 불가 → 지금 판(v0) · 초안(v1) 결과를 올리면 비교
    assert post(c, "/admin/api/ocr-fix/draft/test", {"reason": "시험"}).status_code == 409
    no_dict = {"fix_version": 0, "dataset": "x", "summary": {"photos": 1}}
    assert post(c, "/admin/api/ocr-eval", no_dict).status_code == 422
    assert _eval(c, 0, 64.8, 1).status_code == 200
    assert _eval(c, v, 62.0, 0).status_code == 200  # 정확 일치율이 2.8%p 떨어짐 → 조건 못 넘음
    st = get(c, "/admin/api/ocr-fix", token()).json()
    assert st["compare"]["ok"] is False and st["compare"]["why"] == "worse"
    assert post(c, "/admin/api/ocr-fix/draft/test", {"reason": "시험"}).status_code == 409
    assert _eval(c, v, 64.8, 0).status_code == 200
    st = get(c, "/admin/api/ocr-fix", token()).json()
    assert st["compare"]["ok"] is True and st["compare"]["new"]["wrong_match"] == 0
    assert st["compare"]["base"]["wrong_match"] == 1 and st["compare"]["new"]["sure_ok"] == 100.0

    r = post(c, "/admin/api/ocr-fix/draft/test", {"reason": "시험 가구 먼저"})
    assert r.status_code == 200 and r.json()["status"] == "test"

    # 시험 가구 폰(엄마 폰)은 교정표가 붙은 사전을, 판 확인도 그 판을 받는다
    r = c.get("/v1/drugs/dict", headers=mom.h)
    assert r.status_code == 200
    d = _dict_of(r)
    assert d["fix"]["v"] == v and {i["k"] for i in d["fix"]["items"]} == {"misread", "check"}
    etag = r.headers["etag"]
    # 시험 가구는 아픈 곳 말(place_pick)도 먼저 받아 판 뒤에 .p…이 붙는다
    assert f".f{v}." in etag
    assert c.get("/v1/app/version", headers=mom.h).json()["drug_dict"] == etag
    assert c.get("/v1/app/version").json()["drug_dict"] != etag  # 토큰 없으면 전체 판(교정표 없음)
    assert c.get("/v1/drugs/dict", headers={**mom.h, "if-none-match": etag}).status_code == 304

    dep = get(c, "/admin/api/deploy", token()).json()
    assert dep["dict"]["by_etag"] == [{"etag": etag, "devices": 1}] and dep["fix"]["test"] == v

    # 전체 적용 → 지난 판 없음으로 복원 → 다시 v1 복원
    r = post(c, f"/admin/api/ocr-fix/{v}/retest", {"result": "pass", "note": "같은 봉투 MN32", "reason": "재시험"})
    assert r.status_code == 200 and r.json()["retest"]["result"] == "pass"
    assert post(c, f"/admin/api/ocr-fix/{v}/live", {"reason": "전체 적용"}).json()["status"] == "live"
    assert c.get("/v1/app/version").json()["drug_dict"].endswith(f'.f{v}"')
    assert post(c, "/admin/api/ocr-fix/none/live", {"reason": "되돌림"}).json() == {"version": 0}
    assert post(c, f"/admin/api/ocr-fix/{v}/live", {"reason": "복원"}).json()["status"] == "live"

    acts = [r[0] for r in sql("SELECT action FROM admin_audit ORDER BY at, id")]
    for a in ("ocr_fix_draft", "ocr_fix_save", "ocr_eval_upload", "ocr_fix_test", "ocr_fix_live", "ocr_fix_restore"):
        assert a in acts


def test_policy_preview_switch_and_withdraw(admin, family):
    """AT-ADM-F2-4-04~07: 최소 앱 판 미리 보기 · 이유 필수 · 스위치 · 묶음 거둬들이기"""
    c, _ = admin
    mom = family["mom"]
    mom.c.get("/v1/me", headers={**mom.h, "X-Dana-App": "n2.w41.b3"})
    p = get(c, "/admin/api/deploy/preview?min_native=3", token()).json()
    assert p["devices"] == 1 and p["households"] == 1 and p["items"][0]["native"] == 2
    assert get(c, "/admin/api/deploy/preview?min_native=2", token()).json()["devices"] == 0

    assert patch(c, "/admin/api/deploy/policy", {"min_native": 3, "reason": ""}).status_code == 422
    assert patch(c, "/admin/api/deploy/policy", {"web_mode": "X", "reason": "a"}).status_code == 422
    assert patch(c, "/admin/api/deploy/policy", {"switches": {"nope": True}, "reason": "a"}).status_code == 422
    r = patch(c, "/admin/api/deploy/policy", {"min_native": 3, "switches": {"support": False}, "reason": "브리지 3"})
    assert r.status_code == 200 and r.json()["changed"] == [
        "최소 지원 앱 판(min_native) 1→3",
        "도움 · 문의(support) 끔",
    ]
    v = c.get("/v1/app/version", headers={"X-Dana-App": "n2.w41.b3"}).json()
    assert v["update_native"] is True and v["switches"]["support"] is False
    assert v["switches"]["bot_time"] is True  # 12/20: 여남이 말풍선 시각 기본 켬
    r = patch(c, "/admin/api/deploy/policy", {"switches": {"bot_time": False}, "reason": "시각 끔"})
    assert r.status_code == 200 and r.json()["changed"] == ["여남이 말풍선 시각(bot_time) 끔"]
    assert c.get("/v1/app/version").json()["switches"]["bot_time"] is False
    patch(c, "/admin/api/deploy/policy", {"switches": {"bot_time": True}, "reason": "시각 켬"})

    for ver in (41, 42):
        sql(
            "INSERT INTO web_bundle (version, sha256, min_bridge, signature, size, created_at) "
            "VALUES (:v, 'x', 3, 's', 10, :t)",
            v=ver,
            t=datetime.now(UTC),
        )
    assert get(c, "/admin/api/deploy", token()).json()["serving"] == 42
    r = post(c, "/admin/api/deploy/bundles/42/withdraw", {"reason": "w42 화면 깨짐"})
    assert r.json()["serving"] == 41
    assert c.get("/v1/app/version").json()["web"]["version"] == 41
    assert post(c, "/admin/api/deploy/bundles/41/withdraw", {"reason": "x"}).status_code == 409
    assert post(c, "/admin/api/deploy/bundles/42/restore", {"reason": "고침 확인"}).json()["serving"] == 42
    dep = get(c, "/admin/api/deploy", token()).json()
    assert dep["devices"]["by_web"] == [{"version": 41, "devices": 1}] and dep["policy"]["min_native"] == 3
