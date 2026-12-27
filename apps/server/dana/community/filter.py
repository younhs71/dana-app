"""보낼 수 없는 말 거르기(SRV-COM-06, FR-COM-021). 대화 · 글 · 댓글 · 소개 · 이름이 모두 이 한 곳을 지난다.

- 막기: 낱말(cm_word block)과 모양(전화 · 계좌 · 주소 · 메일 · 링크). 까닭은 폰에 말하지 않는다(CMU0012 한 줄).
- 걸린 본문은 저장도 로그도 하지 않는다. 부르는 쪽도 본문을 오류에 싣지 않는다.
- 혈압 · 검사 수치 · 약 용량 · 날짜처럼 숫자가 많은 말은 막지 않는다 — 전화는 0으로 시작하는 번호 모양,
  계좌는 '-'로 이은 긴 번호나 은행 · 계좌 낱말과 함께 있을 때만 본다.
"""

import re
import unicodedata
from dataclasses import dataclass

import sqlalchemy as sa
from sqlalchemy.orm import Session

from ..models import CmWord

BLOCK, CARE, URGENT = "block", "care", "urgent"
# 안 보이는 글자(폭 없는 빈칸 등)와 기호를 끼워 피해 가지 못하게 글자 · 숫자만 남긴다
_KEEP = re.compile(r"[^0-9a-z가-힣ㄱ-ㅎㅏ-ㅣ]")

_PHONE = re.compile(
    r"(?<!\d)(?:\+?82[\s.\-]?0?|0)(?:1[016789]|2|[3-6][1-5]|70|50\d)[\s.\-)]{0,2}\d{3,4}[\s.\-]{0,2}\d{4}(?!\d)"
)
_ACCOUNT = re.compile(r"(?<![\d-])\d{2,6}-\d{2,6}-\d{4,8}(?:-\d{1,3})?(?![\d-])")
_BANK = re.compile(r"(?:은행|뱅크|계좌|농협|수협|신협|우체국|새마을금고|입금|송금)")
_LONG_NUMBER = re.compile(r"(?<!\d)\d{10,14}(?!\d)")
_EMAIL = re.compile(r"[a-z0-9._%+\-]+\s?@\s?[a-z0-9\-]+(?:\.[a-z]{2,})?", re.IGNORECASE)
_LINK = re.compile(
    r"https?://|www\.|open\.kakao|[a-z0-9\-]+\.(?:com|net|co\.kr|kr|me|ly|org|io|shop|xyz)\b", re.IGNORECASE
)
# 도로명 + 번호, 동 · 읍 · 면 + 번지, 몇 동 몇 호
_ADDRESS = re.compile(
    r"[가-힣0-9]{1,12}(?:대로|로|길)\s?\d{1,4}(?:-\d{1,4})?번?(?:\s|,|$)(?=.*(?:\d+\s?동|\d+\s?호|번지|아파트|빌라|층))"
    r"|[가-힣]{1,8}(?:동|읍|면|리)\s?\d{1,4}(?:-\d{1,4})?\s?번지"
    r"|\d{1,4}\s?동\s?\d{1,4}\s?호"
)
SHAPES = (
    ("phone", _PHONE),
    ("account", _ACCOUNT),
    ("email", _EMAIL),
    ("link", _LINK),
    ("address", _ADDRESS),
)
# 날짜(2026-12-27)는 계좌 모양과 비슷하다
_DATE = re.compile(r"(?<!\d)(?:19|20)\d{2}\s?[-./]\s?\d{1,2}\s?[-./]\s?\d{1,2}(?!\d)")


def key(text: str) -> str:
    """견줄 때 쓰는 글: 띄어쓰기 · 기호 · 대소문자 · 전각 차이를 없앤다"""
    return _KEEP.sub("", unicodedata.normalize("NFKC", text).lower())


def _tokens(text: str) -> str:
    """낱말 사이 띄어쓰기는 남기되, 한 글자씩 띄어 쓴 것('바 보')은 붙인 글"""
    out: list[str] = []
    single = False
    for tok in (key(t) for t in unicodedata.normalize("NFKC", text).split()):
        if not tok:
            continue
        if len(tok) == 1 and single:
            out[-1] += tok
        else:
            out.append(tok)
        single = len(tok) == 1
    return " ".join(out)


def _has(word: str, word_key: str, joined: str, spaced: str) -> bool:
    """짧은 낱말(3글자까지)은 띄어쓰기를 넘어 견주지 않는다 — '모두 바보다'의 '두바' 같은 헛걸림을 막는다"""
    if not word_key:
        return False
    return word_key in (joined if " " in word.strip() or len(word_key) > 3 else spaced)


@dataclass(frozen=True)
class Hit:
    kind: str  # block / care / urgent
    # 낱말이면 'word', 모양이면 phone · account · email · link · address
    by: str
    word: str = ""


def shapes(text: str) -> list[str]:
    plain = _DATE.sub(" ", unicodedata.normalize("NFKC", text))
    out = []
    for name, pat in SHAPES:
        if pat.search(plain):
            out.append(name)
            plain = pat.sub(" ", plain)  # 전화번호를 계좌로 한 번 더 세지 않게
    if "account" not in out and _BANK.search(plain) and _LONG_NUMBER.search(plain):
        out.append("account")
    return out


def check(db: Session, text: str) -> list[Hit]:
    """걸린 것 모두(막기가 앞). 아무것도 저장하지 않는다"""
    joined, spaced = key(text), _tokens(text)
    words = db.execute(sa.select(CmWord.kind, CmWord.word, CmWord.word_key)).all()
    hits = [Hit(kind, "word", word) for kind, word, wk in words if _has(word, wk, joined, spaced)]
    hits += [Hit(BLOCK, name) for name in shapes(text)]
    order = {BLOCK: 0, URGENT: 1, CARE: 2}
    return sorted(hits, key=lambda h: order[h.kind])


def blocked(db: Session, text: str) -> bool:
    return any(h.kind == BLOCK for h in check(db, text))
