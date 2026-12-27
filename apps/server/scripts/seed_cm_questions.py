"""오늘의 질문 첫 넣기(SRV-COM-24). 여러 번 돌려도 같은 결과: 같은 글이 있으면 더하지 않는다.

약이나 치료를 권하는 말, 병 이름은 넣지 않는다. 고치기와 더하기는 관리자 웹에서 한다(COM-5).

쓰는 법(apps/server):
    DANA_DATABASE_URL=sqlite:///dana.db PYTHONPATH=. python scripts/seed_cm_questions.py
    원격 DB는 --allow-remote 를 붙여야 돈다.
"""

import argparse
import os
import sys

import sqlalchemy as sa

from dana import db
from dana.models import CmQuestion

QUESTIONS = {
    "adult": (
        "약 먹는 시간을 어떻게 기억하세요?",
        "진료 전날 무엇을 준비하세요?",
        "병원에 갈 때 꼭 챙기는 것이 있나요?",
        "약을 챙겨 나갈 때 어디에 담으세요?",
        "기다리는 시간에는 무엇을 하세요?",
        "처음 진단을 들은 날의 나에게 한마디 한다면요?",
        "요즘 힘이 된 말이 있나요?",
        "의사 선생님께 물어보길 잘했다고 느낀 것이 있나요?",
        "가족과 약 이야기를 어떻게 나누세요?",
        "하루 가운데 가장 편한 때는 언제인가요?",
        "학교나 직장에 병을 어떻게 이야기하셨어요?",
        "입맛이 없을 때 그래도 먹게 되는 것이 있나요?",
        "돌보는 사람은 언제 쉬세요?",
        "이번 주에 잘한 일 하나를 적어 볼까요?",
    ),
    "teen": (
        "학교에서 약 먹을 때 어떻게 해요?",
        "친구에게 어디까지 이야기했어요?",
        "병원 가는 날 듣는 노래가 있어요?",
        "요즘 재미있게 보는 것이 있어요?",
        "쉬는 시간에는 무엇을 해요?",
        "이번 주에 잘한 일 하나를 적어 볼까요?",
    ),
}


def load(s) -> int:  # noqa: ANN001
    n = 0
    for band, texts in QUESTIONS.items():
        have = set(s.scalars(sa.select(CmQuestion.body).where(CmQuestion.age_band == band)))
        for i, text in enumerate(texts):
            if text not in have:
                s.add(CmQuestion(body=text, age_band=band, ord=i))
                n += 1
    return n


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
