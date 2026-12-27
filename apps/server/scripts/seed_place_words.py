"""아픈 곳 말 싣기(아픈 곳 고르기, 명세 v4.110). 여러 번 돌려도 같은 결과.

- 말 사전: 없는 처음 말만 더한다(dana.places.FIRST_WORDS). 관리자 웹에서 고친 말은 건드리지 않는다.
- 병 · 묶음과 이은 말: 병 이름이 들어가므로 저장소 밖의 csv를 읽는다.
  머리글: 대상(병|묶음), 나이대(묶음일 때 아이|어른|어르신), 이름, 말, 비율, 출처, 출처 설명

쓰는 법(apps/server):
    DANA_DATABASE_URL=sqlite:///dana.db PYTHONPATH=. python scripts/seed_place_words.py [이음.csv]
    원격 DB는 --allow-remote 를 붙여야 돈다.
"""

import argparse
import os
import sys
from pathlib import Path

from dana import db, places


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("csv", type=Path, nargs="?")
    ap.add_argument("--allow-remote", action="store_true")
    a = ap.parse_args()
    url = os.environ.get("DANA_DATABASE_URL", "")
    if not (url.startswith("sqlite") or "localhost" in url or "127.0.0.1" in url) and not a.allow_remote:
        print("원격 DB입니다. --allow-remote 를 붙여야 돕니다.", file=sys.stderr)
        return 2
    with db.session_factory()() as s:
        added = places.load_words(s)
        got = places.load_links(s, a.csv.read_text(encoding="utf-8-sig")) if a.csv else None
        s.commit()
    print(f"새 말 {added}")
    if got:
        print(f"이음 줄 {got['rows']} · 새 이음 {got['added']} · 병 목록에 없어 건너뜀 {got['skipped']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
