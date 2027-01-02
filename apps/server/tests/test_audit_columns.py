"""공통 4열(0048 · 감사 열 점검 v4.0 · 데이터 사전 v4.15 2.3절).

- 고칠 수 있는 모든 표에 created_at · created_by · updated_at · updated_by, 로그 표는 시각 + 행위자.
- 가족 표 created_by는 서버만 채우고 폰에 나가지 않는다(폰 DB · APK 영향 없음).
- chat_message.sent_at = 폰이 보낸 때(미래면 서버 시각).
- 관리자 웹으로 쓴 줄은 그 관리자(admin_user.id)가 created_by · updated_by.
예시 이름은 지어낸 것(실명 · 약 이름 없음).
"""

import os
import uuid
from datetime import UTC, datetime, timedelta

import pytest
import sqlalchemy as sa

from tests.test_admin_a0 import get, token
from tests.test_admin_a1 import post, sql
from tests.test_admin_a6 import patch
from tests.test_people_sync import Phone, consent_all, iso, nid, rows_of, up

# 실제 열 · 값을 SQL로 읽는다(CI와 같은 PostgreSQL에서만)
pytestmark = pytest.mark.skipif(not os.environ.get("DANA_TEST_DATABASE_URL"), reason="실제 DB 열은 PostgreSQL에서만")

FOUR = {"created_at", "created_by", "updated_at", "updated_by"}
# 더하기만 하는 로그 · 집계 표: 시각 열 + 행위자 열(점검 표 4-2). 값은 (시각, 행위자)
LOGS = {
    "admin_access_log": ("at", "admin_id"),
    "admin_audit": ("at", "admin_id"),
    "event_trace": ("at", "device_id"),
    "push_log": ("at", "device_id"),
    "metric_event": ("at", "device_hash"),
    "job_run": ("started_at", "admin_id"),
    "notice_read": ("read_at", "person_id"),
    "faq_feedback": ("created_at", None),  # 누가 눌렀는지 남기지 않는다(숫자만, 설계)
    "support_message": ("created_at", "created_by"),
    "support_attachment": ("created_at", "person_id"),
    "support_device_info": ("sent_at", "person_id"),
    "error_tally": ("hour", None),  # 시간별 건수
    "sync_counter": (None, None),  # 번호 한 칸
}


def u(v) -> str | None:  # noqa: ANN001 — DB uuid 값(PostgreSQL uuid · SQLite 32자)을 같은 글로
    return None if v is None else str(uuid.UUID(str(v)))


def aware(v):  # noqa: ANN001, ANN201 — SQLite는 시간대를 저장하지 않는다
    return v if v is None or v.tzinfo else v.replace(tzinfo=UTC)


def test_every_table_has_four_columns_or_log_pair(client):
    """AT-DB-AUDIT-01: 실제 DB(마이그레이션 끝)의 모든 표가 공통 4열이거나 로그 시각 + 행위자"""
    from dana.db import engine

    insp = sa.inspect(engine())
    names = set(insp.get_table_names()) - {"alembic_version"}
    # 0053 support_fix · auto_question · admin_push_sub · 0055 code_meta · setting_meta · 0056 · 0057 account 3개
    # 0061 person_photo · 0063 person_erase · person_idle · 0065 med_pause_time
    # 0066 visit_sheet_record · visit_sheet_question
    # 0069 cm_* 13개(같은 병 모임)
    # 0071 ref_disease · ref_rare_disease · cm_condition_code · cm_name_ask
    # 0072 place_word · place_word_condition
    # 0073 cm_stage_value
    # 0074 대화(cm_message 등 10개)
    # 0075 경험 나눔(cm_post 등 6개)
    # 0078 cm_push · cm_check
    # 0088 family_memo 4개(환자 방 가족 메모)
    assert len(names) == 129
    missing = {}
    for t in sorted(names):
        cols = {c["name"]: c for c in insp.get_columns(t)}
        if t in LOGS:
            at, who = LOGS[t]
            assert at is None or at in cols, t
            assert who is None or who in cols, t
            continue
        if FOUR - set(cols):
            missing[t] = FOUR - set(cols)
        for c in ("created_at", "updated_at"):
            if c in cols:
                typ = cols[c]["type"]
                assert isinstance(typ, sa.DateTime), (t, c)
                assert insp.bind.dialect.name != "postgresql" or typ.timezone, (t, c)  # timestamptz
    assert missing == {}
    assert "sent_at" in {c["name"] for c in insp.get_columns("chat_message")}


