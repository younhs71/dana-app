"""금지어 검사(관리자 웹 A4 제안 3 · N7-2 '의료 판단 · 약 이름은 쓰지 않음').

문의 답 · 자주 묻는 질문을 보내기 전에 화면이 부른다. 걸려도 막지 않고 노란 경고만(운영자가 한 번 더 누르면 보냄).
- 약 이름: 약 이름 사전(drug_item)에 '낱말 + 정/캡슐/시럽/숫자'로 시작하는 이름이 있으면.
- 복용 판단: 먹는 양 · 끊기 · 늘리기 같은 말(몸이나 약 판단은 '의료진과 상담'으로).
- 함량: 5mg · 500밀리그램 같은 숫자 + 단위.
"""

import re

import sqlalchemy as sa
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import drugs
from ...db import get_db
from ...models import DrugItem
from .auth import Admin, current_admin

router = APIRouter(prefix="/words", include_in_schema=False)

JUDGE = (
    "드세요",
    "드시면",
    "드셔도",
    "복용하세요",
    "복용하셔도",
    "끊으세요",
    "끊어도",
    "중단하세요",
    "늘리세요",
    "줄이세요",
    "두 배",
    "더 드",
    "반으로 나눠",
    "진단",
    "처방",
)
DOSE = re.compile(r"\d+(?:\.\d+)?\s?(?:mg|㎎|밀리그램|mcg|㎍|ml|㎖|g)(?![A-Za-z])", re.IGNORECASE)
WORD = re.compile(r"[가-힣A-Za-z]{3,}")
DRUG_TAIL = ("정", "캡슐", "시럽", "주", "연질캡슐")
MAX_WORDS = 40


class TextIn(BaseModel):
    text: str = Field(max_length=4000)


def check(db: Session, text: str) -> list[dict]:
    hits: list[dict] = []
    for w in JUDGE:
        if w in text:
            hits.append({"kind": "judge", "word": w})
    for m in DOSE.finditer(text):
        hits.append({"kind": "dose", "word": m.group(0)})
    seen: set[str] = set()
    for m in WORD.finditer(text):
        k = drugs.name_key(m.group(0))
        if len(k) < 3 or k in seen:
            continue
        seen.add(k)
        if len(seen) > MAX_WORDS:
            break
        pats = [DrugItem.name_key == k] + [DrugItem.name_key.like(f"{k}{t}%") for t in DRUG_TAIL]
        pats += [DrugItem.name_key.like(f"{k}{d}%") for d in "0123456789"]
        if db.scalar(sa.select(DrugItem.item_seq).where(sa.or_(*pats)).limit(1)) is not None:
            hits.append({"kind": "drug", "word": m.group(0)})
    return hits


@router.post("/check")
def check_words(body: TextIn, _: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    return {"hits": check(db, body.text)}
