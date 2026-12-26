"""D-1226-10 · 11 · 12: 어른 환자와 가족 두 폰의 소식 · 신호(실기기 12/26).

페르소나: 어른 환자 + 보호자 · 환자 혼자(단독 회귀) · 보호자가 대신 적음. 예시 사람: 하늘이(환자), 엄마(보호자).
"""

from datetime import UTC, datetime

import pytest

from dana import push
from tests.test_invite_account import _confirm, _set_knob
from tests.test_invite_link_ack import _accept
from tests.test_pair_rule import _invite, _patient
from tests.test_people_sync import TODAY, Phone, consent_all, iso, join, nid, rows_of, up


@pytest.fixture
def sent(monkeypatch):  # noqa: ANN001, ANN201
    out: list[str] = []
    monkeypatch.setattr(push, "sender", lambda: lambda t: out.append(t) or True)
    return out


def _pair(client) -> tuple[Phone, str, Phone, str]:  # noqa: ANN001
    pat, me = _patient(client)
    mom = Phone(client)
    gid = join(mom, {"link_token": _invite(pat, me)["link_token"]})["me"]
    pat.post("/v1/devices/push", {"token": "fcm-token-patient-phone"}, 204)
    mom.post("/v1/devices/push", {"token": "fcm-token-mom-phone"}, 204)
    return pat, me, mom, gid


def _pain(p: Phone, me: str, level: int | None, *, important: bool = False, via: str = "self") -> str:
    place = next(x for x in rows_of(p.pull_all(), "symptom_place") if x["person_id"] == me)
    now, rid = iso(datetime.now(UTC)), nid()
    row = {
        "id": rid,
        "person_id": me,
        "place_id": place["id"],
        "place_name": place["name"],
        "severity": level,
        "severity_word": f"a{level}" if level else None,
        "started_at": now,
        "timer_started_at": now if important else None,
        "local_date": TODAY,
        "entered_via": via,
    }
    assert [r["status"] for r in p.push(up("symptom_record", row))] == ["ok"]
    return rid


def _risks(p: Phone) -> list[str]:
    news = [m for m in rows_of(p.pull_all(), "chat_message") if str(m["subject_key"]).startswith("alert:risk:")]
    return [m["body"].split("\n")[0] for m in news]


def test_adult_important_symptom_reaches_family_without_severity(client, sent):  # noqa: ANN001
    """D-1226-11: 세기 없이 시간을 재기 시작해도 바로. 아픈 곳 이름은 넣지 않는다"""
    pat, me, mom, _ = _pair(client)
    _pain(pat, me, None, important=True)
    assert _risks(mom) == ["하늘이가 중요 증상을 기록했어요"]
    assert sent == ["fcm-token-mom-phone"]


@pytest.mark.parametrize(
    ("level", "said"),
    [
        (3, []),
        (4, ["하늘이가 아픈 정도 '매우 심함 4/5'를 기록했어요"]),
        (5, ["하늘이가 아픈 정도 '극심 5/5'를 기록했어요"]),
    ],
)
def test_adult_severe_pain_reaches_family(client, sent, level, said):  # noqa: ANN001
    pat, me, mom, _ = _pair(client)
    _pain(pat, me, level)
    assert _risks(mom) == said
    assert sent == ["fcm-token-mom-phone"] * len(said)


def test_adult_threshold_follows_setting(client, sent):  # noqa: ANN001
    pat, me, mom, _ = _pair(client)
    _set_knob("risk_adult_from", 5)
    _pain(pat, me, 4)
    assert _risks(mom) == [] and sent == []


def test_guardian_who_wrote_it_is_not_told_again(client, sent):  # noqa: ANN001
    _, me, mom, _ = _pair(client)
    _pain(mom, me, 5, important=True, via="guardian")
    assert _risks(mom) == [] and sent == []


def test_family_that_turned_it_off_gets_nothing(client, sent):  # noqa: ANN001
    pat, me, mom, gid = _pair(client)
    pref = next(
        a for a in rows_of(mom.pull_all(), "alert_pref") if a["receiver_id"] == gid and a["kind"] == "risk_card"
    )
    mom.push(up("alert_pref", {"id": pref["id"], "person_id": me, "enabled": False}, pref["version"]))
    _pain(pat, me, 5, important=True)
    assert _risks(mom) == [] and sent == []


