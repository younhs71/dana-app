"""약 목록(공공데이터) 배치와 찾기. 실제 식약처를 부르지 않고 가짜 응답으로 돌린다.

예시 약은 지어낸 이름(약A정 등). 응답 모양은 공공데이터포털 JSON 두 가지를 다 쓴다.
"""

from datetime import UTC, datetime, timedelta

import pytest

from tests.test_people_sync import Phone

ITEMS = [
    {"ITEM_SEQ": "100", "ITEM_NAME": "약에이정 500밀리그램", "ENTP_NAME": "가제약", "CANCEL_NAME": "정상"},
    {"ITEM_SEQ": "101", "ITEM_NAME": "약에이정 250밀리그램", "ENTP_NAME": "가제약", "CANCEL_NAME": "정상"},
    {"ITEM_SEQ": "102", "ITEM_NAME": "다른약에이시럽", "ENTP_NAME": "나제약", "CANCEL_NAME": "정상"},
    {"ITEM_SEQ": "103", "ITEM_NAME": "약에이정(취소)", "ENTP_NAME": "다제약", "CANCEL_NAME": "취소"},
    {"ITEM_SEQ": "104", "ITEM_NAME": "비타민비정", "ENTP_NAME": "라제약", "CANCEL_NAME": "정상"},
]
PILLS = [
    {
        "ITEM_SEQ": "100",
        "ITEM_NAME": "약에이정 500밀리그램",
        "ITEM_IMAGE": "https://nedrug.mfds.go.kr/pbp/cmn/itemImageDownload/1",
        "PRINT_FRONT": "A 12",
        "PRINT_BACK": "500",
        "DRUG_SHAPE": "원형",
        "COLOR_CLASS1": "하양",
        "LINE_FRONT": "-",
        "FORM_CODE_NAME": "필름코팅정",
    },
    {
        "ITEM_SEQ": "104",
        "ITEM_NAME": "비타민비정",
        "PRINT_FRONT": "VB",
        "DRUG_SHAPE": "타원형",
        "COLOR_CLASS1": "노랑",
        "FORM_CODE_NAME": "경질캡슐제",
    },
    {
        "ITEM_SEQ": "105",
        "ITEM_NAME": "약비이정",
        "PRINT_FRONT": "B8",
        "DRUG_SHAPE": "팔각형",
        "COLOR_CLASS1": "청록",
        "COLOR_CLASS2": "하양, 파랑",
        "FORM_CODE_NAME": "나정",
    },
]
EASY = [
    {
        "itemSeq": "104",
        "itemName": "비타민비정",
        "efcyQesitm": "<p>이 약은 비타민 보충에 사용합니다.</p>",
        "useMethodQesitm": "<p>1일 1회 1정</p><p>식후</p>",
    }
]


def fake(pages: dict[str, list[dict]], per: int = 2, fail: set[str] | None = None, err: str = "HTTP 500"):  # noqa: ANN201
    """원천마다 per줄씩 쪽을 나눠 주는 가짜 받기. 낱알식별은 {response:{...}} 모양으로"""
    calls: list[tuple[str, int]] = []

    def fetch(path: str, page: int) -> dict:
        calls.append((path, page))
        if fail and any(f in path for f in fail):
            from dana.drugs import SyncError

            raise SyncError(err)
        key = "usage" if "DtlInq" in path else "item" if "Prmsn" in path else "pill" if "Grn" in path else "easy"
        rows = pages.get(key, [])
        chunk = rows[(page - 1) * per : page * per]
        body = {"items": chunk, "totalCount": len(rows), "pageNo": page}
        if key == "pill":
            return {"response": {"header": {"resultCode": "00"}, "body": {**body, "items": {"item": chunk}}}}
        return {"header": {"resultCode": "00"}, "body": body}

    fetch.calls = calls  # type: ignore[attr-defined]
    return fetch


@pytest.fixture()
def db(client):  # noqa: ANN001, ANN201
    from dana import drugs
    from dana.db import session_factory

    monkey = drugs.ROWS
    drugs.ROWS = 2  # 가짜 쪽 크기에 맞춤
    with session_factory()() as s:
        yield s
    drugs.ROWS = monkey


