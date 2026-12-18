#!/usr/bin/env python3
"""vitest 결과(JSON)·pytest 결과(junit xml)를 시나리오 ID별로 모아 시나리오 csv의 결과 칸을 채운다.

규칙
- 화면 시험(vitest): 시험 이름(describe 제목 + it 제목)에 적힌 시나리오 ID(UT-/IT-/US-/CC- 로 시작, 예: UT-MN7-01)를 찾는다.
- 서버 시험(pytest): 함수 위의 `@pytest.mark.scenario("UT-SV-03")` 표시를 junit xml의 scenario 속성에서 읽는다(apps/server/tests/conftest.py).
- 수행 방법이 '자동'이고 판정 증거가 캡처 비교(Playwright)가 아닌 행만 채운다. 폐기 행은 건드리지 않는다.
- 같은 ID가 붙은 시험이 모두 통과해야 '통과', 하나라도 실패면 '실패'. 건너뜀만 있으면 그대로 둔다.
- csv에 없는 ID는 목록으로 알린다(--strict면 실패 종료). 추측해서 채우지 않는다.
- 새 칸 '연결된 시험'에 파일과 제목을 적어, 사람이 ID 없이도 무엇을 시험하는지 본다.

사용 예(저장소 루트)
  cd apps/mobile/web && npx vitest run --reporter=json --outputFile=/tmp/vitest.json
  cd apps/server && python -m pytest -q --junitxml=/tmp/pytest.xml
  python3 scripts/test_results_to_scenarios.py --vitest /tmp/vitest.json --pytest /tmp/pytest.xml \
      --in docs/다나_테스트시나리오_v4.7.csv --out docs/다나_테스트시나리오_v4.7.csv \
      --commit <앱 판 커밋> --date 2026-12-13 --runner CI --evidence "Actions run <번호>" --reset-auto
"""

import argparse
import csv
import json
import re
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict

ID_RE = re.compile(r"\b(?:UT|IT|US|CC)-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+")
LINK_COL = "연결된 시험"


def collect(path, root_marker="apps/mobile/web/"):
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    found = defaultdict(list)  # id -> [(status, file, title)]
    for f in data["testResults"]:
        name = f["name"]
        short = name.split(root_marker, 1)[-1] if root_marker in name else name
        for t in f["assertionResults"]:
            full = " ".join(t.get("ancestorTitles", []) + [t["title"]])
            for i in set(ID_RE.findall(full)):
                found[i].append((t["status"], short, t["title"]))
    return found


def collect_pytest(path, found):
    """junit xml의 testcase별 scenario 속성(여러 개 가능) → found[id]. 상태는 vitest와 같은 낱말로 맞춘다."""
    for case in ET.parse(path).getroot().iter("testcase"):
        ids = {p.get("value") for p in case.iter("property") if p.get("name") == "scenario"}
        if not ids:
            continue
        if case.find("failure") is not None or case.find("error") is not None:
            st = "failed"
        elif case.find("skipped") is not None:
            st = "skipped"
        else:
            st = "passed"
        mod = case.get("classname", "").replace(".", "/")
        short = f"apps/server/{mod}.py"
        for i in ids:
            found[i].append((st, short, case.get("name", "")))


def pct(n, d):
    return f"{n / d * 100:.1f}%" if d else "-"


def table(rows, key):
    groups = defaultdict(lambda: defaultdict(int))
    for r in rows:
        g = r[key] or "-"
        groups[g]["합계"] += 1
        groups[g][r["결과"]] += 1
    out = ["| 구분 | 합계 | 통과 | 실패 | 미수행 | 폐기 | 통과율(폐기 제외) |", "|---|---|---|---|---|---|---|"]
    tot = defaultdict(int)
    for g in sorted(groups):
        v = groups[g]
        rate = pct(v["통과"], v["합계"] - v["폐기"])
        out.append(f"| {g} | {v['합계']} | {v['통과']} | {v['실패']} | {v['미수행']} | {v['폐기']} | {rate} |")
        for k, n in v.items():
            tot[k] += n
    rate = pct(tot["통과"], tot["합계"] - tot["폐기"])
    out.append(
        f"| **전체** | {tot['합계']} | {tot['통과']} | {tot['실패']} | {tot['미수행']} | {tot['폐기']} | {rate} |"
    )
    return "\n".join(out)


