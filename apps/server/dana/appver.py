"""앱 판 머리글과 최소 판 정책.

앱은 모든 요청에 `X-Dana-App: n<네이티브 판>.w<화면 판>.b<브리지 판>`을 붙인다(예: n3.w12.b2).
아이폰 앱은 끝에 `.ios`를 더 붙인다(API-IOS-02). 네이티브 판은 두 앱이 따로 세므로 서로 견주지 않는다.
- 서버 /v1 은 하위 호환만 한다(항목 추가). 깨는 변경은 /v2 를 더하고 /v1 을 남긴다.
- 네이티브 판이 정책의 min_native보다 낮으면 /v1 업무 요청에 426을 돌려 업데이트를 안내한다.
  판 확인(/v1/app/version)과 기기 등록은 막지 않는다(업데이트 안내를 받아야 하므로).
"""

import re
from dataclasses import dataclass

_PAT = re.compile(r"^n(\d{1,6})\.w(\d{1,6})\.b(\d{1,4})(\.ios)?$")

HEADER = "X-Dana-App"
# 낮은 판이어도 열어 두는 경로
OPEN_PATHS = ("/v1/app/", "/v1/devices", "/v1/docs/")


@dataclass(frozen=True)
class AppVer:
    native: int
    web: int
    bridge: int
    platform: str = "android"

    def __str__(self) -> str:
        return f"n{self.native}.w{self.web}.b{self.bridge}" + (".ios" if self.platform == "ios" else "")


def parse(value: str | None) -> AppVer | None:
    if not value:
        return None
    m = _PAT.match(value.strip())
    if not m:
        return None
    return AppVer(int(m.group(1)), int(m.group(2)), int(m.group(3)), "ios" if m.group(4) else "android")


def min_native(policy, ver: AppVer | None) -> int:  # noqa: ANN001
    """이 폰의 최소 앱 판. 아이폰은 제 판 번호로 따로 정한다"""
    return policy.min_native_ios if ver is not None and ver.platform == "ios" else policy.min_native


def needs_update(path: str, ver: AppVer | None, min_native: int) -> bool:
    """머리글이 없으면(보호자 웹·운영 도구) 막지 않는다."""
    if ver is None or not path.startswith("/v1/"):
        return False
    if any(path.startswith(p) for p in OPEN_PATHS):
        return False
    return ver.native < min_native