def test_batch_fills_and_resumes(db):  # noqa: ANN001
    from dana import drugs
    from dana.models import DrugItem

    f = fake({"item": ITEMS, "pill": PILLS, "easy": EASY})
    now = datetime(2026, 12, 6, 0, 0, tzinfo=UTC)
    # 예산 0: 원천마다 한 쪽도 못 받음 → 아무것도 안 함
    assert drugs.step(db, now, f, budget_s=0) == {}
    out = drugs.step(db, now, f, budget_s=30)
    assert out["item"]["total"] == 5 and db.query(DrugItem).count() == 5
    assert drugs.status(db)[0]["finished_at"] is not None
    # 22시간 안에는 다시 돌지 않는다
    n = len(f.calls)
    drugs.step(db, now + timedelta(hours=3), f, budget_s=30)
    assert len(f.calls) == n
    # 다음 날: 사라진 품목(104)은 지워진다
    f2 = fake({"item": ITEMS[:4], "pill": PILLS[:1], "easy": []})
    drugs.step(db, now + timedelta(hours=23), f2, budget_s=30)
    assert db.get(DrugItem, "104") is None and db.get(DrugItem, "100") is not None


def test_error_keeps_data_and_resumes_same_page(db):  # noqa: ANN001
    from dana import drugs
    from dana.models import DrugItem, DrugSync

    now = datetime(2026, 12, 6, tzinfo=UTC)
    drugs.step(db, now, fake({"item": ITEMS, "pill": PILLS, "easy": EASY}), budget_s=30)
    bad = fake({"item": ITEMS, "pill": [], "easy": []}, fail={"PrmsnInq"}, err="원천 오류 22")
    out = drugs.step(db, now + timedelta(days=1), bad, 30)
    assert out == {"item": "error: 원천 오류 22"}  # 원천 오류 코드: 그 자리에서 멈춤(뒤 원천도 안 함)
    st = db.get(DrugSync, "item")
    assert st.page == 1 and st.last_error == "원천 오류 22" and db.query(DrugItem).count() == 5


def test_disconnect_skips_to_next_source(db):  # noqa: ANN001
    """연결 끊김(표본 2차 731쪽에 21번)은 그 원천만 쉬고 다음 원천은 계속 받는다"""
    from dana import drugs
    from dana.models import DrugEasy, DrugPill, DrugSync

    now = datetime(2026, 12, 6, tzinfo=UTC)
    for err in ("URLError", "HTTP 503"):
        assert drugs.transient(drugs.SyncError(err))
    for err in ("원천 오류 30", "HTTP 401", "인증키 없음"):
        assert not drugs.transient(drugs.SyncError(err))
    pages = {"item": ITEMS, "pill": PILLS, "easy": EASY}
    out = drugs.step(db, now, fake(pages, fail={"PrmsnInq"}, err="URLError"), budget_s=30)
    assert out["item"] == "retry: URLError" and out["pill"]["rows"] == 3 and out["easy"]["rows"] == 1
    assert db.query(DrugPill).count() == 3 and db.query(DrugEasy).count() == 1
    assert db.get(DrugSync, "item").last_error == "URLError"
    # 다음 step: 끊겼던 원천만 이어 받고, 다 받으면 오류 기록이 비워진다
    out = drugs.step(db, now, fake(pages), budget_s=30)
    assert set(out) == {"item"} and out["item"]["rows"] == 5 and db.get(DrugSync, "item").last_error is None


def test_cycle_every_20_hours(db):  # noqa: ANN001
    """01:00에 끝난 날도 다음 날 23:00(22시간 뒤)에는 다시 돈다"""
    from dana import drugs

    pages = {"item": ITEMS, "pill": PILLS, "easy": EASY}
    t = datetime(2026, 12, 5, 16, 0, tzinfo=UTC)  # 한국 01:00
    drugs.step(db, t, fake(pages), budget_s=30)
    assert drugs.step(db, t + timedelta(hours=19), fake(pages), budget_s=30) == {}
    assert "item" in drugs.step(db, t + timedelta(hours=22), fake(pages), budget_s=30)


def test_no_key_skips(db, monkeypatch):  # noqa: ANN001
    from dana import config, drugs

    monkeypatch.delenv("DANA_DATA_GO_KR_KEY", raising=False)
    config.settings.cache_clear()
    assert drugs.step(db) == {"skipped": "no_key"}
    monkeypatch.setenv("DANA_DATA_GO_KR_KEY", "abc%2Bdef%3D%3D")
    config.settings.cache_clear()
    assert drugs.service_key() == "abc+def=="  # 인코딩된 키도 풀어서 쓴다


