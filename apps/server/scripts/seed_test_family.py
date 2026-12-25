"""DB-06 초기 적재 · 시험 가구(개발계획서 v4.0 7장, B0).

엄마(보호자 폰) + 하늘이(아이, 아이 폰) + 약 묶음 하나에 A약~F약(아침·저녁).
여러 번 돌려도 같은 결과: 고정 id(uuid5)로 만들고, 돌릴 때마다 앞서 넣은 시험 가구를 지운 뒤 다시 만든다.
실명·실제 병명·실제 약 이름은 쓰지 않는다(하늘이 · A~F약).

쓰는 법(apps/server):
    DANA_DATABASE_URL=sqlite:///dana.db PYTHONPATH=. python scripts/seed_test_family.py
    원격(Azure 등) DB는 --allow-remote 를 붙여야 돈다(실사용자가 생긴 뒤에는 쓰지 않는다).
묶음마다 칸을 더한다: B4 동작 이름 · B6 공지/배너 견본 · 문서 판(seed_*.py 로 나눠 더하고 seed_all.py에 잇는다).
"""

import argparse
import hashlib
import os
import sys
import uuid
from datetime import UTC, date, datetime

import sqlalchemy as sa
from sqlalchemy.orm import Session

from dana import crypto, db, rows
from dana.access import Actor, bypass
from dana.erase import _person_tables
from dana.models import Device, SymptomPhoto
from dana.people import attach_device, create_person
from dana.schema import TABLES

NS = uuid.uuid5(uuid.NAMESPACE_URL, "dana/seed/test-family")
MEDS = ["A약", "B약", "C약", "D약", "E약", "F약"]
SLOTS = ["morning", "dinner"]


def sid(key: str) -> str:
    """시험 가구의 고정 id"""
    return str(uuid.uuid5(NS, key))


MOM, KID, DEVICE, BUNDLE = sid("person/mom"), sid("person/kid"), sid("device/mom"), sid("bundle/1")
PEOPLE = (KID, MOM)


def wipe(s: Session) -> None:
    """앞서 넣은 시험 가구를 지운다(기록 줄 → 연결 → 폰 → 사람 → 키)."""
    p, ap, cl = TABLES["person"], TABLES["alert_pref"], TABLES["care_link"]
    s.execute(sa.delete(SymptomPhoto).where(SymptomPhoto.person_id.in_(PEOPLE)))
    for t in _person_tables():
        s.execute(t.delete().where(t.c.person_id.in_(PEOPLE)))
    s.execute(ap.delete().where(ap.c.receiver_id.in_(PEOPLE)))
    s.execute(cl.delete().where(cl.c.guardian_id.in_(PEOPLE)))
    for t in (TABLES[n] for n in TABLES if n != "person" and "updated_by" in TABLES[n].c):
        s.execute(t.delete().where(t.c.updated_by.in_(PEOPLE)))
    # 폰과 사람이 서로 가리킨다(device.person_id ↔ person.updated_device): 연결을 끊고 사람 → 폰 순서로
    s.execute(sa.update(Device).where(Device.id == DEVICE).values(person_id=None))
    s.execute(p.delete().where(p.c.id.in_(PEOPLE)))
    for t in TABLES.values():  # 이 폰이 가리키는 줄(device_setting 등)
        for col in ("device_id", "updated_device"):
            if col in t.c and t.name != "person":
                s.execute(t.delete().where(t.c[col] == DEVICE))
    s.execute(sa.delete(Device).where(Device.id == DEVICE))
    for pid in PEOPLE:
        crypto.forget(s, pid)


def seed(s: Session, today: date | None = None) -> dict:
    """시험 가구를 (다시) 만든다. 만든 줄 수를 돌려준다."""
    today = today or date.today()
    with bypass(s):
        wipe(s)
        # 로그인할 수 없는 폰: 토큰은 버린 난수의 해시(누구도 이 폰으로 들어올 수 없다)
        dev = Device(id=DEVICE, token_hash=hashlib.sha256(os.urandom(32)).hexdigest())
        s.add(dev)
        s.flush()
        actor = Actor(device_id=DEVICE, person_id=None, phone_kind=None)
        create_person(s, actor, {"id": MOM, "display_name": "엄마", "birth_year": 1985}, guardian_id=MOM)
        attach_device(s, dev, MOM, "guardian_phone")
        create_person(
            s,
            actor,
            {
                "id": KID,
                "display_name": "하늘이",
                "birth_year": today.year - 10,
                "relation": "child",
                "phone_kind": "child",
            },
            guardian_id=MOM,
        )

        def put(table: str, values: dict) -> None:
            rows.insert(s, table, values, actor_person=MOM, actor_device=DEVICE)

        at = datetime.now(UTC)
        for kind in ("share", "sensitive", "overseas", "legal_rep"):
            put(
                "consent",
                {
                    "id": sid(f"consent/{kind}"),
                    "person_id": KID,
                    "given_by": MOM,
                    "kind": kind,
                    "granted": True,
                    "method": "screen_check",
                    "text_version": "seed",
                    "at": at,
                },
            )
        put("med_bundle", {"id": BUNDLE, "person_id": KID, "kind": "bundle", "name": "시험 처방 1"})
        for slot in SLOTS:
            put(
                "dose_schedule",
                {
                    "id": sid(f"schedule/{slot}"),
                    "person_id": KID,
                    "bundle_id": BUNDLE,
                    "slot": slot,
                    "starts_date": today,
                },
            )
        for name in MEDS:
            med = sid(f"med/{name}")
            put(
                "medication",
                {
                    "id": med,
                    "person_id": KID,
                    "bundle_id": BUNDLE,
                    "name": name,
                    "source": "manual",
                    "prescribed_date": today,
                    "days_supply": 7,
                },
            )
            for slot in SLOTS:
                put(
                    "schedule_item",
                    {
                        "id": sid(f"item/{name}/{slot}"),
                        "person_id": KID,
                        "schedule_id": sid(f"schedule/{slot}"),
                        "medication_id": med,
                    },
                )
    return {"people": len(PEOPLE), "medication": len(MEDS), "dose_schedule": len(SLOTS)}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--allow-remote", action="store_true", help="로컬(sqlite·localhost)이 아닌 DB에도 넣기")
    a = ap.parse_args()
    u = db.url()
    if not (u.startswith("sqlite") or "@localhost" in u or "@127.0.0.1" in u) and not a.allow_remote:
        sys.exit("원격 DB입니다. 정말 넣으려면 --allow-remote")
    with db.session_factory()() as s, s.begin():
        out = seed(s)
    print(f"시험 가구 적재: {out}")


if __name__ == "__main__":
    main()
