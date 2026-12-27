"""새 폰 등록 줄 세우기: 한 곳(접속 주소)에서 10분 동안 등록할 수 있는 폰 수(설정 device_new_max).

주소는 Azure 입구가 X-Forwarded-For 맨 끝에 붙인 값만 본다 — 앞쪽 값은 보낸 쪽이 지어낼 수 있다.
머리글이 없으면(시험 · 개발 서버) 세지 않는다. 주소는 메모리에만 두고 10분 뒤 버린다(DB · 로그에 남기지 않음).
서버는 늘 한 대라 메모리 셈으로 충분하다. 다시 켜지면 처음부터 센다.
"""

import ipaddress
import time
from collections import deque
from threading import Lock

from sqlalchemy.orm import Session

from . import knobs

WINDOW_S = 600
_seen: dict[str, deque[float]] = {}
_lock = Lock()


def _place(forwarded: str | None) -> str:
    last = (forwarded or "").rsplit(",", 1)[-1].strip()
    try:
        ip = ipaddress.ip_address(last)
    except ValueError:
        return last
    # IPv6는 한 집이 주소를 수없이 가지므로 앞 64비트로 묶는다
    return str(ipaddress.ip_network((ip, 64), strict=False)) if ip.version == 6 else str(ip)


def too_many(db: Session, forwarded: str | None) -> bool:
    """이 주소에서 더 등록할 수 없으면 True. 등록할 수 있으면 한 번 센다"""
    place = _place(forwarded)
    if not place:
        return False
    most = knobs.value(db, "device_new_max")
    now = time.monotonic()
    with _lock:
        for old in [k for k, times in _seen.items() if times[-1] <= now - WINDOW_S]:
            del _seen[old]
        times = _seen.setdefault(place, deque())
        while times and times[0] <= now - WINDOW_S:
            times.popleft()
        if len(times) >= most:
            return True
        times.append(now)
        return False