@pytest.mark.scenario("UT-SV-18")
def test_search_identify_info_api(client, db):  # noqa: ANN001
    from dana import drugs

    drugs.step(db, datetime(2026, 12, 6, tzinfo=UTC), fake({"item": ITEMS, "pill": PILLS, "easy": EASY}), 30)
    phone = Phone(client)
    get = lambda path, **p: client.get(path, params=p, headers=phone.h)  # noqa: E731
    names = [i["item_name"] for i in get("/v1/drugs/search", q="약에이 정").json()["items"]]
    assert names[:2] == ["약에이정 250밀리그램", "약에이정 500밀리그램"]  # 앞이 맞는 것 먼저 · 짧은 것 먼저
    part = [i["item_name"] for i in get("/v1/drugs/search", q="약에이").json()["items"]]
    assert "다른약에이시럽" in part and "약에이정(취소)" not in part  # 부분 일치 · 취소 품목 빼기
    assert [i["item_seq"] for i in get("/v1/drugs/search", q="ㅂㅌㅁ").json()["items"]] == ["104"]  # 초성
    assert get("/v1/drugs/search", q="약").json()["items"] == []  # 한 글자는 찾지 않음
    hit = get("/v1/drugs/identify", mark="a12", color=["하양"]).json()["items"]
    assert [h["item_seq"] for h in hit] == ["100"] and hit[0]["image_url"].startswith("https://nedrug")
    assert [h["item_seq"] for h in get("/v1/drugs/identify", shape="타원형", form="캡슐").json()["items"]] == ["104"]
    assert get("/v1/drugs/identify").json()["items"] == []
    # '기타' 칩은 칩에 없는 모든 모양 · 색2도 섞인 값 부분 일치(표본 2차 값)
    assert [h["item_seq"] for h in get("/v1/drugs/identify", shape="기타").json()["items"]] == ["105"]
    assert [h["item_seq"] for h in get("/v1/drugs/identify", color=["파랑"]).json()["items"]] == ["105"]
    assert [h["item_seq"] for h in get("/v1/drugs/identify", color=["청록", "파랑"]).json()["items"]] == ["105"]
    info = get("/v1/drugs/104").json()
    assert (
        info["easy"]["efcy"] == "이 약은 비타민 보충에 사용합니다."
        and info["easy"]["use_method"] == "1일 1회 1정\n식후"
    )
    assert get("/v1/drugs/999").status_code == 404
    assert client.get("/v1/drugs/search", params={"q": "약에이"}).status_code == 401  # 기기 토큰 없이는 안 됨


def test_chosung_and_keys():
    from dana.drugs import chosung, is_chosung, name_key, print_key

    assert name_key("약 A-정 (500mg)") == "약a정500mg"
    assert chosung("비타민 B") == "ㅂㅌㅁb"
    assert is_chosung("ㅂㅌㅁ") and not is_chosung("비타")
    assert print_key("a 12", None, "500") == "A12500"


def test_internal_batch_endpoint(client):  # noqa: ANN001
    from tests.conftest import SECRET

    assert client.post("/internal/jobs/drugs").status_code in (401, 403)
    r = client.post("/internal/jobs/drugs", headers={"X-Dana-Internal": SECRET})
    assert r.status_code == 200 and r.json()["step"] == {"skipped": "no_key"}
    assert {s["source"] for s in r.json()["status"]} == {"item", "pill", "easy", "usage"}
    # 상태만 읽기: 원천을 부르지 않고, 비밀 머리글이 있어야 열림
    assert client.get("/internal/jobs/drugs/status").status_code in (401, 403)
    r = client.get("/internal/jobs/drugs/status", headers={"X-Dana-Internal": SECRET})
    assert r.status_code == 200 and "step" not in r.json()
    keys = {"source", "rows", "total", "run", "page", "started_at", "finished_at", "last_error", "last_error_at"}
    assert all(set(s) == keys for s in r.json()["status"])


@pytest.mark.parametrize(
    ("mode", "name"),
    [("close", "RemoteDisconnected"), ("reset", "ConnectionResetError"), ("short", "IncompleteRead")],
)
def test_http_fetch_disconnect_is_transient(monkeypatch, mode, name):  # noqa: ANN001
    """12/14~12/25 밤 배치가 멈춘 원인: 응답을 기다리거나 읽다가 끊긴 연결도 '다시 받기'로 다룬다"""
    import socket
    import struct
    import threading

    from dana import drugs

    srv = socket.create_server(("127.0.0.1", 0))

    def serve() -> None:
        c, _ = srv.accept()
        c.recv(9999)
        if mode == "short":
            c.sendall(b'HTTP/1.1 200 OK\r\nContent-Length: 999\r\n\r\n{"a"')
        if mode == "reset":
            c.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
        c.close()

    t = threading.Thread(target=serve, daemon=True)
    t.start()
    monkeypatch.setenv("no_proxy", "127.0.0.1")
    monkeypatch.setattr(drugs, "service_key", lambda: "k")
    monkeypatch.setattr(drugs, "BASE", f"http://127.0.0.1:{srv.getsockname()[1]}")
    try:
        with pytest.raises(drugs.SyncError) as e:
            drugs.http_fetch("p", 1)
    finally:
        t.join(5)
        srv.close()
    assert str(e.value) == name and drugs.transient(e.value)


