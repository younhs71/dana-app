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
            "name": name,
            "ko": c[1],
            "group": c[2],
            "status": c[3],
            "common": c[4],
            "phone": c[5],
            "desc": c[6],
            "exception": c[7],
            "when": c[8],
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
        nodes.append(
            {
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
                    {
                        "n": c["칸"],
                        "ko": c["한글 뜻"],
                        "t": c["형식"],
                        "req": c["필수"] == "Y",
                        "key": c["제약·키"],
                        "prot": c["보호"],
                        "st": c["상태"],
                    }
                    for c in cl
                ],
            }
        )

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
        steps.append(
            {
                **s,
                "programs": [{"id": p, "name": prog[p]["이름"] if p in prog else "(없음)"} for p in s["programs"]],
            }
        )
    return {"steps": steps, "program_list": prog_csv.name}, problems


def build_concepts(model: dict) -> tuple[dict, list[str]]:
    """docs/model/ontology.json(원본)을 읽고 표·개념 id가 실제와 맞는지 본다."""
    onto = json.loads((ROOT / "docs/model/ontology.json").read_text(encoding="utf-8"))
    ids = {n["id"] for n in model["nodes"]}
    cids = {c["id"] for c in onto["concepts"]}
    lids = {n["id"] for n in onto["lineage"]["nodes"]}
    problems = []
    for c in onto["concepts"]:
        problems += [f"개념 {c['id']}: 없는 표 {t}" for t in c["tables"] if t not in ids]
    for r in onto["relations"]:
        problems += [f"관계 {r['s']}→{r['t']}: 없는 개념 {x}" for x in (r["s"], r["t"]) if x not in cids]
    for n in onto["lineage"]["nodes"]:
        if n.get("concept") and n["concept"] not in cids:
            problems.append(f"흐름 {n['id']}: 없는 개념 {n['concept']}")
    for a, b in onto["lineage"]["edges"]:
        problems += [f"흐름 선 {a}→{b}: 없는 노드 {x}" for x in (a, b) if x not in lids]
    dyn = onto.get("dynamics", {})
    for st in dyn.get("states", []):
        vals = {v["id"] for v in st["values"]}
        if st["concept"] not in cids:
            problems.append(f"상태 {st['concept']}: 없는 개념")
        for m in st["moves"]:
            problems += [f"상태 {st['concept']}: 없는 값 {x}" for x in (m["from"], m["to"]) if x not in vals]
    for p in dyn.get("processes", []):
        problems += [f"프로세스 {p['id']}: 없는 개념 {t}" for x in p["steps"] for t in x["touch"] if t not in cids]
    return onto, problems


def mermaid(onto: dict) -> str:
    cn = {c["id"]: c for c in onto["concepts"]}
    out = [
        "# 다나 온톨로지 (자동 생성 — 원본: docs/model/ontology.json)",
        "",
        "> 의료 추론 관계 없음. 개념은 실제 DB 표에 있는 것만.",
        "> 직접 고치지 말고 원본 JSON을 고친 뒤 스크립트를 다시 돌린다.",
        "",
        "## 개념과 관계",
        "",
        "```mermaid",
        "graph LR",
    ]
    out += [f'  {c["id"]}["{c["ko"]}<br/>{", ".join(c["tables"])}"]' for c in onto["concepts"]]
    out += [f"  {r['s']} -->|{r['p']}| {r['t']}" for r in onto["relations"]]
    out += ["```", "", "## 약 데이터 흐름(리니지)", "", "```mermaid", "graph LR"]
    for n in onto["lineage"]["nodes"]:
        w = f"<br/>{n['where']}" if n.get("where") else ""
        extra = f"<br/>({', '.join(cn[n['concept']]['tables'])})" if n.get("concept") else ""
        out.append(f'  {n["id"]}["{n["ko"]}{w}{extra}"]')
    out += [f"  {a} --> {b}" for a, b in onto["lineage"]["edges"]]
    out += ["```", ""]
    dyn = onto.get("dynamics")
    if dyn:  # v4.2: 상태 변화 · 프로세스(회원 · 초대 · 폰 · 동의부터)
        out += ["## 상태 변화", ""]
        for st in dyn.get("states", []):
            out += [f"### {st['ko']} ({st['concept']})", "", "```mermaid", "stateDiagram-v2"]
            out += [f"  {v['id']}: {v['ko']}" for v in st["values"]]
            out += [f"  {m['from']} --> {m['to']}: {m['when'].replace(':', ' ')}" for m in st["moves"]]
            out += ["```", ""]
        out += ["## 프로세스", ""]
        for p in dyn.get("processes", []):
            out += [f"### {p['id']} {p['ko']}", ""]
            out += ["| 순서 | 누가 | 화면 | 하는 일 | 요청 | 바뀌는 개념 |", "|---|---|---|---|---|---|"]
            for x in p["steps"]:
                touch = ", ".join(cn[t]["ko"] for t in x["touch"])
                out.append(f"| {x['n']} | {x['who']} | {x['screen']} | {x['does']} | {x.get('api', '-')} | {touch} |")
            out.append("")
    return "\n".join(out)


