"""합성 시험 묶음(DANA_OCR_Test_Package)의 DANA_OCR_QA.xlsx 정답을 사진별 <사진>.ref.json으로 바꾼다.

    python scripts/ocr_eval/answer_key.py <DANA_OCR_QA.xlsx> <ref 폴더>

표준 라이브러리만 쓴다(openpyxl 불필요). 합성 자료라 이름·약은 모두 가상이다.
1회량 단위는 표에 없어 제형으로 정한다(정·캡슐만, 물약 '액'은 mg 표기라 단위를 채점하지 않는다).
"""

import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path


def parse_xml(data: bytes) -> ET.Element:
    # 희성님이 만든 시험 묶음의 xlsx만 읽는다(외부에서 받은 파일이 아님)
    return ET.fromstring(data)  # noqa: S314


NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


def sheets(path: Path) -> dict[str, list[list[str]]]:
    z = zipfile.ZipFile(path)
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in parse_xml(z.read("xl/sharedStrings.xml")).findall("m:si", NS):
            shared.append("".join(t.text or "" for t in si.iter(f"{{{NS['m']}}}t")))
    wb = parse_xml(z.read("xl/workbook.xml"))
    rels = parse_xml(z.read("xl/_rels/workbook.xml.rels"))
    target = {r.get("Id"): r.get("Target") for r in rels}
    out = {}
    for sh in wb.find("m:sheets", NS):
        t = target[sh.get(REL)].lstrip("/")
        xml = parse_xml(z.read(t if t.startswith("xl/") else "xl/" + t))
        rows = []
        for row in xml.iter(f"{{{NS['m']}}}row"):
            vals: dict[int, str] = {}
            for c in row.findall("m:c", NS):
                col = 0
                for ch in re.match(r"[A-Z]+", c.get("r")).group():
                    col = col * 26 + ord(ch) - 64
                v = c.find("m:v", NS)
                if c.get("t") == "s" and v is not None:
                    vals[col] = shared[int(v.text)]
                elif c.get("t") == "inlineStr":
                    vals[col] = "".join(x.text or "" for x in c.iter(f"{{{NS['m']}}}t"))
                else:
                    vals[col] = v.text if v is not None else ""
            rows.append([vals.get(i, "") for i in range(1, max(vals, default=0) + 1)])
        out[sh.get("name")] = rows
    return out


def unit_of(name: str) -> str | None:
    core = re.sub(r"\s*\d[\d.]*\s*(mg|mcg|g|ml|mL)\b.*$", "", name)
    if core.endswith("캡슐"):
        return "캡슐"
    if core.endswith("정"):
        return "정"
    return None


def num(s: str) -> float | int | None:
    if s in ("", None):
        return None
    f = float(s)
    return int(f) if f.is_integer() else f


def main() -> None:
    src, dst = Path(sys.argv[1]), Path(sys.argv[2])
    dst.mkdir(parents=True, exist_ok=True)
    sh = sheets(src)
    head, *man = sh["manifest"]
    meds: dict[str, list[dict]] = {}
    for r in sh["medications"][1:]:
        if not r or not r[0]:
            continue
        meds.setdefault(r[0], []).append(
            {
                "name": r[2],
                "dose_amount": num(r[3]),
                "dose_unit": unit_of(r[2]),
                "times_per_day": num(r[4]),
                "days": num(r[5]),
            }
        )
    n = 0
    for r in man:
        row = dict(zip(head, r, strict=False))
        if not row.get("ID"):
            continue
        file = Path(row["이미지"]).name
        ref = {
            "file": file,
            "kind": "처방전" if row["유형"] == "RX" else "약봉투",
            "meds": meds.get(row["ID"], []),
            "received": row["발행일"] or None,
            "hospital_kind": "의원" if row["유형"] == "RX" else "약국",
            "device": "합성 " + row["레이아웃"],
            "condition": row["조건"],
            "split": row["분할"],
            "source": "answer-key",
        }
        (dst / f"{file}.ref.json").write_text(json.dumps(ref, ensure_ascii=False, indent=1), encoding="utf-8")
        n += 1
    print(f"정답 {n}장 → {dst}")


if __name__ == "__main__":
    main()
