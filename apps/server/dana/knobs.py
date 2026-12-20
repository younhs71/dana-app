"""관리자 웹에서 바꾸는 서버 설정값(⑪ 코드 · 설정값, 희성님 12/20 10:55 카드).

서버가 직접 쓰는 숫자 4개만 여기서 읽는다(앱 안 값은 앱이 서버에서 읽는 전환 전까지 메타만 고침).
값은 admin_setting(key = 아래 키, value = 정수 글자)에 두고, 줄이 없으면 기본값(희성님 12/12 23:13 확정)을 쓴다.
범위를 벗어난 값이 표에 있으면 기본값으로 돌아간다(잘못 넣은 값이 가입을 막지 않게).
"""

from dataclasses import dataclass

from sqlalchemy.orm import Session


@dataclass(frozen=True)
class Knob:
    key: str
    label: str
    unit: str
    default: int
    lo: int
    hi: int


KNOBS: dict[str, Knob] = {
    k.key: k
    for k in (
        Knob("invite_link_days", "초대 링크 유효", "일", 7, 1, 30),
        Knob("invite_code_minutes", "6자리 코드 유효 · 잠금", "분", 10, 5, 60),
        Knob("code_tries", "코드 틀림 허용", "번", 5, 3, 10),
        Knob("transfer_hours", "새 폰 옮기기 번호 유효", "시간", 24, 1, 72),
    )
}


def value(db: Session | None, key: str) -> int:
    """지금 값. db가 없으면(세션 밖 객체) 기본값"""
    k = KNOBS[key]
    if db is None:
        return k.default
    from .models import AdminSetting

    row = db.get(AdminSetting, key)
    if row is None:
        return k.default
    try:
        v = int(row.value)
    except (TypeError, ValueError):
        return k.default
    return v if k.lo <= v <= k.hi else k.default


def is_set(db: Session, key: str) -> bool:
    from .models import AdminSetting

    return db.get(AdminSetting, key) is not None