GRADE_W = {"상": 3, "중": 2, "하": 1}
CLOSED = ("종결",)
NOT_OPEN = ("종결", "방침 확정(미개발)")


def _snapshot_defects(csv_path: Path) -> list[dict]:
    """결함대장(드라이브 50_테스트 최신판)에서 추적에 필요한 칸만 뽑는다. 결함 내용은 앞 90자만."""
    with csv_path.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    return [
        {
            "id": r["ID"],
            "grade": r["등급"],
            "status": r["상태"],
            "bundle": r["묶음"],
            "screens_raw": r["화면(B4 v4.2)"],
            "scenario": r["시나리오 ID"],
            "pr": r["수정 PR"],
            "title": re.sub(r"\s+", " ", r["결함 내용"])[:90],
            "found": r["시험 일시"][:16],
        }
        for r in rows
    ]


def build_trace(model: dict, defects_csv: Path | None, flow: dict) -> tuple[dict, list[str]]:
    """화면 → 프로그램 → 파일 · 시험 항목 · 결함. 근거: 추적표 · 프로그램 목록 · 시험 시나리오 · 결함대장."""
    snap = ROOT / "docs/ontology/defects_snapshot.json"
    if defects_csv:
        defects = _snapshot_defects(defects_csv)
        snap.write_text(
            json.dumps({"source": defects_csv.name, "defects": defects}, ensure_ascii=False, indent=1), encoding="utf-8"
        )
        src = defects_csv.name
    elif snap.exists():
        d = json.loads(snap.read_text(encoding="utf-8"))
        defects, src = d["defects"], d["source"]
    else:
        defects, src = [], "(없음)"

    with _latest("docs/trace/다나_화면추적표_v*.csv").open(encoding="utf-8-sig", newline="") as f:
        trace = list(csv.DictReader(f))
    with _latest("docs/다나_테스트시나리오_v*.csv").open(encoding="utf-8-sig", newline="") as f:
        tests = list(csv.DictReader(f))
    with _latest("docs/다나_프로그램목록_v*.csv").open(encoding="utf-8-sig", newline="") as f:
        progs = {r["프로그램ID"]: r for r in csv.DictReader(f)}

    live = [t for t in trace if not t["구분"].startswith(("삭제", "제외"))]
    sids = {t["화면ID"] for t in live}
    screens = {
        t["화면ID"]: {
            "id": t["화면ID"],
            "title": t["제목"],
            "program": t["프로그램ID"],
            "kind": t["구분"],
            "bundle": t["묶음"],
            "files": t["구현 파일(착수 때 확정)"].split(),
            "tests": {"통과": 0, "미수행": 0, "폐기": 0},
            "methods": {},
            "defects": [],
        }
        for t in live
    }
    for t in tests:
        sid = t["화면(B4 v4.2)"].strip()
        if sid in screens:
            sc = screens[sid]
            sc["tests"][t["결과"]] = sc["tests"].get(t["결과"], 0) + 1
            if t["결과"] != "폐기":
                sc["methods"][t["수행 방법"]] = sc["methods"].get(t["수행 방법"], 0) + 1
    tok = re.compile(r"[A-Za-z]+\d+[a-z]*")
    unmapped = []
    for d in defects:
        ids = {x for x in tok.findall(d["screens_raw"]) if x in sids}
        d["screens"] = sorted(ids)
        for sid in ids:
            screens[sid]["defects"].append(d["id"])
        if not ids:
            unmapped.append(d["id"])
    dmap = {d["id"]: d for d in defects}

    def heat(ids):
        return sum(GRADE_W.get(dmap[i]["grade"], 1) for i in ids if dmap[i]["status"] not in NOT_OPEN)

    flow_progs: dict[str, list[str]] = {}
    for st in flow["steps"]:
        for p in st["programs"]:
            flow_progs.setdefault(p["id"], []).append(st["name"])
    for sc in screens.values():
        sc["heat"] = heat(sc["defects"])
        sc["open"] = sum(1 for i in sc["defects"] if dmap[i]["status"] not in NOT_OPEN)
    programs: dict[str, dict] = {}
    for sc in screens.values():
        pr = programs.setdefault(
            sc["program"],
            {
                "id": sc["program"],
                "name": progs.get(sc["program"], {}).get("이름", ""),
                "screens": [],
                "defects": set(),
                "steps": flow_progs.get(sc["program"], []),
            },
        )
        pr["screens"].append(sc["id"])
        pr["defects"].update(sc["defects"])
    plist = []
    for pr in programs.values():
        pr["defects"] = sorted(pr["defects"])
        pr["heat"] = heat(pr["defects"])
        pr["open"] = sum(1 for i in pr["defects"] if dmap[i]["status"] not in NOT_OPEN)
        plist.append(pr)
    # 흐름 단계가 가리키는 프로그램이 추적표에 없으면(공통·서버 등) 결함 0으로 따로 둔다
    for pid, steps in flow_progs.items():
        if pid not in programs and pid in progs:
            plist.append(
                {
                    "id": pid,
                    "name": progs[pid]["이름"],
                    "screens": [],
                    "defects": [],
                    "steps": steps,
                    "heat": 0,
                    "open": 0,
                }
            )
    fmap: dict[str, dict] = {}
    for sc in screens.values():
        for fn in sc["files"]:
            e = fmap.setdefault(fn, {"file": fn, "screens": [], "defects": set()})
            e["screens"].append(sc["id"])
            e["defects"].update(sc["defects"])
    flist = []
    for e in fmap.values():
        e["defects"] = sorted(e["defects"])
        e["heat"] = heat(e["defects"])
        e["open"] = sum(1 for i in e["defects"] if dmap[i]["status"] not in NOT_OPEN)
        flist.append(e)
    out = {
        "files": sorted(flist, key=lambda x: (-x["heat"], x["file"])),
        "defect_source": src,
        "scenario_file": _latest("docs/다나_테스트시나리오_v*.csv").name,
        "trace_file": _latest("docs/trace/다나_화면추적표_v*.csv").name,
        "screens": sorted(screens.values(), key=lambda x: (-x["heat"], x["id"])),
        "programs": sorted(plist, key=lambda x: (-x["heat"], x["id"])),
        "defects": defects,
        "unmapped_defects": unmapped,
    }
    return out, []


