#!/usr/bin/env python3
"""다나 데이터 구조 · 약 흐름 그래프를 저장소에서 뽑아 HTML 한 장으로 만든다(읽기 전용, 새 의존성 없음).

읽는 곳(손으로 옮기지 않는다):
  - docs/model/다나_데이터사전_v*.md       '## 테이블' 표 → 표 이름·묶음·설명·폰에 둠
  - docs/model/다나_데이터사전_v*_컬럼.csv  칸 목록 · 형식 · 보호 코드 · FK(제약·키 칸)
  - docs/다나_프로그램목록_v*.csv          프로그램 ID가 실제 있는지
  - scripts/ontology/flow.json            약 흐름 7단계의 사람이 정한 연결(표·프로그램·파일)

쓰기: docs/ontology/다나_데이터_약흐름_그래프_v4.0.html (--out 으로 바꿈)

  python3 -I scripts/ontology/ontology_graph.py            # 만들기
  python3 -I scripts/ontology/ontology_graph.py --check    # 어긋남만 검사(파일 안 씀, 어긋나면 종료 코드 1)

--check가 보는 것: 흐름의 표 이름 · 파일 경로 · 프로그램 ID가 실제와 같은가, FK가 없는 표를 가리키지 않나.
사람 이름 · 약 이름 · 기록 값은 읽지 않는다(표·칸 이름과 설명 글만).
"""

from __future__ import annotations

import argparse
import csv
import glob
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
AUDIT_COLS = {"created_by", "updated_by", "updated_device"}
OWNER_COL = "person_id"


def _latest(pattern: str) -> Path:
    """'..._v4.16.md' 같은 이름 중 판이 가장 높은 것."""
    files = glob.glob(str(ROOT / pattern))
    if not files:
        sys.exit(f"[오류] 파일이 없음: {pattern}")

    def ver(p: str) -> tuple[int, ...]:
        m = re.findall(r"_v(\d+)\.(\d+)", p)
        return tuple(int(x) for x in m[-1]) if m else (0,)

    return Path(max(files, key=ver))


def read_tables(md: Path) -> dict[str, dict]:
    """데이터 사전 '## 테이블' 표. 같은 표가 두 번 나오면 먼저 나온 줄을 쓴다."""
    out: dict[str, dict] = {}
    on = False
    for line in md.read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            on = line.strip() == "## 테이블"
            continue
        if not on or not line.startswith("|"):
            continue
        c = [x.strip() for x in line.strip().strip("|").split("|")]
        if len(c) < 9 or c[0] in ("표", "---") or set(c[0]) <= {"-"}:
            continue
        name = c[0]
        if name in out:
            continue
        out[name] = {
            "name": name, "ko": c[1], "group": c[2], "status": c[3], "common": c[4],
            "phone": c[5], "desc": c[6], "exception": c[7], "when": c[8],
        }
    return out


