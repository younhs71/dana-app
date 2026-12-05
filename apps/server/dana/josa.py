"""이름 뒤 조사: 받침에 따라 이/가 · 은/는 · 와/과 · 을/를(F2). 한글이 아니면 영어 이름 끝소리로 대강 고른다."""

_PAIRS = {"가": ("이", "가"), "는": ("은", "는"), "와": ("과", "와"), "를": ("을", "를")}


def has_final(word: str) -> bool:
    w = word.strip()
    if not w:
        return False
    c = w[-1]
    if "가" <= c <= "힣":
        return (ord(c) - 0xAC00) % 28 != 0
    if c.isdigit():
        return c in "0136789"
    # 영어 이름: 자음으로 끝나면 받침 있음으로(Janeul → 이)
    return c.isalpha() and c.lower() not in "aeiouy"


def josa(word: str, kind: str) -> str:
    """josa('하늘', '가') → '하늘이', josa('엄마', '가') → '엄마가'"""
    with_final, without = _PAIRS[kind]
    return word + (with_final if has_final(word) else without)
