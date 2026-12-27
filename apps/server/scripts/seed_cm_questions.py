"""오늘의 질문 첫 넣기(SRV-COM-24). 여러 번 돌려도 같은 결과: 같은 글이 있으면 더하지 않는다.

약이나 치료를 권하는 말, 병 이름은 넣지 않는다. 고치기와 더하기는 관리자 웹에서 한다(COM-5).

쓰는 법(apps/server):
    DANA_DATABASE_URL=sqlite:///dana.db PYTHONPATH=. python scripts/seed_cm_questions.py
    원격 DB는 --allow-remote 를 붙여야 돈다.
"""

import argparse
import os
import sys

from dana import db
from dana.community.first_questions import load


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--allow-remote", action="store_true")
    a = ap.parse_args()
    url = os.environ.get("DANA_DATABASE_URL", "")
    if not (url.startswith("sqlite") or "localhost" in url or "127.0.0.1" in url) and not a.allow_remote:
        print("원격 DB입니다. --allow-remote 를 붙여야 돕니다.", file=sys.stderr)
        return 2
    with db.session_factory()() as s:
        n = load(s)
        s.commit()
    print(f"새 질문 {n}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
