"""목록에 없는 병 이름을 넣어 달라고 보내기(SRV-COM-22, FR-COM-028).

- 이름과 큰 묶음, 보낸 수만 남긴다. 누가 보냈는지는 칸이 없고, 공통 4열의 사람도 비운다. 로그에 이름을 쓰지 않는다.
- 거르기에 걸린 이름과 하루 한도를 넘은 것은 조용히 버린다 — 폰은 답을 기다리지 않는다.
- 하루 한도는 기기마다 서버 메모리에서만 센다(보낸 사람을 DB에 남기지 않으려고).
"""

import sqlalchemy as sa
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import history, knobs
from ..models import CmCondGroup, CmNameAsk
from . import filter
from .people import today

_sent: dict[str, int] = {}
_day = ""


def _over(db: Session, device_id: str) -> bool:
    global _day
    now = today().isoformat()
    if now != _day:
        _sent.clear()
        _day = now
    _sent[device_id] = _sent.get(device_id, 0) + 1
    return _sent[device_id] > knobs.value(db, "cm_name_daily_max")


def _bump(db: Session, name_key: str, group_id: str | None) -> bool:
    same = CmNameAsk.cond_group_id.is_(None) if group_id is None else CmNameAsk.cond_group_id == group_id
    done = db.execute(
        sa.update(CmNameAsk)
        .where(CmNameAsk.name_key == name_key, same)
        .values(hits=CmNameAsk.hits + 1, updated_by=None, updated_at=history.now())
        .execution_options(synchronize_session=False)
    )
    return bool(done.rowcount)


def ask(db: Session, device_id: str, name: str, group_id: str | None) -> None:
    name = " ".join(name.split())
    k = filter.key(name)
    if len(k) < 2 or _over(db, device_id) or any(h.kind == filter.BLOCK for h in filter.check(db, name)):
        return
    if group_id is not None and db.get(CmCondGroup, group_id) is None:
        group_id = None
    if _bump(db, k, group_id):
        return
    row = {"name": name, "name_key": k, "cond_group_id": group_id, "hits": 1, "created_by": None, "updated_by": None}
    try:
        with db.begin_nested():
            db.execute(sa.insert(CmNameAsk).values(row))
    except IntegrityError:  # 같은 이름이 그 사이에 들어옴
        _bump(db, k, group_id)