def test_unexpected_error_is_recorded(client, db, monkeypatch, capsys):  # noqa: ANN001
    """뜻밖 오류로 멈춰도 원천 · 멈춘 쪽 · 오류 종류가 job_run에 남고 실행은 실패(종료 코드 1)로 끝난다"""
    from dana import drugs, jobs
    from dana.models import DrugSync, JobRun

    many = [{"ITEM_SEQ": str(n), "ITEM_NAME": f"약{n}정"} for n in range(150)]

    def fetch(path: str, page: int) -> dict:
        if page == 2:
            raise RuntimeError("secret-url")
        return {"header": {"resultCode": "00"}, "body": {"items": many[:100], "totalCount": 150}}

    monkeypatch.setattr(drugs, "service_key", lambda: "k")
    monkeypatch.setattr(drugs, "http_fetch", fetch)
    assert jobs.main(["drugs"]) == 1
    assert "secret-url" not in capsys.readouterr().out
    db.expire_all()
    run = db.query(JobRun).filter_by(job="drugs").one()
    assert (run.source, run.result, run.error_code) == ("item", "partial", "RuntimeError")
    assert (run.range_from, run.range_to, run.rows_done) == (1, 1, 100)
    st = db.get(DrugSync, "item")
    assert st.page == 2 and st.last_error == "RuntimeError"


def test_retry_then_give_up():
    from dana import drugs

    n = {"c": 0}

    def flaky(path: str, page: int) -> dict:
        n["c"] += 1
        if n["c"] < 3:
            raise drugs.SyncError("URLError")
        return {"header": {"resultCode": "00"}, "body": {"items": [], "totalCount": 0}}

    assert drugs._retry(flaky, "p", 1, wait_s=0)["body"]["totalCount"] == 0 and n["c"] == 3

    def bad(path: str, page: int) -> dict:
        raise drugs.SyncError("원천 오류 30")

    import pytest as _pt

    with _pt.raises(drugs.SyncError):
        drugs._retry(bad, "p", 1, wait_s=0)


def test_name_dict_api(client, db):  # noqa: ANN001
    """OCR 이름 맞추기 사전: 만료·취하 포함 전부, 칸 순서 고정, gzip, ETag/304, 기기 토큰"""
    import gzip
    import json

    from dana import drugs

    phone = Phone(client)
    assert client.get("/v1/drugs/dict").status_code == 401  # 기기 토큰 없이는 안 됨
    now = datetime(2026, 12, 6, tzinfo=UTC)
    items = [dict(ITEMS[0], EDI_CODE="641600010"), *ITEMS[1:]]
    drugs.step(db, now, fake({"item": items, "pill": PILLS, "easy": EASY}), 30)
    r = client.get("/v1/drugs/dict", headers=phone.h)
    assert r.status_code == 200 and r.headers["content-encoding"] == "gzip"
    assert r.headers["content-type"].startswith("application/json")
    raw = gzip.decompress(r.content) if r.content[:2] == b"\x1f\x8b" else r.content  # 받는 쪽이 이미 풀었을 수 있음
    body = json.loads(raw)
    assert body["v"] == 1 and body["updated_at"].endswith("+09:00")
    rows = {x[0]: x for x in body["items"]}
    assert len(rows) == 5  # 취하 품목도 들어 있음
    assert rows["100"] == ["100", drugs.name_key("약에이정 500밀리그램"), "약에이정 500밀리그램", "641600010", 0]
    assert rows["103"][4] == 1 and rows["101"][3] is None
    etag = r.headers["etag"]
    # F-06(SRV-VER-01): 앱 판 확인이 같은 사전 판을 알려 준다 → 폰이 다르면 바로 받음
    assert client.get("/v1/app/version").json()["drug_dict"] == etag
    same = client.get("/v1/drugs/dict", headers={**phone.h, "If-None-Match": etag})
    assert same.status_code == 304 and same.content == b""
    # 배치가 새로 한 바퀴 끝나면 ETag가 바뀐다
    drugs.step(db, now + timedelta(hours=23), fake({"item": ITEMS[:4], "pill": PILLS, "easy": EASY}), 30)
    r2 = client.get("/v1/drugs/dict", headers={**phone.h, "If-None-Match": etag})
    assert r2.status_code == 200 and r2.headers["etag"] != etag
    assert client.get("/v1/app/version").json()["drug_dict"] == r2.headers["etag"]
    raw2 = gzip.decompress(r2.content) if r2.content[:2] == b"\x1f\x8b" else r2.content
    assert len(json.loads(raw2)["items"]) == 4