def read_columns(csv_path: Path) -> list[dict]:
    with csv_path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def build_model() -> dict:
    md = _latest("docs/model/다나_데이터사전_v*.md")
    cols_csv = _latest("docs/model/다나_데이터사전_v*_컬럼.csv")
    rows = read_columns(cols_csv)
    tables = read_tables(md)

    cols: dict[str, list[dict]] = {}
    for r in rows:
        cols.setdefault(r["표"], []).append(r)

    nodes = []
    for name in sorted(set(tables) | set(cols)):
        t = tables.get(name)
        cl = cols.get(name, [])
        # '있음'이 아닌 칸(새·DB에 없음)만 있는 표는 계획 표
        planned = not cl or (t is not None and t["status"].startswith("새") and not cl)
        nodes.append({
            "id": name,
            "ko": t["ko"] if t else name,
            "group": t["group"] if t else "기타(표 목록에 없음)",
            "status": t["status"] if t else "있음",
            "phone": (t["phone"] if t else "N") or "N",
            "desc": t["desc"] if t else "",
            "when": t["when"] if t else "",
            "planned": planned,
            "ncols": len(cl),
            "cols": [
                {"n": c["칸"], "ko": c["한글 뜻"], "t": c["형식"], "req": c["필수"] == "Y",
                 "key": c["제약·키"], "prot": c["보호"], "st": c["상태"]}
                for c in cl
            ],
        })

    ids = {n["id"] for n in nodes}
    edges: dict[tuple[str, str], dict] = {}
    broken = []
    for r in rows:
        key = r["제약·키"]
        m = re.search(r"FK\s+([a-z_]+)\.([a-z_]+)", key)
        if not m:
            continue
        src, col, dst = r["표"], r["칸"], m.group(1)
        if dst not in ids:
            broken.append(f"{src}.{col} → {dst}(없는 표)")
            continue
        kind = "audit" if col in AUDIT_COLS else "owner" if col == OWNER_COL else "fk"
        e = edges.setdefault((src, dst), {"s": src, "t": dst, "cols": [], "kind": kind})
        e["cols"].append(col)
        # 같은 표 쌍에 여러 종류가 섞이면 더 강한 쪽(fk > owner > audit)으로
        order = {"fk": 0, "owner": 1, "audit": 2}
        if order[kind] < order[e["kind"]]:
            e["kind"] = kind
    return {
        "dictionary": md.name,
        "columns": cols_csv.name,
        "nodes": nodes,
        "edges": sorted(edges.values(), key=lambda e: (e["s"], e["t"])),
        "broken_fk": broken,
    }


def build_flow(model: dict) -> tuple[dict, list[str]]:
    flow = json.loads((ROOT / "scripts/ontology/flow.json").read_text(encoding="utf-8"))
    prog_csv = _latest("docs/다나_프로그램목록_v*.csv")
    with prog_csv.open(encoding="utf-8-sig", newline="") as f:
        prog = {r["프로그램ID"]: r for r in csv.DictReader(f)}
    ids = {n["id"] for n in model["nodes"]}
    problems: list[str] = []
    steps = []
    for s in flow["steps"]:
        for t, role in s["tables"]:
            if t not in ids:
                problems.append(f"[{s['name']}] 없는 표: {t}")
            if role not in ("R", "W"):
                problems.append(f"[{s['name']}] 표 역할은 R/W: {t}")
        for f in s["files"]:
            if not (ROOT / f).exists():
                problems.append(f"[{s['name']}] 없는 파일: {f}")
        for p in s["programs"]:
            if p not in prog:
                problems.append(f"[{s['name']}] 없는 프로그램 ID: {p}")
        steps.append({
            **s,
            "programs": [{"id": p, "name": prog[p]["이름"] if p in prog else "(없음)"} for p in s["programs"]],
        })
    return {"steps": steps, "program_list": prog_csv.name}, problems


def render(model: dict, flow: dict) -> str:
    tpl = (ROOT / "scripts/ontology/template.html").read_text(encoding="utf-8")
    data = json.dumps({"model": model, "flow": flow}, ensure_ascii=False).replace("</", "<\\/")
    return tpl.replace("/*__DATA__*/null", data)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="docs/ontology/다나_데이터_약흐름_그래프_v4.0.html")
    ap.add_argument("--check", action="store_true", help="어긋남만 검사하고 파일은 쓰지 않는다")
    a = ap.parse_args()

    model = build_model()
    flow, problems = build_flow(model)
    problems += [f"FK 대상 없음: {b}" for b in model["broken_fk"]]
    n_edge = sum(1 for e in model["edges"] if e["kind"] == "fk")
    print(f"표 {len(model['nodes'])} · 관계(FK, 사람 소유·감사 제외) {n_edge} · 흐름 {len(flow['steps'])}단계 "
          f"· 사전 {model['dictionary']}")
    for p in problems:
        print("어긋남:", p)
    if a.check:
        return 1 if problems else 0
    if problems:
        print("어긋남이 있어 그래프에 '어긋남' 표시를 남기고 만든다.")
    flow["problems"] = problems
    out = ROOT / a.out
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(render(model, flow), encoding="utf-8")
    print("쓴 곳:", out.relative_to(ROOT))
    return 0


if __name__ == "__main__":
    sys.exit(main())
