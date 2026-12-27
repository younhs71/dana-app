"""식약처 공공데이터 4종 표본 받기(서버 배치 전 확인용). 표준 라이브러리와 서버의 글 읽기 규칙(dana.place_text)만.

받은 줄은 저장하지 않고 통계만 작업 요약에 적는다: 전체 건수 · 받은 쪽·줄 · 필드 이름 · 빈 칸 비율 · 모양·색 같은 값 분포.
인증키는 환경변수(DANA_DATA_GO_KR_KEY, GitHub 비밀값)에서만 읽고 어디에도 찍지 않는다. 오류도 종류·코드만 적는다.
쓰는 법: python drug_sample.py <분>
"""

import collections
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "apps/server"))
from dana import place_first, place_text  # noqa: E402

BASE = "https://apis.data.go.kr/1471000"
SOURCES = [
    ("item 제품 허가 목록", "DrugPrdtPrmsnInfoService08/getDrugPrdtPrmsnInq08", 0.25),
    ("pill 낱알식별", "MdcinGrnIdntfcInfoService03/getMdcinGrnIdntfcInfoList03", 0.2),
    ("easy e약은요", "DrbEasyDrugInfoService/getDrbEasyDrugList", 0.1),
    ("detail 허가 상세(주의사항 글)", "DrugPrdtPrmsnInfoService08/getDrugPrdtPrmsnDtlInq08", 0.45),
]
VALUE_FIELDS = {"DRUG_SHAPE", "COLOR_CLASS1", "COLOR_CLASS2", "FORM_CODE_NAME", "LINE_FRONT", "LINE_BACK", "CANCEL_NAME",
                "ETC_OTC_CODE", "ETC_OTC_NAME", "SPCLTY_PBLC"}

# 주의사항 글(NB_DOC_DATA): 서버 배치와 같은 규칙(dana.place_text)으로 말을 뽑아 본 결과만 센다(약 이름 · 글은 적지 않음)
DOC_FIELD = "NB_DOC_DATA"
MATCH = place_text.build((w.code, w.doc) for w in place_first.FIRST_WORDS)
NAMES = {w.code: w.name for w in place_first.FIRST_WORDS}


def doc_stats(row: dict, c: collections.Counter, packs: collections.Counter) -> None:
    kind = str(row.get("ETC_OTC_CODE") or "-")
    part = place_text.side_effects(str(row[DOC_FIELD]))
    c[f"{kind} 글 있음"] += 1
    if part is None:
        c[f"{kind} 이상반응 부분 못 찾음"] += 1
        return
    got = MATCH.read(part)
    packs[json.dumps(got)] += 1
    c[f"{kind} 말 {min(len(got), 30) // 5 * 5}개대"] += 1
    for code, often in got:
        c[f"말: {NAMES[code]}"] += 1
        c[f"흔함: {NAMES[code]}"] += often


def key() -> str:
    k = os.environ.get("DANA_DATA_GO_KR_KEY", "").strip()
    if not k:
        sys.exit("인증키(DANA_DATA_GO_KR_KEY)가 없어요")
    return urllib.parse.unquote(k) if "%" in k else k


def fetch(path: str, page: int, k: str) -> dict:
    q = urllib.parse.urlencode({"serviceKey": k, "pageNo": page, "numOfRows": 100, "type": "json"})
    req = urllib.request.Request(f"{BASE}/{path}?{q}", headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:  # noqa: S310
            raw = r.read()
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code}") from None
    except Exception as e:  # noqa: BLE001
        raise RuntimeError(type(e).__name__) from None
    try:
        return json.loads(raw)
    except ValueError:
        m = re.search(rb"<returnReasonCode>(\d+)</returnReasonCode>|<resultCode>(\w+)</resultCode>", raw)
        raise RuntimeError(f"원천 오류 {(m.group(1) or m.group(2)).decode() if m else '응답 형식'}") from None


def items_of(data: dict) -> tuple[list[dict], int]:
    root = data.get("response", data)
    code = str((root.get("header") or {}).get("resultCode", "00"))
    if code not in ("00", "0"):
        raise RuntimeError(f"원천 오류 {code}")
    body = root.get("body") or {}
    items = body.get("items") or []
    if isinstance(items, dict):
        items = items.get("item") or []
    if isinstance(items, dict):
        items = [items]
    return list(items), int(body.get("totalCount") or 0)


def main() -> None:
    minutes = float(sys.argv[1]) if len(sys.argv) > 1 else 60
    k = key()
    out = [f"# 식약처 공공데이터 표본({minutes:.0f}분)\n", "받은 줄은 저장하지 않았고 통계만 적었어요.\n"]
    for name, path, share in SOURCES:
        until = time.monotonic() + minutes * 60 * share
        page, rows, total, errors = 1, 0, 0, collections.Counter()
        fields: collections.Counter = collections.Counter()
        filled: collections.Counter = collections.Counter()
        values: dict[str, collections.Counter] = collections.defaultdict(collections.Counter)
        docs: collections.Counter = collections.Counter()
        packs: collections.Counter = collections.Counter()
        t0 = time.monotonic()
        while time.monotonic() < until:
            try:
                items, total = items_of(fetch(path, page, k))
            except RuntimeError as e:
                errors[str(e)] += 1
                # 연결 끊김은 잠깐 쉬고 같은 쪽을 다시(서버 배치와 같은 방식). 원천 오류 코드나 너무 잦으면 멈춤
                if str(e).startswith("원천 오류") or sum(errors.values()) >= 30:
                    break
                time.sleep(min(30, 3 * errors[str(e)]))
                continue
            for it in items:
                rows += 1
                if it.get(DOC_FIELD):
                    doc_stats(it, docs, packs)
                for f, v in it.items():
                    fields[f] += 1
                    if v not in (None, "", " "):
                        filled[f] += 1
                        if f.upper() in VALUE_FIELDS:
                            values[f.upper()][str(v).strip()] += 1
            if not items or page * 100 >= total:
                break
            page += 1
        secs = time.monotonic() - t0
        out.append(f"\n## {name}\n")
        out.append(f"- 전체 건수(totalCount): **{total:,}** · 받은 줄: {rows:,} · 쪽: {page} · 걸린 시간: {secs/60:.1f}분")
        if rows and secs:
            out.append(f"- 쪽당 평균: {secs/max(page,1):.2f}초 → 전체 한 바퀴 예상: {total/100*secs/max(page,1)/60:.0f}분 · 호출 {total//100+1:,}번")
        if errors:
            out.append(f"- 오류: {dict(errors)}")
        if rows:
            out.append("\n| 필드 | 채워진 비율 |\n|---|---|")
            for f, n in sorted(fields.items()):
                out.append(f"| `{f}` | {filled[f] / n:.0%} |")
        if docs:
            out.append(f"\n주의사항 글: {dict(docs.most_common())}")
            out.append(f"\n서로 다른 말 묶음: {len(packs):,}가지(가장 많은 것 {packs.most_common(1)[0][1]:,}번)")
        for f, c in sorted(values.items()):
            top = ", ".join(f"{v} {n}" for v, n in c.most_common(20))
            out.append(f"\n- `{f}` 값(많은 순 20): {top}")
    text = "\n".join(out) + "\n"
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as fp:
            fp.write(text)
    print(text)


if __name__ == "__main__":
    main()