# ── 허가 상세 용법용량(처방 약 읽기 lookup, 12/25) ──────────────────────

_UD = (
    '<DOC title="용법용량" type="UD"><SECTION title=""><ARTICLE title="">'
    '<PARAGRAPH tagName="p"><![CDATA[{}]]></PARAGRAPH></ARTICLE></SECTION></DOC>'
)
USAGE = [
    {
        "ITEM_SEQ": "200",
        "ITEM_NAME": "약디정2.5밀리그램",
        "UD_DOC_DATA": _UD.format("1일 1회 2.5mg을 취침 전에 경구투여한다."),
        "CANCEL_NAME": "정상",
    },
    {
        "ITEM_SEQ": "201",
        "ITEM_NAME": "약디정5밀리그램",
        "UD_DOC_DATA": _UD.format("1일 1회 5mg을 취침 전에 경구투여한다."),
        "CANCEL_NAME": "정상",
    },
    {
        "ITEM_SEQ": "202",
        "ITEM_NAME": "약디정 10밀리그램",
        "UD_DOC_DATA": _UD.format("1일 1회 10mg &lt;식후&gt;"),
        "CANCEL_NAME": "정상",
    },
    {
        "ITEM_SEQ": "203",
        "ITEM_NAME": "약디정10밀리그램(수출용)",
        "UD_DOC_DATA": _UD.format("1일 1회"),
        "CANCEL_NAME": "취소",
    },
    {"ITEM_SEQ": "204", "ITEM_NAME": "다른약디정", "UD_DOC_DATA": None, "CANCEL_NAME": "정상"},
]


@pytest.mark.scenario("UT-SV-18")
def test_usage_batch_and_lookup(client, db):  # noqa: ANN001
    from dana import drugs
    from dana.models import DrugUsage

    out = drugs.step(db, datetime(2026, 12, 25, tzinfo=UTC), fake({"item": ITEMS, "usage": USAGE}), 30)
    assert out["usage"]["rows"] == 5 and db.query(DrugUsage).count() == 5
    u = db.get(DrugUsage, "200")
    assert u.ud_text == "1일 1회 2.5mg을 취침 전에 경구투여한다." and u.name_key == "약디정25밀리그램"  # CDATA 글 남김
    assert db.get(DrugUsage, "202").ud_text == "1일 1회 10mg"  # CDATA 안 HTML 글자도 태그로 보고 뺌
    assert db.get(DrugUsage, "204").ud_text is None
    phone = Phone(client)
    got = client.get("/v1/drugs/usage", params={"base": "약디 정"}, headers=phone.h).json()["items"]
    # 띄어쓰기 무시 · 앞이 맞는 것만('다른약디정' 아님) · 취소 품목도 넘김(고르기는 파서) · 지시문 필드 이름
    assert [g["ITEM_SEQ"] for g in got] == ["201", "202", "200", "203"]
    assert set(got[0]) == {"ITEM_NAME", "ITEM_SEQ", "UD_DOC_DATA", "CANCEL_NAME"} and got[3]["CANCEL_NAME"] == "취소"
    assert client.get("/v1/drugs/usage", params={"base": "없는약정"}, headers=phone.h).json()["items"] == []
    assert client.get("/v1/drugs/usage", params={"base": "약"}, headers=phone.h).json()["items"] == []
    # LIKE 기호는 글자로만(바인딩 + 이스케이프)
    assert client.get("/v1/drugs/usage", params={"base": "약%"}, headers=phone.h).json()["items"] == []
    assert client.get("/v1/drugs/usage", params={"base": "약디정"}).status_code == 401
    assert len(drugs.usage_candidates(db, "약디정", limit=999)) <= drugs.USAGE_LIMIT
