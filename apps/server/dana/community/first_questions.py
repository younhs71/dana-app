"""오늘의 질문 처음 목록(SRV-COM-24). 마이그레이션 0077과 scripts/seed_cm_questions.py가 함께 쓴다.

약이나 치료를 권하는 말, 병 이름은 넣지 않는다. 고치기와 더하기는 관리자 웹에서 한다(CMA4).
"""

import sqlalchemy as sa
from sqlalchemy.orm import Session

from ..models import CmQuestion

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


def load(db: Session) -> int:
    """없는 글만 더한다. 몇 번을 돌려도 같은 결과"""
    n = 0
    for band, texts in QUESTIONS.items():
        have = set(db.scalars(sa.select(CmQuestion.body).where(CmQuestion.age_band == band)))
        for i, text in enumerate(texts):
            if text not in have:
                db.add(CmQuestion(body=text, age_band=band, ord=i))
                n += 1
    return n