def test_alone_patient_gets_no_news_about_self(client, sent):  # noqa: ANN001
    """단독 회귀: 가족이 없으면 소식 줄도 신호도 없다"""
    pat, me = _patient(client)
    pat.post("/v1/devices/push", {"token": "fcm-token-patient-phone"}, 204)
    _pain(pat, me, 5, important=True)
    assert _risks(pat) == [] and sent == []


def _say(p: Phone, me: str, sender: str, kind: str, sender_kind: str) -> None:
    room = next(r for r in rows_of(p.pull_all(), "chat_room") if r["person_id"] == me and r["kind"] == "yeonami")
    row = {
        "id": nid(),
        "person_id": me,
        "room_id": room["id"],
        "sender_kind": sender_kind,
        "sender_id": sender,
        "kind": kind,
        "body": "잘했어!",
        "quiet": kind == "memo",
    }
    assert [r["status"] for r in p.push(up("chat_message", row))] == ["ok"]


def test_cheer_wakes_the_patient_phone_only(client, sent):  # noqa: ANN001
    """D-1226-10: 응원은 환자 폰에만 신호. 가족 메모 · 환자 자신의 말은 신호 없음"""
    pat, me, mom, gid = _pair(client)
    _say(mom, me, gid, "memo", "guardian")
    _say(pat, me, me, "memo", "person")
    assert sent == []
    _say(mom, me, gid, "cheer", "guardian")
    assert sent == ["fcm-token-patient-phone"]


def test_ack_news_is_for_the_inviter_not_the_accepter(client):  # noqa: ANN001
    """D-1226-12: '확인하면 연결돼요'는 초대한 환자 폰에만 내려간다"""
    pat, me = _patient(client)
    consent_all(pat, me)
    inv = _invite(pat, me)
    mom = Phone(client)
    _accept(mom, inv)
    _confirm(pat, inv["invite_id"])

    def acks(p: Phone) -> int:
        return sum(str(m["subject_key"]).startswith("invite:ack:") for m in rows_of(p.pull_all(), "chat_message"))

    assert acks(pat) == 1
    assert acks(mom) == 0


def test_view_only_guardian_cheers_and_confirms_but_not_records(client, sent):  # noqa: ANN001
    """D-1226-28: 대신 적기를 끈 보호자 — 응원과 '나에게 온 소식' 확인은 되고, 메모 · 기록 · 남의 소식은 거절"""
    pat, me, mom, gid = _pair(client)
    r = client.put(f"/v1/people/{me}/guardians/{gid}", json={"permission": "view"}, headers=pat.h)
    assert r.status_code == 204, r.text
    _say(mom, me, gid, "cheer", "guardian")
    room = next(r for r in rows_of(mom.pull_all(), "chat_room") if r["person_id"] == me and r["kind"] == "yeonami")

    def say(**kw) -> str:  # noqa: ANN003
        row = {"id": nid(), "person_id": me, "room_id": room["id"], "sender_kind": "guardian", "sender_id": gid}
        return mom.push(up("chat_message", {**row, "body": "글", "quiet": False, **kw}))[0]["status"]

    assert say(kind="memo") == "forbidden"
    assert say(kind="cheer", sender_id=me) == "forbidden"  # 남의 이름으로는 못 보낸다
    assert say(kind="cheer", sender_kind="person") == "forbidden"

    _pain(pat, me, 5)
    news = [m for m in rows_of(mom.pull_all(), "chat_message") if str(m["subject_key"]).startswith("alert:risk:")]
    assert news and news[0]["subject_key"].endswith(gid)
    m = news[0]
    fix = mom.push(up("chat_message", {"id": m["id"], "state": "answered", "body": "바꿈"}, m["version"]))
    assert fix[0]["status"] == "forbidden"
    assert mom.push(up("chat_message", {"id": m["id"], "state": "answered"}, m["version"]))[0]["status"] == "ok"
    mine = next(x for x in rows_of(pat.pull_all(), "chat_message") if x["kind"] == "cheer")
    assert mom.push(up("chat_message", {"id": mine["id"], "state": "answered"}, mine["version"]))[0]["status"] == (
        "forbidden"
    )
