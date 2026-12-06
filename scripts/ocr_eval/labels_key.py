"""합성 시험 묶음 2판(DANA_OCR_V2)의 labels.json을 사진별 <사진>.ref.json으로 바꾼다.

    python scripts/ocr_eval/labels_key.py <labels.json> <ref 폴더>

2판은 약 이름만 정답이 있다(1회 양·횟수·일수·조제일 없음). 그래서 그 칸은 null로 두어 채점에서 뺀다.
expected_match(허가 목록 사전에 있는 이름인가)는 in_dict로 옮겨 사전 맞추기 채점에 쓴다.
"""

import json
import sys
from pathlib import Path


def convert(labels: list[dict]) -> list[dict]:
    out = []
    for row in labels:
        rel = row["file"]
        out.append(
            {
                "file": Path(rel).name,
                "kind": "처방전" if rel.startswith("처방전") else "약봉투",
                "meds": [
                    {
                        "name": d["name"],
                        "dose_amount": None,
                        "dose_unit": None,
                        "times_per_day": None,
                        "days": None,
                        "in_dict": bool(d.get("expected_match", True)),
                    }
                    for d in row["drugs"]
                ],
                "received": None,
                "condition": "합성2",
                "source": "labels.json",
            }
        )
    return out


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit("쓰는 법: labels_key.py <labels.json> <ref 폴더>")
    src, dst = Path(sys.argv[1]), Path(sys.argv[2])
    dst.mkdir(parents=True, exist_ok=True)
    refs = convert(json.loads(src.read_text(encoding="utf-8")))
    for ref in refs:
        (dst / f"{ref['file']}.ref.json").write_text(json.dumps(ref, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"참조 {len(refs)}장 → {dst}")


if __name__ == "__main__":
    main()
