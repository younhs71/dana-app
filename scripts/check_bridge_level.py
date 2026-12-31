"""브리지 판 번호가 화면(level.ts)과 네이티브(안드로이드 Bridge.kt · 아이폰 Rules.swift)에서 같은지 확인한다. 다르면 CI 실패."""

import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
web = re.search(r"BRIDGE_LEVEL\s*=\s*(\d+)", (root / "apps/mobile/web/src/bridge/level.ts").read_text())
kt = re.search(
    r"const val LEVEL\s*=\s*(\d+)",
    (root / "apps/mobile/android/app/src/main/java/com/yoonmaru/dana/bridge/Bridge.kt").read_text(),
)
ios = re.search(
    r"static let LEVEL\s*=\s*(\d+)", (root / "apps/mobile/ios/DanaKit/Sources/DanaKit/Rules.swift").read_text()
)
if not web or not kt or not ios:
    sys.exit("브리지 판 번호를 찾지 못함")
if not web.group(1) == kt.group(1) == ios.group(1):
    sys.exit(f"브리지 판 불일치: web {web.group(1)} / android {kt.group(1)} / ios {ios.group(1)}")
print("bridge level", web.group(1))