def write_progress(a, rows):
    head = ""
    if a.progress_head:
        with open(a.progress_head, encoding="utf-8") as fh:
            head = fh.read()
    reasons = defaultdict(int)
    for r in rows:
        if r["결과"] == "미수행":
            reasons[r["결과 비고"] or "(사유 없음)"] += 1
    lines = [head.rstrip(), "", "## 미수행 사유"]
    lines += [f"- {k}: {n}건" for k, n in sorted(reasons.items(), key=lambda x: -x[1])]
    lines += ["", "### 수행 방법별", "", table(rows, "수행 방법"), "", "### 묶음별", "", table(rows, "묶음"), ""]
    lines += [
        "## 통과·실패로 채운 시험(화면 이름과 한 줄 제목으로 읽는 표)",
        "",
        "| ID | 화면 | 무엇을 시험하나 | 결과 | 연결된 시험 |",
        "|---|---|---|---|---|",
    ]
    for r in rows:
        if r["결과"] in ("통과", "실패"):
            link = r[LINK_COL].replace("|", "/")
            title = r["한 줄 제목"].replace("|", "/")
            lines.append(f"| {r['ID']} | {r['화면 이름']} | {title} | {r['결과']} | {link} |")
    with open(a.progress, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--vitest", help="vitest --reporter=json 결과 파일")
    ap.add_argument("--pytest", help="pytest --junitxml 결과 파일")
    ap.add_argument("--in", dest="src", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--commit", required=True)
    ap.add_argument("--date", required=True)
    ap.add_argument("--runner", default="CI")
    ap.add_argument("--evidence", default="")
    ap.add_argument(
        "--reset-auto", action="store_true", help="수행자가 같은 값인데 이번 결과에 없는 행은 미수행으로 되돌린다"
    )
    ap.add_argument("--reset-from", default="CI", help="--reset-auto가 되돌릴 이전 수행자 값")
    ap.add_argument("--screens", help="화면 추적표 csv(화면ID,제목): 있으면 '화면 이름' 칸을 채운다")
    ap.add_argument("--progress", help="진척률 md를 이 경로에 쓴다(표만, 머리말은 --progress-head 파일)")
    ap.add_argument("--progress-head", help="진척률 md 맨 위에 붙일 글 파일")
    ap.add_argument("--unpaired", help="짝이 없는 자동 항목(결과 미수행·캡처 비교 아님)을 이 csv로 남긴다")
    ap.add_argument("--strict", action="store_true")
    a = ap.parse_args()

    if not (a.vitest or a.pytest):
        ap.error("--vitest 또는 --pytest 중 하나는 필요하다")
    found = collect(a.vitest) if a.vitest else defaultdict(list)
    if a.pytest:
        collect_pytest(a.pytest, found)
    with open(a.src, encoding="utf-8-sig", newline="") as fh:
        rd = csv.DictReader(fh)
        cols = list(rd.fieldnames)
        rows = list(rd)
    if LINK_COL not in cols:
        cols.append(LINK_COL)
    names = {}
    if a.screens:
        with open(a.screens, encoding="utf-8-sig", newline="") as fh:
            names = {x["화면ID"]: x["제목"] for x in csv.DictReader(fh)}
    for c in ("한 줄 제목", "화면 이름"):  # 사람이 ID 없이 읽도록 ID 바로 옆에 둔다
        if c not in cols:
            cols.insert(cols.index("ID") + 1, c)
    for r in rows:
        scr = r["화면(B4 v4.2)"]
        r["화면 이름"] = names.get(scr) or r.get("화면 이름") or "공통(화면 없음)"
        step, exp = r["입력·절차"].strip(), r["기대 결과"].strip()
        r["한 줄 제목"] = (f"{step} → {exp}" if exp else step)[:70]
    known = {r["ID"] for r in rows}
    unknown = sorted(set(found) - known)
    stats = defaultdict(int)
    for r in rows:
        r.setdefault(LINK_COL, "")
        if r["ID"] in found:
            r[LINK_COL] = " / ".join(sorted({f"{f} · {t}" for _, f, t in found[r["ID"]]}))
        if r["결과"] == "폐기":
            continue
        capture = r["판정 증거"].startswith("Playwright")
        if r["ID"] in found and r["수행 방법"] == "자동" and not capture:
            sts = [s for s, _, _ in found[r["ID"]]]
            if "failed" in sts:
                res = "실패"
            elif all(s == "passed" for s in sts):
                res = "통과"
            else:
                continue
            r.update(
                {
                    "결과": res,
                    "수행일": a.date,
                    "앱 판(커밋)": a.commit,
                    "수행자": a.runner,
                    "증거 위치": a.evidence,
                    "결과 비고": "" if res == "통과" else "시험 실패",
                }
            )
            stats[res] += 1
        elif a.reset_auto and r["수행자"] in (a.runner, a.reset_from) and r["결과"] in ("통과", "실패"):
            r.update(
                {
                    "결과": "미수행",
                    "수행일": "",
                    "앱 판(커밋)": "",
                    "수행자": "",
                    "증거 위치": "",
                    "결과 비고": "근거 없음(시험 파일에 시나리오 ID 연결 없음)",
                }
            )
            stats["되돌림"] += 1
    with open(a.out, "w", encoding="utf-8-sig", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)
    if a.progress:
        write_progress(a, rows)
    if a.unpaired:
        keep = ["ID", "화면 이름", "한 줄 제목", "묶음", "우선", "결과 비고"]
        with open(a.unpaired, "w", encoding="utf-8-sig", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(keep)
            for r in rows:
                if r["수행 방법"] == "자동" and r["결과"] == "미수행" and not r["판정 증거"].startswith("Playwright"):
                    w.writerow([r[k] for k in keep])
    print(dict(stats))
    if unknown:
        print("csv에 없는 ID:", ", ".join(unknown))
        if a.strict:
            sys.exit(1)


if __name__ == "__main__":
    main()