def render(model: dict, flow: dict) -> str:
    tpl = (ROOT / "scripts/ontology/template.html").read_text(encoding="utf-8")
    data = json.dumps({"model": model, "flow": flow}, ensure_ascii=False).replace("</", "<\\/")
    return tpl.replace("/*__DATA__*/null", data)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="docs/ontology/다나_데이터_약흐름_그래프_v4.0.html")
    ap.add_argument(
        "--defects", help="결함대장 CSV(드라이브 50_테스트 최신판). 주면 docs/ontology/defects_snapshot.json을 갱신"
    )
    ap.add_argument("--check", action="store_true", help="어긋남만 검사하고 파일은 쓰지 않는다")
    a = ap.parse_args()

    model = build_model()
    flow, problems = build_flow(model)
    onto, op = build_concepts(model)
    problems += op
    flow["onto"] = onto
    flow["trace"], tp = build_trace(model, Path(a.defects) if a.defects else None, flow)
    problems += tp
    problems += [f"FK 대상 없음: {b}" for b in model["broken_fk"]]
    n_edge = sum(1 for e in model["edges"] if e["kind"] == "fk")
    print(
        f"표 {len(model['nodes'])} · 관계(FK, 사람 소유·감사 제외) {n_edge} · 흐름 {len(flow['steps'])}단계 "
        f"· 사전 {model['dictionary']}"
    )
    for p in problems:
        print("어긋남:", p)
    if a.check:
        return 1 if problems else 0
    if problems:
        print("어긋남이 있어 그래프에 '어긋남' 표시를 남기고 만든다.")
    flow["problems"] = problems
    (ROOT / "docs/ontology").mkdir(parents=True, exist_ok=True)
    mm = ROOT / "docs/ontology/다나_온톨로지_v4.0.md"
    mm.write_text(mermaid(onto), encoding="utf-8")
    out = ROOT / a.out
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(render(model, flow), encoding="utf-8")
    print("쓴 곳:", out.relative_to(ROOT))
    return 0


if __name__ == "__main__":
    sys.exit(main())
