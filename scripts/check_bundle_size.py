"""성능 예산: 화면 묶음 JS 크기(gzip)를 넘으면 CI 실패. 숫자는 docs/다나_아키텍처정의서 가-7."""

import gzip
import sys
from pathlib import Path

BUDGET_KB = 500  # 화면 묶음 JS 전체(gzip). 12/5 팀장 결정: 150 → 500KB
dist = Path(sys.argv[1] if len(sys.argv) > 1 else "apps/mobile/web/dist")
total = sum(len(gzip.compress(p.read_bytes())) for p in dist.rglob("*.js"))
print(f"JS gzip {total / 1024:.1f} KB / 예산 {BUDGET_KB} KB")
if total > BUDGET_KB * 1024:
    sys.exit("화면 묶음이 예산을 넘음")
