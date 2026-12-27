"""약 목록(공공데이터 · 식약처): 하루 한 번 배치로 서버 DB에 채우고, 사용자 요청은 DB에서만 답한다(팀장 12/5).

원천 셋 — 모두 공공데이터포털 개발계정(하루 10,000번):
- item: 의약품 제품 허가 목록(DrugPrdtPrmsnInfoService08/getDrugPrdtPrmsnInq08) → MD1 약 이름 자동완성
- pill: 의약품 낱알식별(MdcinGrnIdntfcInfoService03/getMdcinGrnIdntfcInfoList03) → MD1b 모양으로 찾기
- easy: 의약품개요정보 e약은요(DrbEasyDrugInfoService/getDrbEasyDrugList) → 약 정보 보기 · MP2 안내
- usage: 의약품 제품 허가 상세(DrugPrdtPrmsnInfoService08/getDrugPrdtPrmsnDtlInq08)의 용법용량
  같은 응답의 주의사항 글에서는 아픈 곳 말만 뽑아 drug_item.place_words에 둔다(places.fill, 글은 두지 않음)
  → 처방 약 읽기에서 1일 1회 약 복용 시간(취침/아침/점심/저녁) 찾기(usage_candidates, 12/25)

배치(step): Azure 예약 작업 dana-job-drugs(한국 23:00 · 01:00, python -m dana.jobs drugs)가 시간 예산 안에서 몇 쪽씩
이어 받는다. 한 바퀴 끝나면 그 바퀴에 안 보인 줄을 지우고(허가 취소·사라진 품목), 20시간 뒤 다시 돈다.
연결 끊김(표본 2차: 731쪽에 21번)은 그 원천만 이번 step을 쉬고 다음 원천으로 넘어간다(retry).
원천 오류 코드는 멈춘다(error). 그 밖의 뜻밖 오류도 멈추되, 원천 · 쪽 · 오류 종류를 남긴 뒤 올려 보낸다(12/25).
받은 데까지는 쪽마다 커밋해 두므로 다음 step·다음 실행이 같은 쪽부터 잇는다.
인증키는 설정(DANA_DATA_GO_KR_KEY)에만. 오류 기록·응답·로그에 주소(키 포함)를 넣지 않는다.
찾기 요청의 검색어도 로그에 남기지 않는다.
"""

import contextlib
import gzip
import http.client
import json
import math
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta, timezone
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import places
from .config import settings
from .models import DrugEasy, DrugItem, DrugPill, DrugSync, DrugUsage
from .place_text import doc_text, plain

KST = timezone(timedelta(hours=9))

BASE = "https://apis.data.go.kr/1471000"
ROWS = 100  # 한 쪽 줄 수(공공데이터포털 최대 100)
EVERY = timedelta(hours=20)  # 한 바퀴 끝나고 다음 바퀴까지(01:00에 끝난 날도 다음 날 23:00에 돌도록 20시간)
KEEP_RATIO = 0.9  # 한 바퀴에 받은 줄이 전체의 90% 이상일 때만 안 보인 줄을 지운다(원천 장애로 다 지우는 일 막기)

Fetch = Callable[[str, int], dict]


@dataclass(frozen=True)
class Source:
    name: str
    path: str
    model: Any


SOURCES = (
    Source("item", "DrugPrdtPrmsnInfoService08/getDrugPrdtPrmsnInq08", DrugItem),
    Source("pill", "MdcinGrnIdntfcInfoService03/getMdcinGrnIdntfcInfoList03", DrugPill),
    Source("easy", "DrbEasyDrugInfoService/getDrbEasyDrugList", DrugEasy),
    Source("usage", "DrugPrdtPrmsnInfoService08/getDrugPrdtPrmsnDtlInq08", DrugUsage),
)
SLOW_PATH = "DtlInq"  # 허가 상세는 한 쪽에 문서(효능·용법·주의) 100건이라 무겁다 → 기다리는 시간을 늘림
TIMEOUT_S, SLOW_TIMEOUT_S = 20, 60


class SyncError(Exception):
    """원천 오류. 메시지에 주소·키를 넣지 않는다"""


