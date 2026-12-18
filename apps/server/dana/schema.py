"""업무 표를 schema_spec.py 한 곳에서 만든다.

표 정의를 손으로 두 번(ORM·마이그레이션) 쓰지 않기 위해, 이 모듈이 spec을 읽어 SQLAlchemy Table을 만든다.
마이그레이션 0002도 같은 함수를 쓴다. device · web_bundle · app_policy는 models.py(최소 배포 구조)에 있다.
"""

import re
from dataclasses import dataclass
from datetime import UTC, datetime

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from . import schema_spec as spec
from .db import Base, actor_default

# models.py가 이미 가진 표
_LEGACY = {"device", "web_bundle", "app_policy"}

_FK_BY_NAME = {
    "person_id": "person.id",
    "guardian_id": "person.id",
    "receiver_id": "person.id",
    "given_by": "person.id",
    "created_by": "person.id",
    "entered_by": "person.id",
    "sender_id": "person.id",
    "updated_by": "person.id",
    "updated_device": "device.id",
    "used_device": "device.id",
    "device_id": "device.id",
    "bundle_id": "med_bundle.id",
    "medication_id": "medication.id",
    "schedule_id": "dose_schedule.id",
    "occurrence_id": "dose_occurrence.id",
    "place_id": "symptom_place.id",
    "room_id": "chat_room.id",
    "visit_id": "visit.id",
    "scenario_code": "scenario_def.code",
}


def _utcnow() -> datetime:
    return datetime.now(UTC)


def sa_type(pg: str) -> sa.types.TypeEngine:
    if pg == "uuid":
        return sa.Uuid(as_uuid=False)
    if pg == "text":
        return sa.Text()
    if pg == "bytea":
        return sa.LargeBinary()
    if pg == "jsonb":
        return sa.JSON().with_variant(JSONB(), "postgresql")
    if pg == "integer":
        return sa.Integer()
    if pg == "smallint":
        return sa.SmallInteger()
    if pg == "bigint":
        return sa.BigInteger()
    if pg == "boolean":
        return sa.Boolean()
    if pg == "timestamptz":
        return sa.DateTime(timezone=True)
    if pg == "date":
        return sa.Date()
    if pg == "time":
        return sa.Time()
    if m := re.fullmatch(r"numeric\((\d+),(\d+)\)", pg):
        return sa.Numeric(int(m[1]), int(m[2]))
    raise ValueError(f"모르는 형식: {pg}")


def literal_default(raw: str) -> object | None:
    """spec의 기본값 칸에서 그대로 쓸 수 있는 값만 꺼낸다('오늘'·'now()+7d' 같은 설명은 앱 코드가 채운다)."""
    raw = raw.strip()
    if raw in ("", "null") or "(" in raw:
        return None
    if raw in ("true", "false"):
        return raw == "true"
    if re.fullmatch(r"-?\d+", raw):
        return int(raw)
    if m := re.fullmatch(r"'([^']*)'", raw):
        return m[1]
    return None


@dataclass(frozen=True)
class Col:
    name: str
    pg: str
    required: bool
    protect: str  # E/B/H/T/-


@dataclass(frozen=True)
class TableInfo:
    name: str
    kind: str  # full / global / none
    on_phone: str  # Y / N / R
    cols: tuple[Col, ...]

    def protected(self, code: str) -> tuple[str, ...]:
        return tuple(c.name for c in self.cols if c.protect == code)

    @property
    def has_person(self) -> bool:
        return any(c.name == "person_id" for c in self.cols)


def _columns(name: str, kind: str, cols: list) -> list[tuple]:
    base = spec.COMMON if kind == "full" else spec.COMMON_GLOBAL if kind == "global" else []
    own = {c[0] for c in cols}
    base = [c for c in base if c[0] not in own]
    if name == "person":
        base = [c for c in base if c[0] != "person_id"]
    return base + list(cols)


