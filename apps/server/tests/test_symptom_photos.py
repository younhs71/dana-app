"""아픈 곳 사진(S1, FR-SYE-006 · NFR-STO-001): 서버 비공개 보관소에 암호화해 두고 가족도 본다.
동영상은 서버에 오지 않는다.
예시 이름은 지어낸 것."""

import base64
import os
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest

from tests.conftest import SECRET
from tests.test_people_sync import Phone, consent_all, iso, nid, up

JPEG = b"\xff\xd8\xff\xe0" + b"dana-photo" * 20
DATA = base64.b64encode(JPEG).decode()


def agree(phone: Phone, pid: str, version: str = "dana-1.2-2026-12-25", granted: bool = True) -> None:
    row = {"id": nid(), "person_id": pid, "given_by": pid, "kind": "sensitive", "granted": granted}
    row |= {"method": "screen_check", "text_version": version, "at": iso(datetime.now(UTC))}
    assert phone.push(up("consent", row))[0]["status"] == "ok"


def symptom(phone: Phone, pid: str) -> str:
    rid, place = nid(), nid()
    assert phone.push(up("symptom_place", {"id": place, "person_id": pid, "name": "머리"}))[0]["status"] == "ok"
    at = iso(datetime.now(UTC) - timedelta(minutes=5))
    row = {"id": rid, "person_id": pid, "place_id": place, "local_date": date.today().isoformat(), "started_at": at}
    row |= {"entered_via": "guardian", "severity": 3, "severity_word": "c_much"}
    res = phone.push(up("symptom_record", row))[0]
    assert res["status"] == "ok", res
    return rid


def send(phone: Phone, rid: str, status: int = 201, photo_id: str | None = None, data: str = DATA) -> dict:
    return phone.post("/v1/symptom-photos", {"id": photo_id or nid(), "record_id": rid, "data": data}, status)


def ids(phone: Phone, pid: str) -> list[str]:
    r = phone.c.get(f"/v1/symptom-photos?person_id={pid}", headers=phone.h)
    assert r.status_code == 200, r.text
    return [x["id"] for x in r.json()["items"]]


@pytest.fixture()
def scene(family):  # noqa: ANN001, ANN201
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    agree(mom, kid)
    return mom, kid, symptom(mom, kid)


def blobs() -> list[Path]:
    root = Path(os.environ["DANA_PHOTO_DIR"])
    return list(root.iterdir()) if root.exists() else []


def test_add_list_read_encrypted(scene):
    mom, kid, rid = scene
    pid = send(mom, rid)["id"]
    assert ids(mom, kid) == [pid]
    r = mom.c.get(f"/v1/symptom-photos/{pid}", headers=mom.h)
    assert base64.b64decode(r.json()["data"]) == JPEG and r.headers["cache-control"] == "no-store"
    assert len(blobs()) == 1 and b"dana-photo" not in blobs()[0].read_bytes()  # 보관소에는 암호문만
    send(mom, rid, photo_id=pid)  # 답을 못 받아 다시 보내도 한 장
    assert ids(mom, kid) == [pid]


def test_stranger_cannot_see_or_touch(scene, client):
    mom, kid, rid = scene
    pid = send(mom, rid)["id"]
    other = Phone(client)
    other.post("/v1/me/person", {"display_name": "다른 집", "birth_year": 1980}, 201)
    assert client.get(f"/v1/symptom-photos?person_id={kid}", headers=other.h).status_code == 404
    assert client.get(f"/v1/symptom-photos/{pid}", headers=other.h).status_code == 404
    assert client.delete(f"/v1/symptom-photos/{pid}", headers=other.h).status_code == 404
    assert send(other, rid, 409)["code"] == "SYM0001"
    assert client.get(f"/v1/symptom-photos/{pid}").status_code in (401, 403)
    assert ids(mom, kid) == [pid]


def test_needs_new_consent_text(family):
    mom, kid = family["mom"], family["kid"]
    consent_all(mom, kid, child=True)
    rid = symptom(mom, kid)
    assert send(mom, rid, 403)["code"] == "SYM0004"
    agree(mom, kid, "dana-1.1-2026-12-20")
    assert send(mom, rid, 403)["code"] == "SYM0004"
    agree(mom, kid)
    send(mom, rid)
    agree(mom, kid, granted=False)  # 거두면 새 사진을 받지 않는다
    assert send(mom, rid, 403)["code"] == "SYM0004"


def test_limits_and_bad_input(scene, client):
    mom, _, rid = scene
    assert send(mom, nid(), 409)["code"] == "SYM0001"  # 기록이 아직 안 올라옴
    for bad in ("%%%", base64.b64encode(b"GIF89a").decode(), base64.b64encode(JPEG + b"0" * 1024 * 1024).decode()):
        assert send(mom, rid, 413, data=bad)["code"] == "SYM0002"
    for _ in range(3):
        send(mom, rid)
    assert "3장" in send(mom, rid, 413)["message"]
    assert len(blobs()) == 3


def test_remove_one_and_deleted_record(scene, client):
    mom, kid, rid = scene
    a, b = send(mom, rid)["id"], send(mom, rid)["id"]
    assert client.delete(f"/v1/symptom-photos/{a}", headers=mom.h).status_code == 204
    assert ids(mom, kid) == [b] and len(blobs()) == 1
    row = next(c["row"] for c in mom.pull_all(person_id=kid) if c["table"] == "symptom_record")
    assert mom.push(up("symptom_record", {"id": rid, "person_id": kid}, row["version"], "delete"))[0]["status"] == "ok"
    assert ids(mom, kid) == [] and client.get(f"/v1/symptom-photos/{b}", headers=mom.h).status_code == 404
    out = client.post("/internal/jobs/tick", headers={"X-Dana-Internal": SECRET}).json()
    assert out["photos_purged"] == 1 and blobs() == []


def test_erase_drops_photos(scene):
    from dana import symptom_photos
    from dana.access import bypass
    from dana.db import session_factory

    mom, kid, rid = scene
    send(mom, rid)
    with session_factory()() as db, bypass(db):
        assert symptom_photos.purge_person(db, kid) == 1
        db.commit()
    assert ids(mom, kid) == [] and blobs() == []
