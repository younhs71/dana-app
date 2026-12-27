"""허가 문서 읽기: 태그를 뗀 글(doc_text)과, 이상반응 부분에서 아픈 곳 말만 뽑기(side_effects · Matcher).

표준 라이브러리만 쓴다 — 약 자료 표본(.github/scripts/drug_sample.py)도 이 파일을 그대로 불러 센다.
"""

import html
import re
from collections.abc import Iterable
from dataclasses import dataclass

_TAG = re.compile(r"<[^>]+>")
_CDATA = re.compile(r"<!\[CDATA\[(.*?)\]\]>", re.S)
_SPACE = re.compile(r"\s+")


def plain(v: str | None) -> str | None:
    if v is None:
        return None
    t = _TAG.sub("\n", v)
    t = re.sub(r"\n\s*\n+", "\n", t).strip()
    return t or None


def doc_text(v: str | None) -> str | None:
    """허가 문서 XML(<DOC><SECTION><ARTICLE><PARAGRAPH><![CDATA[..]]>)을 글만.
    CDATA를 먼저 풀어야 글이 태그로 지워지지 않는다"""
    if v is None:
        return None
    t = plain(_CDATA.sub(lambda m: m.group(1), v))
    if t is None:
        return None
    t = plain(html.unescape(t))  # CDATA 안의 &lt;p&gt; 같은 HTML도 한 번 더
    return t.replace("\xa0", " ") if t else None


# ── 이상반응 부분 ───────────────────────────────────────────────

_ARTICLE = re.compile(r'<ARTICLE\b[^>]*?title="([^"]*)"[^>]*>', re.I)
# 큰 번호 제목('4. …'). '1) …' 같은 작은 제목은 앞 큰 제목에 딸린 것
_BIG = re.compile(r"^\s*\d{1,2}\s*\.(?!\d)")
_WANT = re.compile(r"이상\s*반응|부작용|이상\s*사례|(?:복용|사용|투여)을?\s*(?:즉각|즉시)?\s*중지")
# 제목이 글 안에 줄로 적힌 문서
_LINE = re.compile(r"^\s*(?:\d{1,2}\s*[.)]\s*)?(?:이상\s*반응|부작용|이상\s*사례)", re.M)
_NEXT = re.compile(
    r"^\s*\d{1,2}\s*[.)]\s*(?:일반적\s*주의|상호\s*작용|임부|임산부|수유부|소아|고령자|과량|적용상|임상검사|보관|저장|기타|신중|다음)",
    re.M,
)


def side_effects(doc: str | None) -> str | None:
    """주의사항 문서에서 이상반응 부분의 글만. 못 찾으면 없음(다른 부분의 말을 잘못 세지 않게)"""
    if not doc:
        return None
    parts: list[str] = []
    marks = list(_ARTICLE.finditer(doc))
    on = False
    for n, m in enumerate(marks):
        title = html.unescape(html.unescape(m.group(1))).replace("\xa0", " ")
        if _WANT.search(title):
            on = True
        elif _BIG.match(title):
            on = False
        if on:
            end = marks[n + 1].start() if n + 1 < len(marks) else len(doc)
            parts.append(title + "\n" + (doc_text(doc[m.end() : end]) or ""))
    if parts:
        return "\n".join(parts)
    text = doc_text(doc) or ""
    pos = 0
    while head := _LINE.search(text, pos):
        cut = _NEXT.search(text, head.end())
        stop = cut.start() if cut else len(text)
        parts.append(text[head.end() : stop])
        pos = max(stop, head.end())
    return "\n".join(parts) or None


# ── 말 뽑기 ───────────────────────────────────────────────────

# 흔한지 가르는 말. 부정(흔하지 않게 · 드물게 · 때때로 · 빈도 모름)을 먼저 본다
_RARE = r"흔하지\s*않|드물|때때로|가끔|간혹|빈도\s*(?:불명|미상|를\s*알)|알려지지\s*않|(?:0\.\d+|1)\s*%?\s*미만"
_OFTEN = r"흔하|흔히|자주|빈번|10?\s*%\s*이상|[≥>]\s*1\s*/\s*100?(?!\d)|[≥>]\s*10?\s*%"
_FREQ = re.compile(f"(?P<rare>{_RARE})|(?P<often>{_OFTEN})")
# 글자는 겹치지만 다른 뜻인 말(급한 부종 · 불안정)은 먼저 지운다
_OTHER = re.compile(r"(?:혈관(?:신경성)?|폐|뇌|황반|후두|각막)\s?부종|불안정")
# 그런 일이 없었다는 줄은 세지 않는다
_NOT = re.compile(r"보고되지\s*않|나타나지\s*않|관찰되지\s*않")


@dataclass(frozen=True)
class Matcher:
    """약 문서의 말 → 다나 말 번호"""

    rx: re.Pattern[str] | None
    codes: dict[str, str]
    order: dict[str, int]

    def read(self, text: str | None) -> list[list]:
        """[[말 번호, 흔함 0/1] …] 사전 차례"""
        if not text or self.rx is None:
            return []
        got: dict[str, int] = {}
        carry = 0  # 빈도만 적힌 줄 다음 줄들은 그 빈도로 본다(표를 푼 글)
        for raw in text.splitlines():
            line = _OTHER.sub("·", _SPACE.sub(" ", raw)).strip()
            if not line or _NOT.search(line):
                continue
            marks = [(m.start(), 1 if m.group("often") else 0) for m in _FREQ.finditer(line)]
            found = list(self.rx.finditer(line))
            if not marks and re.match(r"^\(?\d{1,2}[.)]", line):
                carry = 0  # 새 번호 줄에 빈도가 없으면 앞 빈도를 잇지 않는다
            for m in found:
                before = [v for at, v in marks if at < m.start()]
                code = self.codes[_SPACE.sub("", m.group(0))]
                got[code] = max(got.get(code, 0), before[-1] if before else carry)
            if marks and not found:
                carry = marks[-1][1]
        return [[c, got[c]] for c in sorted(got, key=lambda c: self.order[c])]


def build(words: Iterable[tuple[str, Iterable[str]]]) -> Matcher:
    """(말 번호, 약 문서에 적힌 말들)을 사전 차례로 받는다. 긴 말을 먼저 맞춘다"""
    codes: dict[str, str] = {}
    order: dict[str, int] = {}
    for code, docs in words:
        order[code] = len(order)
        for d in docs:
            codes.setdefault(_SPACE.sub("", d), code)
    if not codes:
        return Matcher(None, codes, order)
    # 문서마다 띄어쓰기가 달라 긴 말은 글자 사이 빈칸을 허용한다(두세 글자는 '복용 전'의 '진 전' 같은 겹침 때문에 뺌)
    alts = ((r"\s?" if len(d) > 3 else "").join(map(re.escape, d)) for d in sorted(codes, key=len, reverse=True))
    return Matcher(re.compile("|".join(alts)), codes, order)