# 연결이 끊긴 것(보내기 전 URLError, 응답을 기다리거나 읽다가 끊긴 나머지)
DISCONNECTS = frozenset(
    (
        "URLError",
        "TimeoutError",
        "RemoteDisconnected",
        "ConnectionResetError",
        "ConnectionAbortedError",
        "BrokenPipeError",
        "IncompleteRead",
        "BadStatusLine",
        "SSLError",
        "SSLEOFError",
    )
)


def transient(e: SyncError) -> bool:
    """잠깐 뒤 다시 하면 될 오류: 연결 끊김 · 시간 초과 · HTTP 5xx · 429. 원천 오류 코드·키 없음·다른 4xx는 아님"""
    m = str(e)
    if m in DISCONNECTS:
        return True
    return m.startswith("HTTP 5") or m == "HTTP 429"


# ── 받기 ──────────────────────────────────────────────


def service_key() -> str | None:
    """포털 일반 인증키. 이미 인코딩된 키(%2B 등)가 들어와도 한 번 풀어 쓴다"""
    key = (settings().data_go_kr_key or "").strip()
    if not key:
        return None
    return urllib.parse.unquote(key) if "%" in key else key


def http_fetch(path: str, page: int) -> dict:
    key = service_key()
    if not key:
        raise SyncError("인증키 없음")
    q = urllib.parse.urlencode({"serviceKey": key, "pageNo": page, "numOfRows": ROWS, "type": "json"})
    req = urllib.request.Request(f"{BASE}/{path}?{q}", headers={"Accept": "application/json"})  # noqa: S310
    try:
        wait = SLOW_TIMEOUT_S if SLOW_PATH in path else TIMEOUT_S
        with urllib.request.urlopen(req, timeout=wait) as r:  # noqa: S310 (고정 https 주소)
            raw = r.read()
    except urllib.error.HTTPError as e:
        raise SyncError(f"HTTP {e.code}") from None
    except (OSError, http.client.HTTPException) as e:
        # urllib은 보낼 때 난 오류만 URLError로 감싼다. 응답을 기다리거나 읽다가 끊기면 RemoteDisconnected ·
        # ConnectionResetError · IncompleteRead가 그대로 올라온다(12/14~12/25 밤 배치가 여기서 끝났음)
        raise SyncError(type(e).__name__) from None
    try:
        return json.loads(raw)
    except ValueError:
        # 키 오류 등은 XML로 온다(SERVICE_KEY_IS_NOT_REGISTERED_ERROR 등). 코드만 뽑는다
        m = re.search(rb"<returnReasonCode>(\d+)</returnReasonCode>|<resultCode>(\w+)</resultCode>", raw)
        code = (m.group(1) or m.group(2)).decode() if m else "응답 형식"
        raise SyncError(f"원천 오류 {code}") from None


def page_items(data: dict) -> tuple[list[dict], int]:
    """두 가지 모양({header, body} · {response:{header, body}})과 items(목록 · {item: 목록|하나})를 다 받는다"""
    root = data.get("response", data)
    header = root.get("header") or {}
    code = str(header.get("resultCode", "00"))
    if code not in ("00", "0"):
        raise SyncError(f"원천 오류 {code}")
    body = root.get("body") or {}
    items: Any = body.get("items") or []
    if isinstance(items, dict):
        items = items.get("item") or []
    if isinstance(items, dict):
        items = [items]
    return list(items), int(body.get("totalCount") or 0)


def pick(row: dict, *names: str) -> str | None:
    """필드 이름이 판마다 대소문자·밑줄이 달라 여러 이름으로 찾는다"""
    low = {k.lower().replace("_", ""): v for k, v in row.items()}
    for n in names:
        v = low.get(n.lower().replace("_", ""))
        if v not in (None, ""):
            return str(v).strip()
    return None


# ── 찾기 열쇠 ───────────────────────────────────────────

_CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"
_KEEP = re.compile(r"[^0-9a-z가-힣ㄱ-ㅎ]")


def name_key(s: str) -> str:
    """띄어쓰기·괄호·기호를 뺀 소문자"""
    return _KEEP.sub("", s.lower())