def test_family_rows_created_by_server_only(family):
    """AT-DB-AUDIT-02: 가족 표 created_by는 서버가 채우고(폰 값 무시) 폰에는 나가지 않음 · 말풍선 sent_at"""
    mom, me, kid = family["mom"], family["me"], family["kid"]
    consent_all(mom, me)
    room = next(r for r in rows_of(mom.pull_all(), "chat_room") if r["person_id"] == me)["id"]
    sent = datetime.now(UTC).replace(microsecond=0) - timedelta(minutes=3)
    m1, m2 = nid(), nid()
    msg = {"person_id": me, "room_id": room, "sender_kind": "person", "sender_id": me, "kind": "memo", "body": "안녕"}
    res = mom.push(
        up("chat_message", {"id": m1, **msg, "created_at": iso(sent)}),
        # 폰 시계가 미래로 틀어져 있으면 서버 시각
        up("chat_message", {"id": m2, **msg, "created_at": iso(datetime.now(UTC) + timedelta(hours=2))}),
    )
    assert [r["status"] for r in res] == ["ok", "ok"], res
    # 폰이 created_by를 보내면 없는 열로 거절(폰은 이 열을 모른다)
    bad = mom.push(up("chat_message", {"id": nid(), **msg, "created_by": kid}))
    assert bad[0]["status"] == "invalid", bad
    r = {
        u(x.id): x
        for x in sql(
            "SELECT id, created_by, updated_by, created_at, sent_at FROM chat_message WHERE id IN (:a, :b)", a=m1, b=m2
        )
    }
    assert u(r[m1].created_by) == me and u(r[m1].updated_by) == me
    assert abs(aware(r[m1].sent_at) - sent) < timedelta(seconds=1) and aware(r[m1].created_at) > aware(r[m1].sent_at)
    assert aware(r[m2].sent_at) <= datetime.now(UTC) + timedelta(seconds=5)
    # 폰 받기에는 서버 전용 열이 없다
    pulled = next(x for x in rows_of(mom.pull_all(), "chat_message") if x["id"] == m1)
    assert "created_by" not in pulled and "sent_at" not in pulled
    # 사람 줄: 만든 사람 = 엄마(아이를 만든 보호자)
    assert u(sql("SELECT created_by FROM person WHERE id = :p", p=kid).scalar()) == me
    # 서버가 처음 만든 줄(기본 아픈 곳 등)도 만든 사람이 채워짐
    n = sql("SELECT count(*) FROM symptom_place WHERE person_id = :p AND created_by IS NULL", p=kid).scalar()
    assert n == 0


def test_device_setting_and_device_by_person(client):
    """AT-DB-AUDIT-03: 기기 설정(전역 표)도 만든 · 고친 사람 = 그 폰의 사람"""
    ph = Phone(client)
    me = ph.post("/v1/me/person", {"display_name": "엄마", "birth_year": 1985}, 201)["person_id"]
    # 첫 연결 때 서버가 만든 기본 설정 줄 → 폰이 고침
    row = next(r for r in rows_of(ph.pull_all(), "device_setting") if r["device_id"] == ph.device_id)
    sid = row["id"]
    res = ph.push(up("device_setting", {**row, "quiet_start": "23:00"}, base=row["version"]))
    assert res[0]["status"] == "ok", res
    x = sql("SELECT created_by, updated_by FROM device_setting WHERE id = :i", i=sid).one()
    assert u(x.created_by) == me and u(x.updated_by) == me


def test_admin_writes_are_stamped_with_admin(admin, family):
    """AT-DB-AUDIT-04: 관리자 웹으로 쓴 공지 · 들어옴 기록 = 그 관리자, 고치면 updated_*가 바뀜"""
    c, _ = admin
    assert get(c, "/admin/api/me", token()).status_code == 200
    aid = u(sql("SELECT id FROM admin_user WHERE alias = '운영자 A'").scalar())
    assert u(sql("SELECT admin_id FROM admin_access_log ORDER BY at DESC LIMIT 1").scalar()) == aid
    day = (datetime.now(UTC) + timedelta(hours=9)).date().isoformat()
    body = {"title": "점검 안내", "body": "점검 중에도 약 알람은 울려요", "starts": day}
    r = post(c, "/admin/api/notices", body)
    assert r.status_code == 200, r.text
    nid_ = r.json()["id"]
    n0 = sql("SELECT created_by, updated_by, created_at, updated_at FROM notice WHERE id = :i", i=nid_).one()
    assert u(n0.created_by) == aid and u(n0.updated_by) == aid and n0.created_at is not None
    assert patch(c, f"/admin/api/notices/{nid_}", body | {"body": "고친 글"}).status_code == 200
    n1 = sql("SELECT created_by, updated_by, created_at, updated_at FROM notice WHERE id = :i", i=nid_).one()
    assert n1.created_at == n0.created_at and n1.updated_at >= n0.updated_at and u(n1.updated_by) == aid


def test_job_rows_have_no_person(client):
    """AT-DB-AUDIT-05: 행위자 없는 서버 작업(요청 밖)은 사람 칸을 비운다 · 앞 요청의 행위자가 남지 않음"""
    from dana.db import session_factory
    from dana.models import Banner

    ph = Phone(client)
    ph.post("/v1/me/person", {"display_name": "엄마", "birth_year": 1985}, 201)
    with session_factory()() as db:
        b = Banner(title="새 기능", alt_text="새 기능")
        db.add(b)
        db.commit()
        assert b.created_by is None and b.updated_by is None and b.created_at is not None
