"""기준 표 싣기(SRV-COM-21): 공공 파일 둘을 받아 통째로 바꾼다. 파일은 저장소에 두지 않는다.

- disease: 건강보험심사평가원 상병마스터(data.go.kr 15067467)
  (cp949, 산정특례 칸은 없음)
- rare: 질병관리청 희귀질환 정보(data.go.kr 3074262, 희귀질환 헬프라인 목록과 같음). 번호 칸이 없어
  영문 이름으로 번호를 만든다(--col name_en 필요)

파일마다 머리글이 달라 어느 머리글이 어느 칸인지 꼭 적어 준다. 여러 번 돌려도 같은 결과.
    DANA_DATABASE_URL=sqlite:///dana.db PYTHONPATH=. python scripts/load_ref_disease.py rare 파일.csv \\
        --date 2026-12-01 [--skip 1] [--encoding cp949] [--names] \\
        --col name=머리글 --col name_en=머리글 [--col special_code=머리글 …]
    칸: disease = code · name · special_code / rare = name · name_en · code · disease_code · special_code
    --skip: 머리글 위에 있는 제목 줄 수
    --names: 희귀질환 목록에서 아직 없는 이름을 '찾기 전용' 병 이름으로 더한다(rare만)
    --dry-run: 세어만 보고 되돌린다. 원격 DB는 --allow-remote 를 붙여야 돈다.
"""

import argparse
import csv
import os
import sys
from datetime import date
from pathlib import Path

from dana import db
from dana.community import codes


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("source", choices=(codes.DISEASE, codes.RARE))
    ap.add_argument("csv", type=Path)
    ap.add_argument("--date", type=date.fromisoformat, required=True)
    ap.add_argument("--col", action="append", required=True, metavar="칸=머리글")
    ap.add_argument("--encoding", default="utf-8-sig")
    ap.add_argument("--skip", type=int, default=0)
    ap.add_argument("--names", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--allow-remote", action="store_true")
    a = ap.parse_args()
    url = os.environ.get("DANA_DATABASE_URL", "")
    if not (url.startswith("sqlite") or "localhost" in url or "127.0.0.1" in url) and not a.allow_remote:
        print("원격 DB입니다. --allow-remote 를 붙여야 돕니다.", file=sys.stderr)
        return 2
    cols = dict(c.split("=", 1) for c in a.col)
    with a.csv.open(encoding=a.encoding, newline="") as fp:
        for _ in range(a.skip):
            next(fp)
        reader = csv.DictReader(fp)
        need = {"name", "name_en"} if a.source == codes.RARE else {"name", "code"}
        missing = need - set(cols) or set(cols.values()) - set(reader.fieldnames or ())
        if missing:
            print(f"머리글이 맞지 않습니다: {', '.join(sorted(missing))}", file=sys.stderr)
            return 2
        rows = [{k: r.get(h) or "" for k, h in cols.items()} for r in reader]
    with db.session_factory()() as s:
        got = codes.replace(s, a.source, rows, a.date)
        added = codes.add_search_names(s) if a.names and a.source == codes.RARE else (0, 0)
        if a.dry_run:
            s.rollback()
        else:
            s.commit()
    print(f"실음 {got.rows} · 뺌 {got.skipped} · 이어 둔 코드 중 없어진 것 {len(got.gone)}개 {got.gone}")
    print(f"찾기 전용 이름 더함 {added[0]} · 이름이 길어 뺌 {added[1]}" + (" (되돌림)" if a.dry_run else ""))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
