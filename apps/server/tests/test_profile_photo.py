"""프로필 사진(B4 v4.69 X7c · X7cs · X7L, 명세 v4.63, 0061 person_photo).

예시 사람: 하늘이(환자 · 본인 폰), 엄마(보호자 폰). 실제 사진 대신 작은 JPEG 머리 · 꼬리만 있는 바이트를 쓴다.
"""

import base64

from tests.test_pair_rule import _invite, _patient
from tests.test_people_sync import Phone, join, rows_of

JPEG = base64.b64encode(b"\xff\xd8\xff\xe0" + b"\x00" * 2000 + b"\xff\xd9").decode()


def _get(phone: Phone, path: str, status: int = 200) -> dict:
    r = phone.c.get(path, headers=phone.h)
    assert r.status_code == status, r.text
    return r.json()


def _pair(client):  # noqa: ANN001, ANN202
    pat, me = _patient(client)
    inv = _invite(pat, me)
    mom = Phone(client)
    join(mom, {"code": inv["code"], "name": "엄마"})
    link = next(c for c in rows_of(mom.pull_all(), "care_link") if c["person_id"] == me and c["guardian_id"] != me)
    return pat, me, mom, link["guardian_id"]


def test_patient_alone_upload_view_remove(client):  # noqa: ANN001
    """환자 혼자: 올리면 내 목록에 보이고, 빼면 사라진다"""
    pat, me = _patient(client)
    assert _get(pat, "/v1/photos") == {"photos": []}
    out = pat.c.put("/v1/me/photo", json={"jpeg": JPEG}, headers=pat.h)
    assert out.status_code == 200 and out.json()["bytes"] == 2006
    assert [p["person_id"] for p in _get(pat, "/v1/photos")["photos"]] == [me]
    assert _get(pat, f"/v1/photos/{me}")["jpeg"] == JPEG
    assert pat.c.delete("/v1/me/photo", headers=pat.h).status_code == 204
    assert _get(pat, "/v1/photos") == {"photos": []}
    _get(pat, f"/v1/photos/{me}", 404)


def test_family_sees_each_others_photo(client):  # noqa: ANN001
    """환자+보호자: 서로의 사진이 보인다(환자 → 엄마 폰, 엄마 → 환자 폰)"""
    pat, me, mom, mom_id = _pair(client)
    assert pat.c.put("/v1/me/photo", json={"jpeg": JPEG}, headers=pat.h).status_code == 200
    assert mom.c.put("/v1/me/photo", json={"jpeg": JPEG}, headers=mom.h).status_code == 200
    assert {p["person_id"] for p in _get(mom, "/v1/photos")["photos"]} == {me, mom_id}
    assert {p["person_id"] for p in _get(pat, "/v1/photos")["photos"]} == {me, mom_id}
    assert _get(pat, f"/v1/photos/{mom_id}")["jpeg"] == JPEG


def test_stranger_cannot_read(client):  # noqa: ANN001
    pat, me = _patient(client)
    assert pat.c.put("/v1/me/photo", json={"jpeg": JPEG}, headers=pat.h).status_code == 200
    other, _ = _patient(client)
    _get(other, f"/v1/photos/{me}", 403)
    assert me not in {p["person_id"] for p in _get(other, "/v1/photos")["photos"]}


def test_rejects_bad_and_large(client):  # noqa: ANN001
    pat, _ = _patient(client)
    r = pat.c.put("/v1/me/photo", json={"jpeg": base64.b64encode(b"PNGxxxxxxx").decode()}, headers=pat.h)
    assert r.status_code == 422 and r.json()["code"] == "PHO0001"
    big = base64.b64encode(b"\xff\xd8\xff" + b"\x00" * (41 * 1024) + b"\xff\xd9").decode()
    r = pat.c.put("/v1/me/photo", json={"jpeg": big}, headers=pat.h)
    assert r.status_code in (413, 422)


def test_withdrawn_consent_blocks_upload(client):  # noqa: ANN001
    """혼자만 볼게요(동의 거둠): 올리지 못한다"""
    pat, _ = _patient(client, agree=False)
    r = pat.c.put("/v1/me/photo", json={"jpeg": JPEG}, headers=pat.h)
    assert r.status_code == 409 and r.json()["code"] == "PHO0003"