def _build(name: str, kind: str, cols: list) -> sa.Table:
    columns: list[sa.SchemaItem] = []
    uniques: list[tuple[str, ...]] = []
    for cname, _desc, pg, required, default, cons, _prot, _src in _columns(name, kind, cols):
        args: list = []
        target = re.search(r"FK (\w+)\.(\w+)", cons)
        fk = f"{target[1]}.{target[2]}" if target else _FK_BY_NAME.get(cname)
        if fk and not (name in ("person", "person_key") and cname == "person_id"):
            args.append(sa.ForeignKey(fk))
        kw: dict = {"nullable": not required}
        if "PK" in cons:
            kw["primary_key"] = True
        if re.search(r"(^|[^(])UNIQUE($|[^(])", cons) and "UNIQUE(" not in cons:
            kw["unique"] = True
        lit = literal_default(default)
        if lit is not None:
            kw["default"] = lit
        columns.append(sa.Column(cname, sa_type(pg), *args, **kw))
        for m in re.finditer(r"UNIQUE\(([^)]+)\)", cons):
            uniques.append(tuple(x.strip() for x in m[1].split(",")))
        if (name, cname) in spec.ENUMS:
            vals = ", ".join(f"'{v}'" for v in spec.ENUMS[(name, cname)])
            columns.append(sa.CheckConstraint(f"{cname} IN ({vals})", name=f"ck_{name}_{cname}"))
    for cname, _desc, pg, required, _default, cons, _prot, _src in spec.server_only(name, kind):
        # 서버 전용 열(0048): 폰에 나가지 않는다(INFO에 없음). 사람 열은 요청의 행위자로, 시각은 지금으로 채운다
        args = [sa.ForeignKey(cons.removeprefix("FK "))] if cons.startswith("FK ") else []
        kw = {"nullable": not required}
        if pg == "uuid":
            kw["default"] = actor_default
            if cname == "updated_by":
                kw["onupdate"] = actor_default
        elif pg == "timestamptz":
            kw["default"] = _utcnow
            if cname == "updated_at":
                kw["onupdate"] = _utcnow
        elif (lit := literal_default(_default)) is not None:  # 0049 alert_pref.style 같은 보통 값 열
            kw["default"] = lit
        columns.append(sa.Column(cname, sa_type(pg), *args, **kw))
        if (name, cname) in spec.ENUMS:
            vals = ", ".join(f"'{v}'" for v in spec.ENUMS[(name, cname)])
            columns.append(sa.CheckConstraint(f"{cname} IN ({vals})", name=f"ck_{name}_{cname}"))
    for u in uniques:
        columns.append(sa.UniqueConstraint(*u, name=f"uq_{name}_{'_'.join(u)}"))
    names = {c[0] for c in _columns(name, kind, cols)}
    if "person_id" in names and name != "person":
        columns.append(sa.Index(f"ix_{name}_person", "person_id"))
    if {"person_id", "local_date"} <= names:
        columns.append(sa.Index(f"ix_{name}_person_date", "person_id", "local_date"))
    return sa.Table(name, Base.metadata, *columns)


# 한 번만 만든다(모듈을 다시 읽어도 Base.metadata에 두 번 들어가지 않게)
TABLES: dict[str, sa.Table] = {}
INFO: dict[str, TableInfo] = {}

for _name, _ko, _grp, _desc, _kind, _phone, _cols in spec.TABLES:
    INFO[_name] = TableInfo(
        _name,
        _kind,
        _phone,
        tuple(Col(c[0], c[2], c[3], c[6]) for c in _columns(_name, _kind, _cols)),
    )
    if _name in _LEGACY:
        continue
    TABLES[_name] = Base.metadata.tables.get(_name) or _build(_name, _kind, _cols)

# 동기화 번호(seq) 발급용 한 줄 표. 잠금이 커밋까지 가므로 seq 순서 = 커밋 순서(시퀀스의 빈틈·역전 없음)
SYNC_COUNTER = Base.metadata.tables.get("sync_counter") or sa.Table(
    "sync_counter",
    Base.metadata,
    sa.Column("id", sa.SmallInteger, primary_key=True),
    sa.Column("value", sa.BigInteger, nullable=False),
)

# 폰과 주고받는 표(서버 전용 표 제외)
SYNC_TABLES = tuple(n for n, i in INFO.items() if i.on_phone in ("Y", "R") and n not in _LEGACY)
