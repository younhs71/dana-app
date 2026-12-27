"""모임 병 목록 첫 넣기(SRV-COM-02). 병 이름은 저장소에 두지 않으므로 csv를 밖에서 읽는다.

여러 번 돌려도 같은 결과: 없는 묶음 · 병 · 찾는 말만 더하고, 있는 것은 고치거나 지우지 않는다.
csv 머리글: 나이대, 구분, 묶음, 병 이름(꼭) · 함께 묻는 것, 찾는 말(쉼표로 이음),
모임(이 병을 보일 모임 범위 이름, 여럿은 ; 로 잇고 이름 뒤에 (마침) · (치료 중)을 붙일 수 있음. 열지는 않는다)

쓰는 법(apps/server):
    DANA_DATABASE_URL=sqlite:///dana.db PYTHONPATH=. python scripts/seed_cm_conditions.py 목록.csv
    원격 DB는 --allow-remote 를 붙여야 돈다.
"""

import argparse
import os
import sys
from pathlib import Path

from dana import db
from dana.community import conditions


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("csv", type=Path)
    ap.add_argument("--allow-remote", action="store_true")
    a = ap.parse_args()
    url = os.environ.get("DANA_DATABASE_URL", "")
    if not (url.startswith("sqlite") or "localhost" in url or "127.0.0.1" in url) and not a.allow_remote:
        print("원격 DB입니다. --allow-remote 를 붙여야 돕니다.", file=sys.stderr)
        return 2
    rows = conditions.read_csv(a.csv.read_text(encoding="utf-8-sig"))
    with db.session_factory()() as s:
        got = conditions.load(s, rows)
        s.commit()
    print(f"줄 {got.rows} · 새 묶음 {got.groups} · 새 병 {got.conditions} · 새 모임 {got.boards}")
    print(f"이음 {got.links} · 찾는 말 {got.aliases}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
