"""업무 표 한 줄을 쓰고 읽는 공통 규칙.

- 공통 열(version·seq·시각·누가)은 서버가 채운다. 폰이 보낸 값은 쓰지 않는다.
- E 열은 사람 키로 암호화해 저장하고, 읽을 때 푼다. B 열은 원문 열에서 계산한다. H 열은 내보내지 않는다.
- JSON 값 ↔ DB 값 변환(시각은 UTC ISO, 날짜 YYYY-MM-DD, 시각 HH:MM).
"""

import json
import uuid
from datetime import UTC, date, datetime, time
from decimal import Decimal
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import crypto
from . import schema_spec as spec
from .schema import INFO, SYNC_COUNTER, TABLES

SERVER_COLUMNS = {"version", "seq", "created_at", "created_by", "updated_at", "updated_by", "updated_device"}


class InvalidValueError(ValueError):
    """폰이 보낸 값이 규칙에 맞지 않음(어느 열인지 message에)."""


def next_seq(db: Session) -> int:
    t = SYNC_COUNTER
    return int(db.execute(t.update().where(t.c.id == 1).values(value=t.c.value + 1).returning(t.c.value)).scalar_one())


def now() -> datetime:
    return datetime.now(UTC)


def _aware(v: datetime) -> datetime:
    return v if v.tzinfo else v.replace(tzinfo=UTC)  # SQLite는 시간대를 저장하지 않는다


def to_db(table: str, col: str, pg: str, value: Any) -> Any:
    if value is None:
        return None
    try:
        if pg == "uuid":
            return str(uuid.UUID(str(value)))
        if pg in ("text", "bytea"):
            if not isinstance(value, str):
                raise TypeError
            return value
        if pg in ("integer", "smallint", "bigint"):
            if isinstance(value, bool) or not isinstance(value, int):
                raise TypeError
            return value
        if pg == "boolean":
            if not isinstance(value, bool):
                raise TypeError
            return value
        if pg == "timestamptz":
            dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
            if dt.tzinfo is None:
                raise TypeError
            return dt.astimezone(UTC)
        if pg == "date":
            return date.fromisoformat(str(value))
        if pg == "time":
            return time.fromisoformat(str(value))
        if pg.startswith("numeric"):
            return Decimal(str(value))
        if pg == "jsonb":
            # 폰은 SQLite 글(TEXT) 그대로 보낸다 → 여기서 푼다
            return json.loads(value) if isinstance(value, str) else value
    except (TypeError, ValueError) as e:
        raise InvalidValueError(f"{table}.{col} 형식") from e
    raise InvalidValueError(f"{table}.{col} 형식")


def to_json(pg: str, value: Any) -> Any:
    if value is None:
        return None
    if pg == "timestamptz":
        return _aware(value).astimezone(UTC).isoformat().replace("+00:00", "Z")
    if pg == "date":
        return value.isoformat()
    if pg == "time":
        return value.strftime("%H:%M")
    if pg.startswith("numeric"):
        return float(value)
    if pg == "uuid":
        return str(value)
    return value


def check_enums(table: str, values: dict) -> None:
    for (t, c), allowed in spec.ENUMS.items():
        if t == table and c in values and values[c] is not None and values[c] not in allowed:
            raise InvalidValueError(f"{table}.{c} 값")


def parse_client_row(table: str, raw: dict) -> dict:
    """폰이 보낸 한 줄을 DB 값으로. 서버가 채우는 열·B·H 열은 버린다."""
    info = INFO[table]
    by_name = {c.name: c for c in info.cols}
    out: dict = {}
    for k, v in raw.items():
        col = by_name.get(k)
        if col is None:
            raise InvalidValueError(f"{table}.{k} 없는 열")
        if k in SERVER_COLUMNS or col.protect in ("B", "H") or (table, k) == ("symptom_record", "recorded_at"):
            continue
        out[k] = to_db(table, k, col.pg, v)
    check_enums(table, out)
    return out


def person_of(table: str, values: dict) -> str | None:
    if table == "person":
        return values.get("id")
    return values.get("person_id")


