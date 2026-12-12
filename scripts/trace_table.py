"""화면 ID 추적표(APP-CMN-10, 개발계획서 v4.0 B0): 화면 ID ↔ 프로그램 ID ↔ 구현 파일 ↔ 시험 ↔ 기준 그림.

묶음마다 다시 돌려 docs/trace/다나_화면추적표_v4.0.csv 를 갱신한다(승인일 · 비고 칸은 사람이 적은 값을 지킨다).
쓰는 법: python3 scripts/trace_table.py --tests <다나_시험묶음배정_v4.0.csv> [--before <변경 전 캡처 폴더>]
  시험묶음배정 csv는 드라이브 40_개발(저장소 밖)에 있다.
"""

import argparse
import csv
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROGRAMS = ROOT / "docs/다나_프로그램목록_v4.1.csv"
OUT = ROOT / "docs/trace/다나_화면추적표_v4.0.csv"
BASELINE = ROOT / "apps/mobile/web/tests/visual/baseline"
COLS = [
    "화면ID",
    "제목",
    "프로그램ID",
    "구분",
    "묶음",
    "구현 파일(착수 때 확정)",
    "시험 시나리오",
    "자동",
    "에뮬레이터",
    "실기기",
    "변경 전 캡처(B0)",
    "기준 그림",
    "기준 그림 승인일",
    "비고",
]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--tests", required=True)
    ap.add_argument("--before", default="")
    a = ap.parse_args()
    tests: dict[str, list[tuple[str, str]]] = defaultdict(list)
    with open(a.tests, encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            tests[r["화면(B4 v4.2)"].strip()].append((r["ID"], r["수행 방법"]))
    keep: dict[str, dict] = {}
    if OUT.exists():
        with open(OUT, encoding="utf-8-sig") as f:
            keep = {r["화면ID"]: r for r in csv.DictReader(f)}
    before = {p.stem for p in Path(a.before).glob("*.png")} if a.before else set()
    rows = []
    with open(PROGRAMS, encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            if not r["프로그램ID"].startswith("APP-") or r["프로그램ID"].startswith("APP-CMN"):
                continue
            sid = r["화면·대상"].strip()
            t = tests.get(sid, [])
            old = keep.get(sid, {})
            rows.append(
                {
                    "화면ID": sid,
                    "제목": r["이름"],
                    "프로그램ID": r["프로그램ID"],
                    "구분": r["구분"],
                    "묶음": r["묶음"],
                    "구현 파일(착수 때 확정)": r["현재 파일·위치(착수 때 확정)"],
                    "시험 시나리오": " ".join(i for i, _ in t),
                    "자동": sum(m == "자동" for _, m in t),
                    "에뮬레이터": sum(m == "에뮬레이터" for _, m in t),
                    "실기기": sum(m == "실기기" for _, m in t),
                    "변경 전 캡처(B0)": "있음" if sid in before else old.get("변경 전 캡처(B0)", ""),
                    "기준 그림": "있음" if (BASELINE / f"{sid}.png").exists() else "",
                    "기준 그림 승인일": old.get("기준 그림 승인일", ""),
                    "비고": old.get("비고", ""),
                }
            )
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, COLS)
        w.writeheader()
        w.writerows(rows)
    print(f"화면 {len(rows)}줄 → {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
