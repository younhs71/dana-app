"""폰 기종: 앱 요청의 User-Agent에서 코드만 읽고, 이름은 관리자 ⑪ 코드(device.phone_model)에서 찾는다(O03r '이전 폰').

User-Agent 예: 'Dalvik/2.1.0 (Linux; U; Android 14; SM-S901N Build/UP1A.231005.007)' · 'Dana/3 (iPhone17,1; iOS 26.1)'.
사람이 지은 폰 이름('○○의 S22')은 실명이 들어 있을 수 있어 받지 않는다.
"""

import re

from sqlalchemy.orm import Session

from .code_word import Words

GROUP = "device.phone_model"
_UA = re.compile(r"Android [\d.]+; ([A-Za-z0-9][A-Za-z0-9 _.+()-]{1,39}?)(?: Build/|\)$|\) )")
# 아이폰 앱이 스스로 적는다(폰 안 웹 화면의 User-Agent에는 기종이 없다)
_IOS = re.compile(r"^Dana/\d+ \(((?:iPhone|iPad)\d{1,3},\d{1,3}); iOS ")
# 삼성은 끝 글자가 나라 · 통신사(SM-S901N · SM-S901B)라 떼고 찾는다
_SAMSUNG = re.compile(r"^(SM-[A-Z]\d{3})[A-Z0-9]*$")


def from_ua(user_agent: str | None) -> str | None:
    m = _UA.search(user_agent or "") or _IOS.match(user_agent or "")
    return m.group(1).strip() if m else None


def name_of(db: Session, model: str | None) -> str | None:
    """'SM-S901N' → 'Galaxy S22'. 이름표에 없으면 기종 코드 그대로, 모르면 None(화면은 줄을 숨김)"""
    if not model:
        return None
    m = _SAMSUNG.match(model)
    code = re.sub(r"[^A-Za-z0-9]", "_", m.group(1) if m else model)
    return Words(db).find(GROUP, code) or model