def seal(db: Session, table: str, values: dict, row_id: str, person_id: str | None) -> dict:
    """E 열 암호화, B 열 계산."""
    info = INFO[table]
    enc = info.protected("E")
    blind = {b: src for (t, b), src in spec.BLIND.items() if t == table and src in values}
    if not person_id or not (set(enc) & set(values) or blind):
        return values
    keys = crypto.keys_for(db, person_id)
    out = dict(values)
    for c in enc:
        if c in out and out[c] is not None:
            out[c] = crypto.encrypt(keys, table, c, row_id, out[c])
    for b, src in blind.items():
        out[b] = crypto.blind_index(keys, values[src]) if values[src] is not None else None
    return out


# 표마다 폰에 보낼 열(이름 · 형식 · 풀어야 하나 · 바꿔야 하나)을 한 번만 만든다.
# 첫 쪽 받기(500줄 × 열 20여 개)에서 열마다 보호 등급·형식을 다시 보지 않게(UT-SV-20)
_PLAIN_PG = ("text", "boolean", "integer", "bigint", "smallint", "jsonb")
_OUT_COLS: dict[str, list[tuple[str, str, bool, bool]]] = {}


def _out_cols(table: str) -> list[tuple[str, str, bool, bool]]:
    cols = _OUT_COLS.get(table)
    if cols is None:
        cols = [
            (c.name, c.pg, c.protect == "E", not (c.pg in _PLAIN_PG or c.pg.startswith("varchar")))
            for c in INFO[table].cols
            if c.protect not in ("B", "H")
        ]
        _OUT_COLS[table] = cols
    return cols


def open_row(db: Session, table: str, row: Any) -> dict:
    """DB 한 줄 → 폰에 보낼 JSON(E는 풀고 H·B는 뺀다)."""
    m = dict(row._mapping)
    keys = None
    out: dict = {}
    for name, pg, enc, conv in _out_cols(table):
        if name not in m:
            continue
        v = m[name]
        if v is None:
            out[name] = None
            continue
        if enc:
            keys = keys or crypto.keys_for(db, str(person_of(table, m)), create=False)
            v = crypto.decrypt(keys, table, name, str(m["id"]), bytes(v))
        out[name] = to_json(pg, v) if conv else v
    return out


def insert(db: Session, table: str, values: dict, *, actor_person: str | None, actor_device: str) -> dict:
    """서버가 만드는 줄(사람 등록·기본값·자동 기록)과 동기화 둘 다 이 함수로 넣는다."""
    t = TABLES[table]
    names = {c.name for c in t.columns}
    ts = now()
    v = dict(values)
    v.setdefault("version", 1)
    v["seq"] = next_seq(db)
    v["created_at"] = ts
    if "created_by" in names:
        v.setdefault("created_by", actor_person)  # 0048: 만든 사람(person은 people.py가 넣은 값 그대로)
    if "sent_at" in names:
        v.setdefault("sent_at", ts)  # 0048: 말풍선 보낸 때(폰이 보낸 줄은 sync가 폰 시각으로 채움)
    if "recorded_at" in names:
        v.setdefault("recorded_at", ts)  # 0079: 아픈 곳 적은 때(위와 같음)
    if "updated_at" in names:
        v["updated_at"] = ts
    if "updated_by" in names:
        v["updated_by"] = actor_person
    if "updated_device" in names:
        v["updated_device"] = actor_device
    v = seal(db, table, v, str(v["id"]), person_of(table, v))
    db.execute(t.insert().values(**{k: x for k, x in v.items() if k in names}))
    return v


def update(
    db: Session,
    table: str,
    row_id: str,
    changes: dict,
    *,
    version: int,
    actor_person: str | None,
    actor_device: str,
    person_id: str | None,
) -> int:
    """version이 맞을 때만 고친다. 고친 줄 수(0이면 판이 달라 충돌)."""
    t = TABLES[table]
    names = {c.name for c in t.columns}
    v = seal(db, table, dict(changes), row_id, person_id)
    v["version"] = version + 1
    v["seq"] = next_seq(db)
    if "updated_at" in names:
        v["updated_at"] = now()
    if "updated_by" in names:
        v["updated_by"] = actor_person
    if "updated_device" in names:
        v["updated_device"] = actor_device
    res = db.execute(t.update().where(t.c.id == row_id, t.c.version == version).values(**v))
    return int(getattr(res, "rowcount", 0) or 0)


def get(db: Session, table: str, row_id: str) -> Any:
    t = TABLES[table]
    return db.execute(sa.select(t).where(t.c.id == row_id)).first()
