"""처리방침 · 약관(FR-PLT-006): 서버에 둔 문서를 앱이 받아 폰에 두고, 연결이 없으면 마지막 판을 보인다.

문서는 dana/legal/{kind}.md(맨 위 --- 머리에 title · version · effective). 본문은 팀장 검토 뒤 확정.
"""

from functools import lru_cache
from pathlib import Path

KINDS = ("privacy", "terms")
_DIR = Path(__file__).parent / "legal"


@lru_cache(maxsize=4)
def load(kind: str) -> dict:
    raw = (_DIR / f"{kind}.md").read_text(encoding="utf-8")
    head: dict[str, str] = {}
    body = raw
    if raw.startswith("---\n"):
        top, _, body = raw[4:].partition("\n---\n")
        for line in top.splitlines():
            key, _, value = line.partition(":")
            head[key.strip()] = value.strip()
    return {
        "kind": kind,
        "title": head.get("title", kind),
        "version": head.get("version", "0"),
        "effective": head.get("effective", ""),
        "body": body.strip(),
    }