def chosung(s: str) -> str:
    out = []
    for ch in name_key(s):
        code = ord(ch) - 0xAC00
        out.append(_CHO[code // 588] if 0 <= code < 11172 else ch)
    return "".join(out)


def is_chosung(q: str) -> bool:
    return bool(q) and all(c in _CHO for c in q)


def print_key(*parts: str | None) -> str:
    return re.sub(r"[^0-9A-Z가-힣]", "", " ".join(p for p in parts if p).upper())


# ── 줄 바꾸기 ───────────────────────────────────────────


def to_item(r: dict) -> dict | None:
    seq, name = pick(r, "ITEM_SEQ", "PRDLST_STDR_CODE", "itemSeq"), pick(r, "ITEM_NAME", "PRDUCT", "itemName")
    if not seq or not name:
        return None
    cancel = pick(r, "CANCEL_NAME", "CANCEL_DATE") or ""
    return {
        "item_seq": seq,
        "item_name": name,
        "name_key": name_key(name),
        "chosung": chosung(name),
        "entp_name": pick(r, "ENTP_NAME", "entpName"),
        "etc_otc": pick(r, "ETC_OTC_CODE", "ETC_OTC_NAME", "SPCLTY_PBLC"),
        "edi_code": pick(r, "EDI_CODE"),
        "image_url": pick(r, "BIG_PRDT_IMG_URL"),
        "canceled": bool(cancel) and cancel not in ("정상", "N"),
    }


def to_pill(r: dict) -> dict | None:
    seq, name = pick(r, "ITEM_SEQ"), pick(r, "ITEM_NAME")
    if not seq or not name:
        return None
    front, back = pick(r, "PRINT_FRONT"), pick(r, "PRINT_BACK")
    return {
        "item_seq": seq,
        "item_name": name,
        "entp_name": pick(r, "ENTP_NAME"),
        "image_url": pick(r, "ITEM_IMAGE"),
        "print_front": front,
        "print_back": back,
        "print_key": print_key(front, back),
        "shape": pick(r, "DRUG_SHAPE"),
        "color1": pick(r, "COLOR_CLASS1"),
        "color2": pick(r, "COLOR_CLASS2"),
        "line_front": pick(r, "LINE_FRONT"),
        "line_back": pick(r, "LINE_BACK"),
        "form_name": pick(r, "FORM_CODE_NAME"),
    }


def to_easy(r: dict) -> dict | None:
    seq, name = pick(r, "itemSeq", "ITEM_SEQ"), pick(r, "itemName", "ITEM_NAME")
    if not seq or not name:
        return None
    return {
        "item_seq": seq,
        "item_name": name,
        "efcy": plain(pick(r, "efcyQesitm")),
        "use_method": plain(pick(r, "useMethodQesitm")),
        "atpn_warn": plain(pick(r, "atpnWarnQesitm")),
        "atpn": plain(pick(r, "atpnQesitm")),
        "intrc": plain(pick(r, "intrcQesitm")),
        "se": plain(pick(r, "seQesitm")),
        "deposit": plain(pick(r, "depositMethodQesitm")),
        "image_url": pick(r, "itemImage"),
    }


def to_usage(r: dict) -> dict | None:
    seq, name = pick(r, "ITEM_SEQ"), pick(r, "ITEM_NAME")
    if not seq or not name:
        return None
    return {
        "item_seq": seq,
        "item_name": name,
        "name_key": name_key(name),
        "ud_text": doc_text(pick(r, "UD_DOC_DATA")),
        "cancel_name": (pick(r, "CANCEL_NAME") or "")[:20] or None,
    }


def cautions(items: list[dict]) -> dict[str, str | None]:
    """허가 상세 한 쪽의 {품목기준코드: 주의사항 문서}. 말만 뽑고 버린다"""
    return {seq: pick(r, "NB_DOC_DATA") for r in items if (seq := pick(r, "ITEM_SEQ"))}


CONVERT = {"item": to_item, "pill": to_pill, "easy": to_easy, "usage": to_usage}


def _upsert(db: Session, src: Source, rows: list[dict], run: int, now: datetime) -> int:
    n = 0
    for v in rows:
        v = {**v, "seen_run": run, "updated_at": now}
        cur = db.get(src.model, v["item_seq"])
        if cur is None:
            db.add(src.model(**v))
        else:
            for k, x in v.items():
                setattr(cur, k, x)
        n += 1
    return n


# ── 배치 ───────────────────────────────────────────────


def _state(db: Session, name: str) -> DrugSync:
    st = db.get(DrugSync, name)
    if st is None:
        st = DrugSync(source=name, run=1, page=1, rows=0)
        db.add(st)
        db.flush()
    return st


def _due(st: DrugSync, now: datetime) -> bool:
    if st.page > 1:  # 바퀴 도는 중
        return True
    fin = st.finished_at
    if fin is None:
        return True
    if fin.tzinfo is None:
        fin = fin.replace(tzinfo=UTC)
    return now - fin >= EVERY


def step(
    db: Session,
    now: datetime | None = None,
    fetch: Fetch | None = None,
    budget_s: float | None = None,
    only: str | None = None,
) -> dict:
    """tick 한 번: 시간 예산 안에서 원천마다 몇 쪽씩. 키가 없으면 아무것도 안 함.

    only: 관리자 '그 구간만 다시'(A1) — 그 원천만, 멈춘 쪽부터 이어 받는다(시각 조건 _due는 보지 않음)."""
    if fetch is None:
        if service_key() is None:
            return {"skipped": "no_key"}
        fetch = http_fetch
    now = now or datetime.now(UTC)
    budget = settings().drug_sync_budget_s if budget_s is None else budget_s
    t0 = time.monotonic()
    out: dict[str, Any] = {}
    for src in SOURCES:
        if only and src.name != only:
            continue
        st = _state(db, src.name)
        if not only and not _due(st, now):
            continue
        pages = 0
        # A1 job_run: 이번 step에서 이 원천이 받은 쪽 범위 · 반영 줄 · 멈춘 쪽(관리자 상태판 '처리 범위 · 반영 건수')
        span: dict[str, Any] = {"from": st.page, "to": None, "added": 0, "done": False, "last": None}
        while time.monotonic() - t0 < budget:
            if st.page == 1:
                st.started_at, st.rows = now, 0
            page = st.page
            try:
                items, total = page_items(_retry(fetch, src.path, page))
                conv = [c for c in (CONVERT[src.name](r) for r in items) if c]
                added = _upsert(db, src, conv, st.run, now)
                if src.name == "usage":
                    places.fill(db, cautions(items))
                st.rows += added
                st.total = total
                last = max(1, math.ceil(total / ROWS))
                done = page >= last or not items
                if done:
                    _finish(db, src, st, now)
                else:
                    st.page += 1
                db.commit()  # 쪽마다 남겨 두어 끊겨도 이어 받는다
                pages += 1
                span.update(to=page, added=span["added"] + added, last=last, done=done)
            except SyncError as e:
                st.last_error, st.last_error_at = str(e), now
                db.commit()
                span.update(error=str(e)[:40], stopped_at=st.page)
                _note(src.name, span)
                if transient(e):
                    # 연결 끊김: 받은 데까지 두고 이 원천은 다음 step에 같은 쪽부터. 다른 원천은 계속
                    out[src.name] = f"retry: {e}"
                    break
                out[src.name] = f"error: {e}"
                return out  # 원천 오류 코드: 이번 실행은 여기까지(다음 실행에 같은 쪽부터)
            except Exception as e:  # 뜻밖 오류: 조용히 끝나지 않게 원천 · 쪽 · 오류 종류를 남기고 올려 보낸다
                db.rollback()
                span.update(error=type(e).__name__[:40], stopped_at=page)
                _note(src.name, span)
                with contextlib.suppress(Exception):  # DB가 끊긴 때는 이 기록도 못 남긴다(실행은 실패로 끝남)
                    st = _state(db, src.name)
                    st.last_error, st.last_error_at = type(e).__name__, now
                    db.commit()
                raise
            if done:
                break
        if pages:
            _note(src.name, span)
        if pages and src.name not in out:
            out[src.name] = {"pages": pages, "page": st.page, "total": st.total, "rows": st.rows}
        if time.monotonic() - t0 >= budget:
            break
    db.commit()
    return out


def _note(source: str, span: dict) -> None:
    """A1: 이번 실행의 원천별 범위를 모으는 곳이 있으면(dana.jobs run_drugs · 관리자 다시 돌리기) 거기에 남긴다"""
    from .history import DRUG_SPANS

    box = DRUG_SPANS.get()
    if box is None:
        return
    prev = box.get(source)
    if prev is None:
        box[source] = dict(span)
        return
    # 같은 실행의 다음 step: 시작 쪽은 처음 것, 끝 쪽 · 반영 줄은 이어 붙임, 오류는 마지막 것
    merged = {**prev, **{k: v for k, v in span.items() if k != "from"}}
    merged["added"] = int(prev.get("added") or 0) + int(span.get("added") or 0)
    if span.get("to") is None:
        merged["to"] = prev.get("to")
    if "error" not in span:
        merged.pop("error", None)
        merged.pop("stopped_at", None)
    box[source] = merged


def _retry(fetch: Fetch, path: str, page: int, tries: int = 3, wait_s: float = 3.0) -> dict:
    """한 쪽을 받을 때 연결 끊김(표본 2차 731쪽에 21번)은 3초·6초 쉬고 다시. 원천 오류 코드 등은 다시 하지 않음"""
    for n in range(tries):
        try:
            return fetch(path, page)
        except SyncError as e:
            if n == tries - 1 or not transient(e):
                raise
            time.sleep(wait_s * (n + 1))
    raise SyncError("다시 받기 실패")  # pragma: no cover


def _finish(db: Session, src: Source, st: DrugSync, now: datetime) -> None:
    if st.total and st.rows >= st.total * KEEP_RATIO:
        db.execute(sa.delete(src.model).where(src.model.seen_run < st.run))
    st.finished_at, st.last_error = now, None
    st.run += 1
    st.page = 1


def status(db: Session) -> list[dict]:
    """운영 확인용: 원천마다 DB 줄 수·원천 전체 건수·진행 쪽·바퀴 시각·마지막 오류(키·주소 없음)"""
    out = []
    for src in SOURCES:
        st = db.get(DrugSync, src.name)
        count = db.execute(sa.select(sa.func.count()).select_from(src.model)).scalar_one()
        iso = lambda t: t.isoformat() if t else None  # noqa: E731
        out.append(
            {
                "source": src.name,
                "rows": count,
                "total": st.total if st else None,
                "run": st.run if st else None,
                "page": st.page if st else None,
                "started_at": iso(st.started_at) if st else None,
                "finished_at": iso(st.finished_at) if st else None,
                "last_error": st.last_error if st else None,
                "last_error_at": iso(st.last_error_at) if st else None,
            }
        )
    return out


# ── 찾기(사용자 요청은 DB에서만) ──────────────────────────────


# 화면 모양 칩(drugs.ts PILL_SHAPES)에서 '기타'를 뺀 것. 나머지 값은 모두 '기타'로 찾는다
MAIN_SHAPES = ("원형", "타원형", "장방형", "사각형", "삼각형", "마름모형")


def _like(s: str) -> str:
    return s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def search(db: Session, q: str, limit: int = 10) -> list[dict]:
    """MD1 자동완성: 두 글자 이상 · 띄어쓰기 무시 · 부분 일치 · 초성만 적으면 초성. 앞이 맞는 것, 짧은 이름 먼저"""
    qs = q.strip()
    if is_chosung(qs.replace(" ", "")):
        k, col = qs.replace(" ", ""), DrugItem.chosung
    else:
        k, col = name_key(qs), DrugItem.name_key
    if len(k) < 2:
        return []
    pat = _like(k)
    rows = db.execute(
        sa.select(DrugItem, DrugPill.image_url)
        .outerjoin(DrugPill, DrugPill.item_seq == DrugItem.item_seq)
        .where(col.like(f"%{pat}%", escape="\\"), DrugItem.canceled.is_(False))
        .order_by(
            sa.case((col.like(f"{pat}%", escape="\\"), 0), else_=1),
            sa.func.length(DrugItem.item_name),
            DrugItem.item_name,
        )
        .limit(limit)
    ).all()
    return [
        {
            "item_seq": r.DrugItem.item_seq,
            "item_name": r.DrugItem.item_name,
            "entp_name": r.DrugItem.entp_name,
            "etc_otc": r.DrugItem.etc_otc,
            "image_url": r.image_url or r.DrugItem.image_url,
        }
        for r in rows
    ]


def identify(
    db: Session,
    mark: str = "",
    shape: str = "",
    colors: list[str] | None = None,
    form: str = "",
    line: str = "",
    limit: int = 30,
) -> list[dict]:
    """MD1b 낱알식별: 아는 것만 넣는다(새긴 글자 · 모양 · 색 여럿 · 제형 · 분할선). 아무것도 없으면 빈 목록"""
    conds: list[sa.ColumnElement[bool]] = []
    pk = print_key(mark)
    if pk:
        conds.append(DrugPill.print_key.like(f"%{_like(pk)}%", escape="\\"))
    if shape == "기타":  # 칩에 없는 모든 모양(표본 2차: 기타·팔각형·육각형·오각형·반원형)
        conds.append(sa.or_(DrugPill.shape.is_(None), DrugPill.shape.not_in(MAIN_SHAPES)))
    elif shape:
        conds.append(DrugPill.shape == shape)
    for c in colors or []:
        # 색1·색2 모두 '노랑, 투명' 같은 섞인 값이 있어 부분 일치
        pat = f"%{_like(c)}%"
        conds.append(sa.or_(DrugPill.color1.like(pat, escape="\\"), DrugPill.color2.like(pat, escape="\\")))
    if form:
        conds.append(DrugPill.form_name.like(f"%{_like(form)}%", escape="\\"))
    if line == "none":
        conds.append(
            sa.and_(sa.func.coalesce(DrugPill.line_front, "") == "", sa.func.coalesce(DrugPill.line_back, "") == "")
        )
    elif line in ("-", "+"):
        conds.append(sa.or_(DrugPill.line_front == line, DrugPill.line_back == line))
    if not conds:
        return []
    rows = db.execute(
        sa.select(DrugPill)
        .outerjoin(DrugItem, DrugItem.item_seq == DrugPill.item_seq)
        .where(*conds, sa.or_(DrugItem.canceled.is_(None), DrugItem.canceled.is_(False)))
        .order_by(sa.func.length(DrugPill.item_name))
        .limit(limit)
    ).scalars()
    return [
        {
            "item_seq": p.item_seq,
            "item_name": p.item_name,
            "entp_name": p.entp_name,
            "image_url": p.image_url,
            "print_front": p.print_front,
            "print_back": p.print_back,
            "shape": p.shape,
            "color": " · ".join(c for c in (p.color1, p.color2) if c),
            "form": p.form_name,
        }
        for p in rows
    ]


def info(db: Session, item_seq: str) -> dict | None:
    """약 정보 보기: 허가 이름 · 업체 · 낱알 사진 · e약은요(있으면). 판단 문구 없이 원문 그대로"""
    item, pill, easy = db.get(DrugItem, item_seq), db.get(DrugPill, item_seq), db.get(DrugEasy, item_seq)
    if item is None and pill is None and easy is None:
        return None
    name = (item or pill or easy).item_name  # type: ignore[union-attr]
    out: dict[str, Any] = {
        "item_seq": item_seq,
        "item_name": name,
        "entp_name": item.entp_name if item else (pill.entp_name if pill else None),
        "etc_otc": item.etc_otc if item else None,
        "image_url": (pill.image_url if pill else None)
        or (item.image_url if item else None)
        or (easy.image_url if easy else None),
        "easy": None,
    }
    if easy:
        out["easy"] = {
            k: getattr(easy, k) for k in ("efcy", "use_method", "atpn_warn", "atpn", "intrc", "se", "deposit")
        }
    return out


USAGE_LIMIT = 30  # 지시문(12/25): 품목명이 검색어로 시작하는 후보 최대 30건


def usage_candidates(db: Session, base: str, limit: int = USAGE_LIMIT) -> list[dict]:
    """처방 약 읽기 lookup(base, ocrName): 함량 뗀 이름(base)으로 시작하는 품목(띄어쓰기 무시, 취소 · 취하 포함).
    반환 모양은 파서(drug_info.js enrichUsage)가 받는 식약처 필드 이름 그대로. 검색어는 바인딩 값으로만 넘긴다"""
    k = name_key(base or "")
    if len(k) < 2:
        return []
    rows = db.execute(
        sa.select(DrugUsage)
        .where(DrugUsage.name_key.like(f"{_like(k)}%", escape="\\"))
        .order_by(sa.func.length(DrugUsage.item_name), DrugUsage.item_name)
        .limit(max(1, min(limit, USAGE_LIMIT)))
    ).scalars()
    return [
        {
            "ITEM_NAME": u.item_name,
            "ITEM_SEQ": u.item_seq,
            "UD_DOC_DATA": u.ud_text or "",
            "CANCEL_NAME": u.cancel_name or "",
        }
        for u in rows
    ]


# ── 약 이름 사전(OCR 이름 맞추기, 폰이 주 1회 받음) ──────────────────

_DICT: dict[str, bytes] = {}
_DICT_KEEP = 4  # 전체 판 · 시험 가구 판 · 관리자 내려받기 판이 번갈아 와도 다시 만들지 않게


def dict_etag(db: Session, fix: dict | None = None, place: str | None = None) -> str:
    """place = 아픈 곳 말의 판(places.stamp). 스위치가 켜진 폰에만 붙는다.
    제품 허가 원천의 마지막 한 바퀴 끝난 시각(+ 교정표 판). 아직 한 바퀴도 안 돌았으면 'none'.
    교정표가 없으면 예전 모양 그대로(받아 둔 폰이 다시 받지 않게), 있으면 '"시각.f판"'"""
    st = db.get(DrugSync, "item")
    fin = st.finished_at if st else None
    base = "none"
    if fin is not None:
        if fin.tzinfo is None:
            fin = fin.replace(tzinfo=UTC)
        base = str(int(fin.timestamp()))
    return '"' + base + (f".f{fix['v']}" if fix else "") + (f".p{place}" if place else "") + '"'


def dict_gz(db: Session, etag: str, fix: dict | None = None, *, place: bool = False) -> bytes:
    """drug_item 전부(만료·취하 포함)를 [item_seq, name_key, item_name, edi_code, canceled] 배열로, gzip.
    교정표(A5)가 있으면 fix 칸에 같이 싣는다(옛 폰은 모르는 칸이라 무시).
    같은 판(ETag)이면 한 번 만든 압축본을 다시 쓴다. 사진에서 읽은 글은 받지 않는다(서버는 사전만 줌)"""
    hit = _DICT.get(etag)
    if hit is not None:
        return hit
    gz = gzip.compress(
        json.dumps(dict_body(db, fix, place=place), ensure_ascii=False, separators=(",", ":")).encode(), 6, mtime=0
    )
    while len(_DICT) >= _DICT_KEEP:
        _DICT.pop(next(iter(_DICT)))
    _DICT[etag] = gz
    return gz


def dict_body(db: Session, fix: dict | None = None, *, place: bool = False) -> dict:
    cols = (DrugItem.item_seq, DrugItem.name_key, DrugItem.item_name, DrugItem.edi_code, DrugItem.canceled)
    rows = db.execute(sa.select(*cols).order_by(DrugItem.item_seq)).all()
    st = db.get(DrugSync, "item")
    fin = st.finished_at if st else None
    if fin is not None and fin.tzinfo is None:
        fin = fin.replace(tzinfo=UTC)
    body: dict = {
        "v": 1,
        "updated_at": fin.astimezone(KST).isoformat(timespec="seconds") if fin else None,
        "items": [[r[0], r[1], r[2], r[3] or None, 1 if r[4] else 0] for r in rows],
    }
    if fix:
        body["fix"] = fix
    if place:  # 아픈 곳 말 · 병에 이은 말 · 약의 말(옛 폰은 모르는 칸이라 무시)
        body["places"] = places.payload(db, [r[0] for r in rows])
    return body
