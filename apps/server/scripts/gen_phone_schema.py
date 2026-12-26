"""폰 DB(SQLite/SQLCipher) 스키마를 schema_spec.py에서 만든다(데이터모델정의서 7장).

- 서버 사본 표(on_phone Y·R): 같은 표·열 이름, SQLite 형식. B·H 열은 두지 않는다. FK는 걸지 않는다(받는 순서가 자유).
- 폰 전용 표: outbox · sync_cursor · alarm_slot · local_meta.
쓰는 법: python scripts/gen_phone_schema.py          → 파일을 고쳐 쓴다
         python scripts/gen_phone_schema.py --check  → 다르면 실패(CI)
"""

import hashlib
import json
import sys
from pathlib import Path

from dana import schema_spec as spec
from dana.schema import INFO

ASSETS = Path(__file__).resolve().parents[2] / "mobile/android/app/src/main/assets/db"
OUT = ASSETS / "schema.sql"
COLS = ASSETS / "columns.json"


def table_sql(name: str) -> list[str]:
    info = INFO[name]
    cols = []
    for c in info.cols:
        if c.protect in ("B", "H"):
            continue
        st = spec.SQLITE_TYPE[c.pg]
        pk = " PRIMARY KEY" if c.name == "id" else ""
        cols.append(f"  {c.name} {st}{pk}{'' if pk or not c.required else ' NOT NULL'}")
    out = [f"CREATE TABLE IF NOT EXISTS {name} (", ",\n".join(cols), ");"]
    names = {c.name for c in info.cols}
    if "person_id" in names and name != "person":
        out.append(f"CREATE INDEX IF NOT EXISTS ix_{name}_person ON {name} (person_id);")
    if {"person_id", "local_date"} <= names:
        out.append(f"CREATE INDEX IF NOT EXISTS ix_{name}_person_date ON {name} (person_id, local_date);")
    if {"room_id", "created_at"} <= names:
        # 대화방은 '최근 N개'를 읽는다(오래 써도 같은 속도)
        out.append(f"CREATE INDEX IF NOT EXISTS ix_{name}_room_time ON {name} (room_id, created_at);")
    return out


def client_sql(name: str, cols: list) -> list[str]:
    body = []
    for cname, _desc, st, required, default, cons in cols:
        extra = " PRIMARY KEY" if "PK" in cons else (" NOT NULL" if required else "")
        if default and "PK" not in cons:
            extra += f" DEFAULT {default}"
        if "UNIQUE" in cons:
            extra += " UNIQUE"
        body.append(f"  {cname} {st}{extra}")
    out = [f"CREATE TABLE IF NOT EXISTS {name} (", ",\n".join(body), ");"]
    for cname, *_rest, cons in cols:
        if "인덱스" in cons:
            out.append(f"CREATE INDEX IF NOT EXISTS ix_{name}_{cname} ON {name} ({cname});")
    return out


def render() -> str:
    parts = [
        "-- 다나 폰 DB 스키마. apps/server/scripts/gen_phone_schema.py가 만든다. 손으로 고치지 않는다.",
        "-- 원본: apps/server/dana/schema_spec.py (테이블정의서 '폰_컬럼정의' 시트와 같다)",
        "",
    ]
    for name, info in INFO.items():
        if info.on_phone in ("Y", "R") and name not in ("device",):
            parts += table_sql(name) + [""]
    for name, _ko, _desc, cols in spec.CLIENT_ONLY:
        parts += client_sql(name, cols) + [""]
    body = "\n".join(parts)
    digest = hashlib.sha256(body.encode()).hexdigest()[:12]
    # 폰은 이 해시가 바뀌면 모양이 달라진 사본 표만 비우고 서버에서 처음부터 다시 받는다
    # (outbox는 남긴다, DanaDb.ensureSchema)
    return f"-- schema-hash: {digest}\n{body}"


def columns() -> str:
    """폰이 서버 JSON ↔ SQLite 값을 바꿀 때 쓰는 열 형식표(표 → 열 → 서버 형식)."""
    out = {
        name: {c.name: c.pg for c in info.cols if c.protect not in ("B", "H")}
        for name, info in INFO.items()
        if info.on_phone in ("Y", "R") and name != "device"
    }
    return json.dumps(out, ensure_ascii=False, indent=1, sort_keys=True) + "\n"


def main() -> int:
    files = {OUT: render(), COLS: columns()}
    if "--check" in sys.argv:
        bad = [p for p, text in files.items() if not p.exists() or p.read_text() != text]
        for p in bad:
            print(f"폰 스키마가 spec과 다릅니다. python scripts/gen_phone_schema.py 로 다시 만드세요: {p}")
        return 1 if bad else 0
    ASSETS.mkdir(parents=True, exist_ok=True)
    for p, text in files.items():
        p.write_text(text)
        print(p)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
