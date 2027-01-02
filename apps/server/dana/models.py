"""최소 배포 구조의 표(기기·화면 묶음·앱 정책). 업무 표는 schema.py가 schema_spec.py에서 만든다."""

import uuid
from datetime import UTC, date, datetime

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    LargeBinary,
    Numeric,
    SmallInteger,
    String,
    Text,
    Uuid,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import TypeEngine

from .db import Base, actor_default


def _now() -> datetime:
    return datetime.now(UTC)


def _uuid() -> str:
    return str(uuid.uuid4())


def _json() -> TypeEngine:
    """PostgreSQL은 jsonb. 비움(None)은 JSON null이 아니라 SQL NULL로"""
    return JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql")


# 공통 4열(데이터 사전 v4.15 2.3절, 0048): 만든 때 · 만든 사람 ·고친 때 ·고친 사람.
# 사람 = 폰 요청이면 person.id, 관리자 요청이면 admin_user.id, 서버 작업(배치 · CI)이면 비움. 서버가 채운다
def _created_at() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), default=_now)


def _updated_at() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


def _created_by() -> Mapped[str | None]:
    return mapped_column(Uuid(as_uuid=False), nullable=True, default=actor_default)


def _updated_by() -> Mapped[str | None]:
    return mapped_column(Uuid(as_uuid=False), nullable=True, default=actor_default, onupdate=actor_default)


class Device(Base):
    """기기 하나. 토큰은 해시만 저장한다."""

    __tablename__ = "device"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # F-03: 왜 풀렸나 admin(운영자) / transfer(새 폰으로 옮김) / erase(모두 지우기) /
    # account(Google 계정으로 새 폰이 이어받음, 0057) /
    # expired(옮기기를 마치지 않은 새 폰, 0080). 풀린 폰은 DEV0003을 받는다
    revoke_reason: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # 0070: 이어받아 풀린 폰이 안 보낸 기록을 마지막으로 다 올린 때. 채워지면 더 받지 않는다(handover.py)
    handover_done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 0080: 옮기는 중인 새 폰(받기만 됨)의 마칠 기한. 마치면 비운다. 기한이 지나 풀린 폰은 값이 남는다(moves.py)
    moving_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 0080: 폰이 알려 준 약 알람 상태. 알림 허락 · 정확한 시각 · 다음 알림이 걸렸나(걸 약이 없으면 비움) · 본 때
    notify_ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    exact_ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    alarm_next_ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    alarm_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 앱이 보내는 판 머리글(X-Dana-App) 그대로. 누가 어느 판을 쓰는지 운영 확인용
    app_version: Mapped[str | None] = mapped_column(String(40), nullable=True)
    # O03r '이전 폰' 이름의 바탕: User-Agent의 기종 코드(0062, 사람이 지은 이름 아님)
    phone_model: Mapped[str | None] = mapped_column(String(40), nullable=True)
    # 0084: android / ios. 판 머리글에서 읽는다. 이미 있던 폰은 모두 안드로이드
    platform: Mapped[str] = mapped_column(String(10), default="android", server_default="android")
    # 이 폰을 쓰는 사람과 역할. 초대를 받기 전에는 비어 있다(데이터모델 D1: 사람과 폰은 다르다)
    person_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), nullable=True)
    role: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # FCM 토큰(앱 단 암호화, 보안설계서 4장)
    push_token: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    # D-070: 초대 코드 틀린 수(10분 창). 메모리에 두면 컨테이너가 0대로 줄었다 다시 뜰 때 셈이 사라진다
    code_fail_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    code_fail_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # A1(DB-ADM-04): 이 폰이 마지막으로 받아 간 서버 순번과 때(실행 이력 '받아 감' 단계 · 상태판 동기화 지연)
    last_pull_seq: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    last_pull_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # A5: 이 폰이 마지막으로 받아 간 약 사전 판(교정표 판 포함 ETag)과 때(기기별 적용 결과)
    dict_etag: Mapped[str | None] = mapped_column(String(40), nullable=True)
    dict_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 0063: 사람이 앱을 연 때(알림에서 '먹었어요'를 누른 때도). last_seen_at은 푸시로 저절로 깨어나도 바뀐다
    last_open_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 0048 공통 4열
    updated_at: Mapped[datetime] = _updated_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class WebBundle(Base):
    """서명된 화면 묶음. 파일은 보관소(로컬 폴더·Blob)에, 여기는 확인 정보만."""

    __tablename__ = "web_bundle"

    version: Mapped[int] = mapped_column(Integer, primary_key=True)
    sha256: Mapped[str] = mapped_column(String(64))
    min_bridge: Mapped[int] = mapped_column(Integer)
    signature: Mapped[str] = mapped_column(Text)
    size: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # A5: 거둬들인 묶음(아직 안 받은 폰에 주지 않음). 폰은 낮은 판으로 내려가지 않으므로 받은 폰은 그대로
    withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 0048 공통 4열
    updated_at: Mapped[datetime] = _updated_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class AppPolicy(Base):
    """한 줄짜리 정책. min_native보다 낮은 앱은 업데이트 안내, web_mode=BUILTIN이면 APK 안 화면으로(비상 스위치)."""

    __tablename__ = "app_policy"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    min_native: Mapped[int] = mapped_column(Integer, default=1)
    # 0084: 아이폰 앱의 최소 판(판 번호를 따로 센다)
    min_native_ios: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    web_mode: Mapped[str] = mapped_column(String(10), default="AUTO")
    # 원격 스위치(JSON 글). 앱이 켜질 때 /v1/app/version으로 받는다. 비어 있으면 기본값(support.DEFAULT_SWITCHES)
    switches: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 도움·문의 하루 한 번 묶음 메일을 마지막으로 보낸 때
    support_digest_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 0048 공통 4열
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


# ── 약 목록(공공데이터 · 식약처): 사람 기록이 아닌 공개 참고 자료. 폰으로 동기화하지 않고 서버 배치가 하루 한 번 채운다


class DrugItem(Base):
    """의약품 제품 허가 목록(MD1 자동완성). 품목기준코드가 열쇠"""

    __tablename__ = "drug_item"

    item_seq: Mapped[str] = mapped_column(String(20), primary_key=True)
    item_name: Mapped[str] = mapped_column(Text)
    # 찾기용: 띄어쓰기·괄호 뺀 소문자, 한글 초성
    name_key: Mapped[str] = mapped_column(Text, index=True)
    chosung: Mapped[str] = mapped_column(Text, index=True)
    entp_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    etc_otc: Mapped[str | None] = mapped_column(String(20), nullable=True)
    edi_code: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 제품 사진(허가 목록의 큰 사진, 표본에서 56%가 있음). 낱알 사진이 없을 때 씀
    image_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 취소·취하 품목은 찾기에서 뺀다(MD-DATA-03)
    canceled: Mapped[bool] = mapped_column(Boolean, default=False)
    # 아픈 곳 고르기: 허가 문서에 적힌 말 [[말 번호, 흔함 0/1] …]. 비움 = 아직 안 읽음, [] = 읽었지만 없음
    place_words: Mapped[list | None] = mapped_column(_json(), nullable=True)
    seen_run: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # 0048 공통 4열
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class DrugPill(Base):
    """의약품 낱알식별(MD1b): 모양 · 색 · 새긴 글자 · 낱알 사진 주소"""

    __tablename__ = "drug_pill"

    item_seq: Mapped[str] = mapped_column(String(20), primary_key=True)
    item_name: Mapped[str] = mapped_column(Text)
    entp_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    image_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    print_front: Mapped[str | None] = mapped_column(Text, nullable=True)
    print_back: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 찾기용: 앞뒤 새긴 글자를 띄어쓰기 빼고 대문자로 한 줄
    print_key: Mapped[str] = mapped_column(Text, default="")
    shape: Mapped[str | None] = mapped_column(String(40), nullable=True)
    color1: Mapped[str | None] = mapped_column(String(40), nullable=True)
    color2: Mapped[str | None] = mapped_column(String(40), nullable=True)
    line_front: Mapped[str | None] = mapped_column(String(40), nullable=True)
    line_back: Mapped[str | None] = mapped_column(String(40), nullable=True)
    form_name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    seen_run: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # 0048 공통 4열
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class DrugEasy(Base):
    """의약품개요정보(e약은요): 일반의약품 위주의 쉬운 설명(MP2 안내 · 약 정보 보기)"""

    __tablename__ = "drug_easy"

    item_seq: Mapped[str] = mapped_column(String(20), primary_key=True)
    item_name: Mapped[str] = mapped_column(Text)
    efcy: Mapped[str | None] = mapped_column(Text, nullable=True)
    use_method: Mapped[str | None] = mapped_column(Text, nullable=True)
    atpn_warn: Mapped[str | None] = mapped_column(Text, nullable=True)
    atpn: Mapped[str | None] = mapped_column(Text, nullable=True)
    intrc: Mapped[str | None] = mapped_column(Text, nullable=True)
    se: Mapped[str | None] = mapped_column(Text, nullable=True)
    deposit: Mapped[str | None] = mapped_column(Text, nullable=True)
    image_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    seen_run: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # 0048 공통 4열
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class DrugUsage(Base):
    """의약품 제품 허가 상세의 용법용량(처방 약 읽기 1일 1회 약 복용 시간, 12/25 희성님 '허가 상세 받아 용법 칸 추가').
    원문 XML은 글만 남겨 둔다. 취소 · 취하 상태는 원천 글 그대로(정상/취소/취하) — 고르기는 파서(drug_info.js)가 한다"""

    __tablename__ = "drug_usage"

    item_seq: Mapped[str] = mapped_column(String(20), primary_key=True)
    item_name: Mapped[str] = mapped_column(Text)
    # 찾기용: 띄어쓰기·괄호 뺀 소문자(drug_item.name_key와 같은 규칙)
    name_key: Mapped[str] = mapped_column(Text, index=True)
    ud_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    cancel_name: Mapped[str | None] = mapped_column(String(20), nullable=True)
    seen_run: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class DrugSync(Base):
    """원천마다 배치 진행(이어 받기). run이 한 바퀴, page가 다음에 받을 쪽"""

    __tablename__ = "drug_sync"

    source: Mapped[str] = mapped_column(String(20), primary_key=True)
    run: Mapped[int] = mapped_column(Integer, default=1)
    page: Mapped[int] = mapped_column(Integer, default=1)
    total: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rows: Mapped[int] = mapped_column(Integer, default=0)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_error_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 0048 공통 4열
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


# ── 도움·문의(FR-COM-004~008, B4 v0.82 X10~X13a): 운영팀과 1:1. 주인(person_id)만 읽고 쓴다(RLS). 동기화 표가 아니다


class SupportTicket(Base):
    __tablename__ = "support_ticket"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    # 주인(이 폰의 사람). 가족도 못 본다
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), index=True)
    kind: Mapped[str] = mapped_column(String(10))  # question / bug
    category: Mapped[str] = mapped_column(String(20))
    title: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)  # 암호화
    status: Mapped[str] = mapped_column(String(10), default="received")
    target_device: Mapped[str | None] = mapped_column(String(10), nullable=True)  # bug: this / child
    ref_no: Mapped[str] = mapped_column(String(16), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # 운영자가 마지막으로 답한 때 · 사용자가 마지막으로 본 때(X1 '답 n' 알약)
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # F-04 누가 닫았나: user(해결됐어요) · operator(운영자가 해결로 바꿈)
    resolved_by: Mapped[str | None] = mapped_column(String(10), nullable=True)
    user_read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 관리자 웹 A4(DB-ADM-06): 내부 단계 · 담당(짧은 글, 이름 말고 역할 · 세션) · 분류(운영 문의 · 결함 · 개선)
    stage: Mapped[str] = mapped_column(String(12), default="received")
    assignee: Mapped[str | None] = mapped_column(String(20), nullable=True)
    triage: Mapped[str | None] = mapped_column(String(10), nullable=True)
    purge_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    # 0053 오류 신고 자동 처리: 자동 처리용 메일을 보낸 때(비면 아직, 주기 작업이 보낸다)
    auto_mailed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 0075: 모임에서 온 물음이면 그 모임
    cm_group_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_group.id"), nullable=True)
    # 0048 공통 4열
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class SupportMessage(Base):
    __tablename__ = "support_message"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    ticket_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("support_ticket.id"), index=True)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    author: Mapped[str] = mapped_column(String(10))  # user / operator
    body: Mapped[bytes] = mapped_column(LargeBinary)  # 암호화
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # 0083 글을 보낸 때의 폰(말풍선에는 안 보임, 관리자 화면 · 자동 처리 메일에만)
    app_ver: Mapped[str | None] = mapped_column(String(40), nullable=True)
    web_ver: Mapped[str | None] = mapped_column(String(40), nullable=True)
    model: Mapped[str | None] = mapped_column(String(60), nullable=True)
    os: Mapped[str | None] = mapped_column(String(40), nullable=True)
    # 0048 행위자(이용자 글 = person.id, 운영자 답 = admin_user.id)
    created_by: Mapped[str | None] = _created_by()


class SupportAttachment(Base):
    __tablename__ = "support_attachment"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    ticket_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("support_ticket.id"), index=True)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    # 0083 어느 글에 붙었나. 비면 0083 전에 받은 사진(전에 알린 대로 문의와 함께 1년)
    message_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("support_message.id"), nullable=True)
    name: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)  # 문서 이름(암호화)
    mime: Mapped[str] = mapped_column(String(100))
    size: Mapped[int] = mapped_column(Integer)
    data: Mapped[bytes] = mapped_column(LargeBinary)  # 암호화(사진 · 문서 바이트의 base64). 지운 뒤에는 빈 값
    purged_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )  # 보관 기간이 지나 지운 때
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class SupportDeviceInfo(Base):
    """오류 신고의 '함께 보낼 정보'. 사용자가 끈 칸은 비운다. 건강 기록 · 약 이름 · 병명 칸은 없다(만들지 않음)"""

    __tablename__ = "support_device_info"

    ticket_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("support_ticket.id"), primary_key=True)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    app_ver: Mapped[str | None] = mapped_column(String(40), nullable=True)
    web_ver: Mapped[str | None] = mapped_column(String(40), nullable=True)
    model: Mapped[str | None] = mapped_column(String(60), nullable=True)
    os: Mapped[str | None] = mapped_column(String(40), nullable=True)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # R-1220-04 진단 기록(JSON 글): 최근 약 시각 · 일정 바뀜 — 시각 · 칸 · 날짜 · 화면 이름만
    trail: Mapped[str | None] = mapped_column(Text, nullable=True)


class FaqItem(Base):
    """자주 묻는 질문(운영자가 쓰고 모두 읽음, FR-COM-006). 실명 · 병명 · 약 이름 없이"""

    __tablename__ = "faq_item"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    category: Mapped[str] = mapped_column(String(20))
    question: Mapped[str] = mapped_column(Text)
    answer: Mapped[str] = mapped_column(Text)
    ord: Mapped[int] = mapped_column(Integer, default=0)
    published: Mapped[bool] = mapped_column(Boolean, default=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    # 관리자 웹 A4: 판(게시할 때마다 +1, 0 = 한 번도 게시 안 함) · 고치는 중인 초안(게시하면 위 칸으로 옮기고 비움).
    # 앱은 게시된 question · answer만 받는다(초안은 폰에 가지 않음)
    version: Mapped[int] = mapped_column(Integer, default=0)
    draft_question: Mapped[str | None] = mapped_column(Text, nullable=True)
    draft_answer: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 0048 공통 4열
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class FaqFeedback(Base):
    """도움이 됐어요/안 됐어요. 누가 눌렀는지는 남기지 않는다(숫자만)"""

    __tablename__ = "faq_feedback"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    faq_id: Mapped[str] = mapped_column(String(40), ForeignKey("faq_item.id"), index=True)
    helpful: Mapped[bool] = mapped_column(Boolean)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class AdminAccessLog(Base):
    """운영자 웹 접속 기록(누가 언제 무엇을 봤나). 접속 주소는 해시 앞 16자만"""

    __tablename__ = "admin_access_log"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    action: Mapped[str] = mapped_column(String(30))
    target: Mapped[str | None] = mapped_column(String(40), nullable=True)
    ip_hash: Mapped[str | None] = mapped_column(String(16), nullable=True)
    # 0048: 들어온 관리자(행위자). 대상 칸의 별명과 같은 사람
    admin_id: Mapped[str | None] = mapped_column(
        Uuid(as_uuid=False), ForeignKey("admin_user.id"), nullable=True, default=actor_default
    )


class AdminUser(Base):
    """관리자 웹 운영자(DB-ADM-01, 데이터 사전 v4.7). 메일 원문은 두지 않는다(해시만).

    명단 원문은 Cloudflare · GitHub Secrets에만.

    처음 들어올 때 서버가 만든다(별명 '운영자 A'부터 차례로, 역할 기술운영). 끄면(enabled=false) 명단에 있어도 403.
    """

    __tablename__ = "admin_user"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    email_hash: Mapped[str] = mapped_column(String(64), unique=True)
    alias: Mapped[str] = mapped_column(String(20), unique=True)
    role: Mapped[str] = mapped_column(String(20), default="ops")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 0048 공통 4열
    updated_at: Mapped[datetime] = _updated_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class AdminAudit(Base):
    """관리자 조치 감사(DB-ADM-02). 누가 · 무엇을 · 어디에 · 왜 · 결과.

    더하기만(PostgreSQL RLS로 고치기 · 지우기 막힘).
    """

    __tablename__ = "admin_audit"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    # 비면 사람이 아닌 자동 조치(CI 자동 공개, 0049). 화면에는 'CI 자동'으로 나온다
    admin_id: Mapped[str | None] = mapped_column(
        Uuid(as_uuid=False), ForeignKey("admin_user.id"), index=True, nullable=True
    )
    action: Mapped[str] = mapped_column(String(40))
    target: Mapped[str | None] = mapped_column(String(60), nullable=True)
    reason: Mapped[str] = mapped_column(Text)
    result: Mapped[str] = mapped_column(String(10))


class AdminSetting(Base):
    """관리자 웹에서 바꾸는 운영 값(A6, 0046). 지금은 cost_credit('금액@기준일') 하나.

    바꿀 때마다 admin_audit에도 남는다.
    """

    __tablename__ = "admin_setting"

    key: Mapped[str] = mapped_column(String(40), primary_key=True)
    value: Mapped[str] = mapped_column(Text)
    updated_by: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("admin_user.id"), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # 0048 공통 4열
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()


# ── 운영 이력(관리자 웹 A1, DB-ADM-03 · 04 · 05). 기록 내용(이름 · 약 · 증상)은 두지 않는다. 보관 90일


class JobRun(Base):
    """작업 실행 이력: tick · 약 배치(원천마다) · 비용 읽기. 관리자 다시 돌리기는 run_by=admin + 중복 방지 키"""

    __tablename__ = "job_run"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    job: Mapped[str] = mapped_column(String(20))
    source: Mapped[str | None] = mapped_column(String(20), nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    result: Mapped[str] = mapped_column(String(10), default="running")
    error_code: Mapped[str | None] = mapped_column(String(40), nullable=True)
    range_from: Mapped[int | None] = mapped_column(Integer, nullable=True)
    range_to: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rows_done: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # 건수 요약 JSON(보호자 알림 수 · 비용 등 숫자만)
    summary: Mapped[str | None] = mapped_column(String(400), nullable=True)
    run_by: Mapped[str] = mapped_column(String(10), default="schedule")
    admin_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("admin_user.id"), nullable=True)
    dedupe_key: Mapped[str | None] = mapped_column(String(80), unique=True, nullable=True)


class PushLog(Base):
    """푸시 결과. 토큰 · 내용 없이 기기 · 종류 · 성공 · FCM 사유 코드만"""

    __tablename__ = "push_log"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    device_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("device.id"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    ok: Mapped[bool] = mapped_column(Boolean)
    reason: Mapped[str | None] = mapped_column(String(60), nullable=True)
    event_id: Mapped[str | None] = mapped_column(String(80), nullable=True, index=True)


class EventTrace(Base):
    """사건 추적 서버 단계(사건 ID = 물음 subject_key, 예: dose:<회차 id>). 폰 단계는 P1"""

    __tablename__ = "event_trace"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    event_id: Mapped[str] = mapped_column(String(80), index=True)
    step: Mapped[str] = mapped_column(String(30))
    device_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("device.id"), nullable=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    result: Mapped[str] = mapped_column(String(10), default="ok")
    ref: Mapped[str | None] = mapped_column(String(80), nullable=True)
    # D1: 보호자 알림이 '예정 + 간격'보다 늦게 나간 분(tick 20분마다라 최대 20분 안팎)
    late_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # 0070: 가입 · 불러오기 · 탈퇴 때의 폰 기종 코드(identity:… 사건만)
    phone_model: Mapped[str | None] = mapped_column(String(40), nullable=True)


class HouseholdAlias(Base):
    """가명 가구 ID(H-xxx). 챙김 받는 사람(기준 사람) 하나에 한 줄, 한 번 정하면 바뀌지 않는다"""

    __tablename__ = "household_alias"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    alias: Mapped[str] = mapped_column(String(10), unique=True)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # 0048 공통 4열
    updated_at: Mapped[datetime] = _updated_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class TestHousehold(Base):
    """시험 가구(A2 대화 스튜디오 · D-A3): 이 가구에서만 시나리오를 실제로 돌려 본다. 가명 가구 하나에 한 줄.
    T-01 같은 시험 이름만 두고 사람 정보는 없다. 지정은 scripts/mark_test_household.py(감사 남김)"""

    __tablename__ = "test_household"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    label: Mapped[str] = mapped_column(String(10), unique=True)
    household_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("household_alias.id"), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # 0048 공통 4열
    updated_at: Mapped[datetime] = _updated_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class ErrorTally(Base):
    """서버 오류 건수(시간 단위). 코드는 HTTP 상태(예: 500), 경로는 앞 두 마디(/v1/drugs)"""

    __tablename__ = "error_tally"

    hour: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    code: Mapped[str] = mapped_column(String(20), primary_key=True)
    route: Mapped[str] = mapped_column(String(40), primary_key=True)
    count: Mapped[int] = mapped_column(Integer, default=0)


class Transfer(Base):
    """새 폰으로 옮기기(X7t · O03a · O03b, 아키텍처 v4.0 3.2 · AQ-06). 서버에만 둔다.

    예전 폰이 발급한다(QR 토큰 + 6자리 번호, 기본 1시간 · 한 번). 새 폰이 QR 또는 번호로 받으면
    새 폰이 같은 사람 · 역할로 이어지고 예전 폰은 풀린다(revoke_reason = transfer).
    토큰 · 번호는 해시만 저장한다. 번호 틀린 수는 받는 폰의 기기 줄(code_fail_*)에 센다(초대 코드와 같은 규칙).
    """

    __tablename__ = "transfer"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), index=True)
    from_device_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("device.id"), nullable=True)
    to_device_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("device.id"), nullable=True)
    # qr / code / manual(운영자 수동, 관리자 6번 — 관리자 웹 P0) / family(가족 도움 M2, 정의 v4.2) /
    # account(Google 계정으로 쓰던 기록 불러오기, 0057 — 5분 표, to_device_id = 받을 폰)
    method: Mapped[str | None] = mapped_column(String(10), nullable=True)
    token_hash: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True)
    code_hash: Mapped[str | None] = mapped_column(String(64), index=True, nullable=True)
    # open / received(새 폰이 받음, 마치기 전) / used / cancelled(새 번호를 받으면 앞 번호) / failed / expired
    status: Mapped[str] = mapped_column(String(10), default="open")
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 수동 옮기기 근거(문의 번호 등). 개인정보는 적지 않는다
    note: Mapped[str | None] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # A3(DB-ADM-07, 0040): 수동 옮기기 근거 문의번호 · 2단계 확인(D-A4) · 사후 검토. status 'pending' = 1단계만
    ref_ticket: Mapped[str | None] = mapped_column(String(16), nullable=True)
    step1_by: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("admin_user.id"), nullable=True)
    step1_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    step2_by: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("admin_user.id"), nullable=True)
    step2_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    review_needed: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    reviewed_by: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("admin_user.id"), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 0080 두 단계 옮기기(moves.py): 새 폰이 받은 때 · 이전 폰이 번호를 만들 때 센 개수 · 멈춘 단계와 까닭
    received_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    count_json: Mapped[dict[str, int] | None] = mapped_column(_json(), nullable=True)
    # receive / count / alarm / finish · expired / mismatch / network / cancelled
    fail_step: Mapped[str | None] = mapped_column(String(10), nullable=True)
    fail_code: Mapped[str | None] = mapped_column(String(10), nullable=True)
    # 0080 이전 폰의 허락(가족이 어른의 새 폰을 연결할 때): 물은 때 · 허락한 때 · old_phone / family(허락 없이)
    asked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    allowed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    allowed_how: Mapped[str | None] = mapped_column(String(10), nullable=True)
    # 0048 공통 4열
    updated_at: Mapped[datetime] = _updated_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


# ── 공지 · 배너 · 문서 판(B6, DB-01·03). 운영자가 쓰고 모두 읽는다(관리자 웹 전까지는 초기 적재 스크립트)


class Notice(Base):
    __tablename__ = "notice"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    title: Mapped[str] = mapped_column(Text)
    body: Mapped[str] = mapped_column(Text)
    important: Mapped[bool] = mapped_column(Boolean, default=False)
    pinned: Mapped[bool] = mapped_column(Boolean, default=False)
    link: Mapped[str] = mapped_column(String(60), default="")  # 정해진 앱 화면 ID(예: X14c 다시 동의). 비면 X17a
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    published: Mapped[bool] = mapped_column(Boolean, default=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    # 0048 공통 4열
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class NoticeRead(Base):
    """사람마다 읽은 공지. 주인만 읽고 쓴다(RLS)"""

    __tablename__ = "notice_read"

    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), primary_key=True)
    notice_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("notice.id"), primary_key=True)
    read_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class Banner(Base):
    """홈 배너(H1). 누르면 정해진 앱 화면 이름(link)으로. 광고 배너는 P2"""

    __tablename__ = "banner"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    kind: Mapped[str] = mapped_column(String(10), default="app")  # app / notice
    title: Mapped[str] = mapped_column(Text)
    sub: Mapped[str] = mapped_column(Text, default="")
    image_key: Mapped[str | None] = mapped_column(String(60), nullable=True)
    alt_text: Mapped[str] = mapped_column(Text, default="")
    link: Mapped[str] = mapped_column(String(60), default="")  # 화면 ID(MN1) 또는 notice:<id>
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ord: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(10), default="on")  # on / off
    version: Mapped[int] = mapped_column(Integer, default=1)
    # 0048 공통 4열
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class PolicyDoc(Base):
    """처리방침 · 약관 판(F-07). consent.text_version이 version을 가리킨다"""

    __tablename__ = "policy_doc"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    kind: Mapped[str] = mapped_column(String(10))  # privacy / terms
    version: Mapped[str] = mapped_column(String(20))
    effective: Mapped[str] = mapped_column(String(10))
    title: Mapped[str] = mapped_column(Text)
    body: Mapped[str] = mapped_column(Text)
    changes: Mapped[str] = mapped_column(Text, default="")  # 바뀐 부분(X14c)
    reconsent_required: Mapped[bool] = mapped_column(Boolean, default=False)
    published: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # 0048 공통 4열
    updated_at: Mapped[datetime] = _updated_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


# ── A5 약 · OCR(DB-ADM-08): 교정표와 채점 결과. 약 이름 사전(공개 자료) 품목만 가리키고 사람 기록과 잇지 않는다


class OcrFixSet(Base):
    """OCR 약 이름 교정표 한 판. status draft(초안) · test(시험 가구만) · live(전체) · old(지난 판)"""

    __tablename__ = "ocr_fix_set"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    version: Mapped[int] = mapped_column(Integer, unique=True)
    status: Mapped[str] = mapped_column(String(10))
    ref_ticket: Mapped[str | None] = mapped_column(String(16), nullable=True)
    created_by: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("admin_user.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    test_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    live_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    retest_result: Mapped[str | None] = mapped_column(String(10), nullable=True)
    retest_note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    retest_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 0048 공통 4열
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class OcrFixItem(Base):
    """교정표 항목. kind misread(읽은 글 → 품목, 제안만) · check(그 품목은 늘 확인 필요)"""

    __tablename__ = "ocr_fix_item"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    set_id: Mapped[str] = mapped_column(
        Uuid(as_uuid=False), ForeignKey("ocr_fix_set.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[str] = mapped_column(String(10))
    read_text: Mapped[str | None] = mapped_column(String(80), nullable=True)
    item_seq: Mapped[str] = mapped_column(String(20))
    memo: Mapped[str | None] = mapped_column(String(100), nullable=True)
    ord: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # 0048 공통 4열
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class OcrEvalRun(Base):
    """같은 시험 자료로 낸 채점 결과(score.mts summary.json의 숫자만). fix_version 0 = 교정표 없음"""

    __tablename__ = "ocr_eval_run"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    fix_version: Mapped[int] = mapped_column(Integer, index=True)
    dataset: Mapped[str] = mapped_column(String(40))
    photos: Mapped[int] = mapped_column(Integer)
    ref_meds: Mapped[int] = mapped_column(Integer)
    name_exact: Mapped[float] = mapped_column(Float)
    wrong_match: Mapped[int] = mapped_column(Integer)
    needs_check: Mapped[int] = mapped_column(Integer)
    sure_ok: Mapped[float | None] = mapped_column(Float, nullable=True)
    fake_matched: Mapped[int] = mapped_column(Integer)
    uploaded_by: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("admin_user.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # 0048 공통 4열
    updated_at: Mapped[datetime] = _updated_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class AppRelease(Base):
    """자체 배포 APK 한 판(0047, 자체배포 설계서 v4.1 7장).

    파일은 보관소(Blob dana-apk · 로컬 폴더)에, 여기는 확인 정보만.

    CI가 pending으로 올리고 관리자가 F2-4에서 live로 공개한다(이유 · 감사). 다운로드 페이지는 가장 높은 live 판을 준다.
    받은 수는 숫자만 센다(IP · 기기 · 사람을 남기지 않음, DST-12).
    """

    __tablename__ = "app_release"

    version_code: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    version_name: Mapped[str] = mapped_column(String(40))
    sha256: Mapped[str] = mapped_column(String(64))
    size: Mapped[int] = mapped_column(Integer)
    cert_sha256: Mapped[str] = mapped_column(String(100))
    git_sha: Mapped[str] = mapped_column(String(7))
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(10), default="pending")
    download_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 0048 공통 4열
    updated_at: Mapped[datetime] = _updated_at()
    created_by: Mapped[str | None] = _created_by()
    updated_by: Mapped[str | None] = _updated_by()


class SupportFix(Base):
    """오류 신고 처리 완료 기록(0053, 오류 신고 자동 처리 설계안 v4.0 7절 · 희성님 12/20 09:38 상시 규칙).

    배포가 끝난 뒤 CI가 PR 본문의 `Fixes-Report:` 번호마다 한 줄씩 남긴다(사람이 고친 것도 같은 길).
    수정 내용 한 줄 · PR 번호 · 배포 판 · 수정 일시. 신고 글 · 약 이름은 넣지 않는다(공개 저장소 PR에서 온 글).
    """

    __tablename__ = "support_fix"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    ticket_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("support_ticket.id"), index=True)
    summary: Mapped[str] = mapped_column(String(200))
    pr_no: Mapped[int | None] = mapped_column(Integer, nullable=True)
    deploy_ver: Mapped[str | None] = mapped_column(String(40), nullable=True)
    fixed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # 0048 공통 4열
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class AutoQuestion(Base):
    """자동 처리가 희성님께 묻는 것(0053, 설계안 v4.0 6절). 관리자 웹 '자동 처리 질문'에서 고른다.

    글은 번호 · 화면 ID · 선택지 이름뿐(신고 글 · 약 이름 없음). 고르면 답 메일이 가고 다음 자동 실행이 읽는다.
    """

    __tablename__ = "auto_question"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    # 같은 질문을 두 번 올리지 않게(자동 실행이 정한 글, 예: R-1220-04#1)
    qkey: Mapped[str] = mapped_column(String(40), unique=True)
    ref_no: Mapped[str | None] = mapped_column(String(16), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(120))
    detail: Mapped[str | None] = mapped_column(String(400), nullable=True)
    options: Mapped[str] = mapped_column(Text)  # JSON 글 목록(2~4개)
    recommended: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(10), default="open")  # open / answered
    answer: Mapped[int | None] = mapped_column(Integer, nullable=True)
    answered_by: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("admin_user.id"), nullable=True)
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 0048 공통 4열
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class AdminPushSub(Base):
    """관리자 웹 앱(홈 화면 설치) 웹 푸시 구독(0053). 내용 없는 푸시만 보내므로 주소(endpoint)만 둔다."""

    __tablename__ = "admin_push_sub"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    admin_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("admin_user.id"), index=True)
    endpoint: Mapped[str] = mapped_column(String(600), unique=True)
    last_ok_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 0048 공통 4열
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CodeMeta(Base):
    """공통 코드 한글 메타(0055, 관리자 ⑪ · 희성님 12/20 10:55 카드 '앱 값은 잠그고 예약 등록').

    grp = '표.칸'(schema_spec.ENUMS 키), code = 값, code '' = 그룹 자체 메타.
    줄이 없으면 code_meta.py 기본값을 보여 준다. ENUMS에 없는 code = 관리자가 등록한 '예약' 값(앱 · DB는 아직 안 받음).
    지우지 않는다: 숨기기는 enabled = false(예약 값만). 바꿀 때마다 admin_audit.
    """

    __tablename__ = "code_meta"

    grp: Mapped[str] = mapped_column(String(60), primary_key=True)
    code: Mapped[str] = mapped_column(String(40), primary_key=True)
    name_ko: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(String(200), default="")
    used_in: Mapped[str] = mapped_column(String(200), default="")
    sort_no: Mapped[int | None] = mapped_column(Integer, nullable=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    # 공통 4열
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class SettingMeta(Base):
    """설정값 한글 메타(0055, 관리자 ⑪). key = 설정 줄 키(invite · transfer · reask …).

    줄이 없으면 catalog.py 기본값. 서버 숫자 값 자체는 admin_setting(knobs.py 키)에 둔다.
    """

    __tablename__ = "setting_meta"

    key: Mapped[str] = mapped_column(String(40), primary_key=True)
    name_ko: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(String(200), default="")
    used_in: Mapped[str] = mapped_column(String(200), default="")
    # 공통 4열
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


# ── 회원 · Google 계정(묶음 IDN-1, 0057 · 설계 v4.1 5.1 · 데이터 사전 v4.23). 서버에만 둔다(폰 사본 없음).
# 회원 줄은 Google을 연결하는 순간에만 생긴다(기존 사람 줄에 채우는 이관 없음). 권한 · RLS · 암호 키는 계속 사람 단위


class Account(Base):
    """다나 회원(내부 번호, 화면에 안 보임). active / closed(연결 끊기 · 모든 기록 지우기)"""

    __tablename__ = "account"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    status: Mapped[str] = mapped_column(String(10), default="active")
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class AccountIdentity(Base):
    """인증수단 한 줄. Google sub는 HMAC-SHA256(IDENTITY_PEPPER)만, 이메일은 가린 값의 암호문만 둔다.
    살아 있는 줄(revoked_at 없음)은 (provider, subject_hash)마다 하나 · 회원당 제공자별 하나"""

    __tablename__ = "account_identity"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    account_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("account.id"))
    provider: Mapped[str] = mapped_column(String(20), default="google")
    subject_hash: Mapped[str] = mapped_column(String(64))
    # 가린 이메일(yo***@gmail.com)을 연결한 사람의 키로 암호화(E). 원문 이메일 · 이름 · 사진은 두지 않는다
    email_hint: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    # 주소 초대(invite.target_hash)와 맞추는 값(0058). 0057 때 가입한 줄은 다음에 Google을 확인할 때 채운다
    email_hash: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    linked_device_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("device.id"), nullable=True)
    linked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    last_auth_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # user(본인이 끊음) / admin / erase(모든 기록 지우기)
    revoke_reason: Mapped[str | None] = mapped_column(String(20), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class AccountPerson(Base):
    """회원-사람 연결. 살아 있는 줄(ended_at 없음)은 사람마다 하나 · MVP는 회원마다도 하나(회원 1 : 사람 1)"""

    __tablename__ = "account_person"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    account_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("account.id"))
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class PersonPhoto(Base):
    """프로필 사진(B4 v4.69 X7c · 명세 v4.63 · 데이터 사전 v4.28, 희성님 12/26 14:22).

    서버 전용 표(폰 DB 사본 없음 → APK 영향 없음). 사람마다 줄 하나. 사진은 폰에서 256×256 · 30KB 이하 JPEG로 줄여
    올리고, 그 사람의 봉투 키로 암호화(E)해 둔다. 빼면 사진 칸을 비우고 removed_at만 남긴다(다시 올리면 같은 줄).
    읽는 사람 = 본인 · 챙기는 사람 · 같은 사람을 챙기는 가족(routers/photos.py)."""

    __tablename__ = "person_photo"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), unique=True)
    # base64 JPEG를 암호화한 값. 뺐으면 비움
    image: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    bytes_len: Mapped[int] = mapped_column(Integer, default=0)
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


# ── 환자 방 가족 메모(0088, FR-SHR-025) ──
# 서버 전용 표(폰 DB 사본 없음). person_id = 방 주인인 환자. 글은 환자 열쇠로 암호화(E)한다


class FamilyMemo(Base):
    """가족만 보는 메모 하나. 지우면 글 칸을 비운다"""

    __tablename__ = "family_memo"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    writer_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    # visit 병원 / food 먹는 것 / side 부작용 / life 생활 / etc 그 밖
    topic: Mapped[str] = mapped_column(String(10))
    title: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    body: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class FamilyMemoComment(Base):
    """가족 메모의 댓글과 한 단계 답글"""

    __tablename__ = "family_memo_comment"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    memo_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("family_memo.id"))
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    writer_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    parent_id: Mapped[str | None] = mapped_column(
        Uuid(as_uuid=False), ForeignKey("family_memo_comment.id"), nullable=True
    )
    body: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class FamilyMemoLike(Base):
    """댓글 공감. 사람마다 하나"""

    __tablename__ = "family_memo_like"

    comment_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("family_memo_comment.id"), primary_key=True)
    reader_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), primary_key=True)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class FamilyMemoRead(Base):
    """가족 메모 탭을 마지막으로 연 때(새 메모 수)"""

    __tablename__ = "family_memo_read"

    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), primary_key=True)
    reader_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), primary_key=True)
    read_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class PersonErase(Base):
    """지운 사람 목록(0063, FR-PLT-023): 언제 · 어느 폰 · 방법 · 완전히 지울 때. 이름과 기록 내용은 두지 않는다.
    운영 화면은 이 줄만 보여 준다. 사람 줄처럼 남는다"""

    __tablename__ = "person_erase"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), unique=True)
    # 지운 폰(오래 안 써서 서버가 지웠으면 비움)
    device_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("device.id"), nullable=True)
    # self(스스로) / guardian(챙기던 가족이) / idle(오래 안 씀)
    method: Mapped[str] = mapped_column(String(20))
    erased_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    # 지울 때 화면에 보여 준 '완전히 지워지는 날'. 실제로 지운 때는 purged_at
    purge_after: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    purged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class PersonIdle(Base):
    """오래 안 써서 알리는 중인 환자(0063, N4i · dana/idle.py). 누가 다나를 열면 줄을 지워 처음부터 다시 센다.
    *_seq는 알림 글의 순번 — 폰이 그 순번까지 받아 갔으면(last_pull_seq) 알림이 닿은 것"""

    __tablename__ = "person_idle"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), unique=True)
    first_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    first_seq: Mapped[int] = mapped_column(BigInteger)
    first_reached_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    second_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    second_seq: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    second_reached_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_ping_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


# ── 같은 병 모임(COM-1, 0069 · 데이터 사전 v4.40). 모두 서버 전용 표 ─────────────────────────


class CmCondGroup(Base):
    """병 고르기 묶음: 고르기 화면의 칸 하나. 나이대(band)마다 따로 둔다. 바꿔도 이미 고른 병과 모임은 그대로"""

    __tablename__ = "cm_cond_group"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    # kid 아이 · 청소년 / adult 어른 / elder 어르신
    band: Mapped[str] = mapped_column(String(10))
    # care 치료 상황 / body 아픈 곳
    section: Mapped[str] = mapped_column(String(10))
    name: Mapped[str] = mapped_column(String(40))
    hint: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # 고른 뒤 함께 묻는 것: none / care 치료 중 · 마침 / late 지금도 챙기는 것
    ask: Mapped[str] = mapped_column(String(10), default="none")
    ord: Mapped[int] = mapped_column(SmallInteger, default=0)
    published: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmCondition(Base):
    """병 이름 하나. 지우지 않고 숨긴다(이미 고른 사람이 끊기지 않게). 합치면 merged_into가 남은 병을 가리킨다"""

    __tablename__ = "cm_condition"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(60), unique=True)
    published: Mapped[bool] = mapped_column(Boolean, default=True)
    merged_into: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_condition.id"), nullable=True)
    # 0071: 운영팀이 고른 등급(1~3). 이어진 코드가 희귀 · 산정특례면 이것과 상관없이 첫째(community/codes.py)
    grade: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    # pick 고르는 이름(묶음 화면과 찾기) / search 찾기 전용
    usage: Mapped[str] = mapped_column(String(10), default="pick")
    official_url: Mapped[str | None] = mapped_column(String(300), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmConditionGroup(Base):
    """한 병이 여러 묶음에 들어간다"""

    __tablename__ = "cm_condition_group"

    condition_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_condition.id"), primary_key=True)
    cond_group_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_cond_group.id"), primary_key=True)
    ord: Mapped[int] = mapped_column(SmallInteger, default=0)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmConditionAlias(Base):
    """찾는 말: 다른 이름 · 줄임말 · 옛 이름. alias_key = 띄어쓰기 · 대소문자 없앤 값"""

    __tablename__ = "cm_condition_alias"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    condition_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_condition.id"))
    alias: Mapped[str] = mapped_column(String(60))
    alias_key: Mapped[str] = mapped_column(String(60))
    # same 같은 말 / broad 넓은 말(이어진 이름을 모두 보이고 하나로 정하지 않음)
    kind: Mapped[str] = mapped_column(String(10), default="same")
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class RefDisease(Base):
    """질병 코드 기준(공공 파일 그대로). 싣는 스크립트만 바꾼다"""

    __tablename__ = "ref_disease"

    code: Mapped[str] = mapped_column(String(20), primary_key=True)
    name: Mapped[str] = mapped_column(String(300))
    special_code: Mapped[str | None] = mapped_column(String(20), nullable=True)
    source_date: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class RefRareDisease(Base):
    """국가 희귀질환 목록(공공 파일 그대로)"""

    __tablename__ = "ref_rare_disease"

    code: Mapped[str] = mapped_column(String(20), primary_key=True)
    name: Mapped[str] = mapped_column(String(300))
    name_en: Mapped[str | None] = mapped_column(String(300), nullable=True)
    disease_code: Mapped[str | None] = mapped_column(String(20), nullable=True)
    special_code: Mapped[str | None] = mapped_column(String(20), nullable=True)
    source_date: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmConditionCode(Base):
    """병 이름과 기준 코드 잇기. 기준 표를 통째로 다시 실어도 남도록 코드에는 FK를 두지 않는다"""

    __tablename__ = "cm_condition_code"

    condition_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_condition.id"), primary_key=True)
    # disease 질병 코드 / rare 희귀질환
    source: Mapped[str] = mapped_column(String(10), primary_key=True)
    code: Mapped[str] = mapped_column(String(20), primary_key=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmNameAsk(Base):
    """목록에 넣어 달라고 보낸 병 이름과 보낸 수. 누가 보냈는지는 어디에도 남기지 않는다(공통 4열의 사람도 비움)"""

    __tablename__ = "cm_name_ask"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(60))
    name_key: Mapped[str] = mapped_column(String(60))
    cond_group_id: Mapped[str | None] = mapped_column(
        Uuid(as_uuid=False), ForeignKey("cm_cond_group.id"), nullable=True
    )
    hits: Mapped[int] = mapped_column(Integer, default=1)
    condition_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_condition.id"), nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmStageValue(Base):
    """단계마다 다른 설정값(0073). 읽는 곳은 community/stage.py 하나"""

    __tablename__ = "cm_stage_value"

    stage: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=False)
    key: Mapped[str] = mapped_column(String(40), primary_key=True)
    value: Mapped[str] = mapped_column(String(40))
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmBoard(Base):
    """모임의 범위(큰 묶음)이자 경험 나눔의 꼬리표. 환우 모임과 환우 가족 모임이 하나를 같이 쓴다.
    모두의 방 · 또래 방은 병을 하나도 잇지 않은 범위에 붙는다"""

    __tablename__ = "cm_board"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(60), unique=True)
    # 0073: 추천과 찾기의 순서(등급 순으로 운영팀이 정함)
    ord: Mapped[int] = mapped_column(SmallInteger, default=0)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmBoardCondition(Base):
    """이 게시판의 모임이 보일 병. 병 고르기 묶음과 따로라 묶음을 바꿔도 모임은 그대로"""

    __tablename__ = "cm_board_condition"

    board_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_board.id"), primary_key=True)
    condition_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_condition.id"), primary_key=True)
    # any / active 치료 중 / after 마침
    care: Mapped[str] = mapped_column(String(10), default="any")
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmGroup(Base):
    """모임. kind: patient 환우 / family 환우 가족 / peer 또래 병 모임(14~19살) / all 모두의 방 · 또래 방"""

    __tablename__ = "cm_group"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    board_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_board.id"))
    kind: Mapped[str] = mapped_column(String(10))
    age_band: Mapped[str] = mapped_column(String(10), default="adult")
    name: Mapped[str] = mapped_column(String(80))
    # ready 준비 / open 엶 / closed 닫음
    status: Mapped[str] = mapped_column(String(10), default="ready")
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmRoom(Base):
    """모임 안의 대화방. 한도가 비어 있으면 설정값(cm_room_active_max · cm_room_total_max)"""

    __tablename__ = "cm_room"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    group_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_group.id"))
    ord: Mapped[int] = mapped_column(SmallInteger, default=0)
    status: Mapped[str] = mapped_column(String(10), default="open")
    active_max: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    total_max: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    paused_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmProfile(Base):
    """모임 소개: 사람마다 하나, 모든 모임에서 같이 씀. 글은 그 사람 열쇠로 암호화(E).

    shown_*는 스스로 보여 주기로 고른 칸만 있고, 끄면 비운다"""

    __tablename__ = "cm_profile"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), unique=True)
    nickname: Mapped[bytes] = mapped_column(LargeBinary)
    nickname_hash: Mapped[str] = mapped_column(String(64), unique=True)
    # 캐릭터에서 고른 값(코드)만. 그림은 폰이 그린다
    avatar: Mapped[dict] = mapped_column(JSON().with_variant(JSONB(), "postgresql"))
    # 0073: 3단계에서만 꼭 쓴다
    intro: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    shown_condition: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    shown_stage: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    shown_since: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    shown_age: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    renamed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 0074: 겪어 본 일 코드 목록(E). 켠 사람에게만 '먼저 겪은 분께 묻기' 부탁이 간다
    lived: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    lived_ask: Mapped[bool] = mapped_column(Boolean, default=False)
    # 0082: 회원탈퇴한 때(말과 글을 남긴 사람만). cut이면 30일이 지나 계정과 끊고 새 번호로 옮긴 줄
    left_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cut: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmMember(Base):
    """모임 회원(사람 × 모임 한 줄). room_id가 비어 있으면 대화방 자리를 기다리는 중"""

    __tablename__ = "cm_member"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    group_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_group.id"))
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    role: Mapped[str] = mapped_column(String(10))
    # active / muted 멈춤 / removed 30일 / banned 다시 못 / left 나감
    status: Mapped[str] = mapped_column(String(10), default="active")
    room_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_room.id"), nullable=True)
    wait_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_spoke_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    return_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    notify: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmRequest(Base):
    """모임 요청. 병 이름은 사용자가 스스로 보낸 것만(목록의 병이면 번호, 직접 적은 것은 암호).
    group_id가 있으면 아직 안 열린 모임의 '알림 받기'"""

    __tablename__ = "cm_request"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    condition_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_condition.id"), nullable=True)
    typed_name: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    group_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_group.id"), nullable=True)
    role: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(10), default="waiting")
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmConsent(Base):
    """모임 동의(모임마다 한 줄, 더하기만). 앱 전체 동의 표 consent와 섞지 않는다"""

    __tablename__ = "cm_consent"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    group_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_group.id"))
    text_version: Mapped[str] = mapped_column(String(20))
    action: Mapped[str] = mapped_column(String(10))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


# ── 모임 대화(0074, COM-3) ──


class CmMessage(Base):
    """대화방의 말 하나. 글은 쓴 사람 열쇠로 암호화(E)하고 번호(id)는 폰이 만든다 — 두 번 보내도 하나.

    kind: text / sticker / system(들어왔어요 · 이름을 바꿨어요) / operator 운영팀 / lived 먼저 겪은 분께 묻기"""

    __tablename__ = "cm_message"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    room_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_room.id"))
    person_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), nullable=True)
    kind: Mapped[str] = mapped_column(String(10))
    body: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    # 암호로 두지 않는 것: 운영팀 말, system 줄의 종류(join · rename)
    open_body: Mapped[str | None] = mapped_column(Text, nullable=True)
    sticker_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_sticker.id"), nullable=True)
    reply_to_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), nullable=True)
    # care 상담 안내 한 줄 / urgent 쓴 사람에게만 도움받을 곳
    notice_code: Mapped[str | None] = mapped_column(String(10), nullable=True)
    lived_code: Mapped[str | None] = mapped_column(String(10), nullable=True)
    question_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_question.id"), nullable=True)
    seq: Mapped[int] = mapped_column(BigInteger)
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    folded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmReaction(Base):
    """공감. 한 사람이 한 대상에 하나"""

    __tablename__ = "cm_reaction"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    target_kind: Mapped[str] = mapped_column(String(10))
    target_id: Mapped[str] = mapped_column(Uuid(as_uuid=False))
    code: Mapped[str] = mapped_column(String(10))
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmSave(Base):
    """나만 보는 저장"""

    __tablename__ = "cm_save"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    target_kind: Mapped[str] = mapped_column(String(10))
    target_id: Mapped[str] = mapped_column(Uuid(as_uuid=False))
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmHide(Base):
    """이 사람 가리기: 나에게만 안 보인다"""

    __tablename__ = "cm_hide"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    hidden_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmAskPost(Base):
    """'글로 남겨 주세요' 부탁. 받은 사람에게만 보이고, 거절은 부탁한 사람에게 알리지 않는다"""

    __tablename__ = "cm_ask_post"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    message_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_message.id"))
    asked_by: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    # asked / posted / declined
    status: Mapped[str] = mapped_column(String(10), default="asked")
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmStickerPack(Base):
    """이모티콘 묶음"""

    __tablename__ = "cm_sticker_pack"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(40))
    ord: Mapped[int] = mapped_column(SmallInteger, default=0)
    published: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmSticker(Base):
    """이모티콘 그림 하나. mime이 dana/face면 image는 폰이 그리는 캐릭터 코드(JSON)"""

    __tablename__ = "cm_sticker"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    pack_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_sticker_pack.id"))
    name: Mapped[str] = mapped_column(String(40))
    image: Mapped[bytes] = mapped_column(LargeBinary)
    mime: Mapped[str] = mapped_column(String(40))
    ord: Mapped[int] = mapped_column(SmallInteger, default=0)
    published: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmLight(Base):
    """같이 챙기는 방의 그날 불빛. 밤 12시(한국)에 줄을 지우고, 만든 사람 칸도 비워 둔다"""

    __tablename__ = "cm_light"

    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), primary_key=True)
    room_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_room.id"), primary_key=True)
    local_date: Mapped[date] = mapped_column(Date, primary_key=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmQuestion(Base):
    """오늘의 질문. 나이대마다 하루 하나씩 차례로 올라간다(asked_date)"""

    __tablename__ = "cm_question"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    body: Mapped[str] = mapped_column(Text)
    age_band: Mapped[str] = mapped_column(String(10), default="adult")
    ord: Mapped[int] = mapped_column(SmallInteger, default=0)
    asked_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    published: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmLivedAsk(Base):
    """먼저 겪은 분께 간 부탁. 물은 사람에게는 누구에게 몇 명에게 갔는지 알리지 않는다"""

    __tablename__ = "cm_lived_ask"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    message_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_message.id"))
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # sent / answered / skipped
    status: Mapped[str] = mapped_column(String(10), default="sent")
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmWord(Base):
    """거를 낱말: block 막기 / care 상담 안내 / urgent 바로 알림"""

    __tablename__ = "cm_word"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    kind: Mapped[str] = mapped_column(String(10))
    word: Mapped[str] = mapped_column(String(40))
    word_key: Mapped[str] = mapped_column(String(40), unique=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


# ── 경험 나눔(0075, COM-4) ──


class CmPost(Base):
    """겪은 이야기. 글 칸은 쓴 사람 열쇠로 암호화(E)하고, 지우면 비운다.

    꼬리표(큰 묶음 · 환자/가족 · 병 이름 · 치료 상황)는 올릴 때의 값이다"""

    __tablename__ = "cm_post"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    board_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_board.id"))
    # 쓴 모임. 또래 글인지는 이 모임의 나이대로
    group_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_group.id"))
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    topic: Mapped[str] = mapped_column(String(10))
    role: Mapped[str] = mapped_column(String(10))
    # all / patient 환자끼리만
    audience: Mapped[str] = mapped_column(String(10), default="all")
    title: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    situation: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    tried: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    outcome: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    again: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    # 내 소개에서 '보여요'로 켠 사람만
    shown_condition: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    shown_stage: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    # 운영팀이 고른 글의 차례(큰 묶음마다 셋까지)
    picked_ord: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    folded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmPostMark(Base):
    """글 평가: helped 도움이 됐어요 / tried 나도 해 봤어요. 사람마다 각각 하나"""

    __tablename__ = "cm_post_mark"

    post_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_post.id"), primary_key=True)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), primary_key=True)
    code: Mapped[str] = mapped_column(String(10), primary_key=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmComment(Base):
    """댓글과 한 단계 답글"""

    __tablename__ = "cm_comment"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    post_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_post.id"))
    parent_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_comment.id"), nullable=True)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    body: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    folded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmNotice(Base):
    """운영팀 글. place: room 대화방 맨 위 / share 경험 나눔 맨 위 / digest 모아 보기 / guide 공식 글 / rule 모임 약속.

    scope: group 모임 하나 / board 큰 묶음 / all 모든 모임"""

    __tablename__ = "cm_notice"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    scope: Mapped[str] = mapped_column(String(10))
    scope_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), nullable=True)
    place: Mapped[str] = mapped_column(String(10))
    topic: Mapped[str | None] = mapped_column(String(10), nullable=True)
    title: Mapped[str] = mapped_column(String(80))
    body: Mapped[str] = mapped_column(Text, default="")
    source: Mapped[str | None] = mapped_column(String(80), nullable=True)
    checked_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    link_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    pinned: Mapped[bool] = mapped_column(Boolean, default=False)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmDigestItem(Base):
    """모아 보기 글 안의 요약 한 덩어리"""

    __tablename__ = "cm_digest_item"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    notice_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_notice.id"))
    ord: Mapped[int] = mapped_column(SmallInteger, default=0)
    title: Mapped[str] = mapped_column(String(80))
    body: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmDigestPost(Base):
    """요약과 원래 글 잇기"""

    __tablename__ = "cm_digest_post"

    item_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_digest_item.id"), primary_key=True)
    post_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_post.id"), primary_key=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


# ── 지키기(0076, COM-5) ──


class CmStageChange(Base):
    """운영 단계 바꾸기. 올리기는 며칠 뒤(apply_at)로 예약하고, 바뀌면 applied_at, 거두면 cancelled_at"""

    __tablename__ = "cm_stage_change"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    from_stage: Mapped[int] = mapped_column(SmallInteger)
    to_stage: Mapped[int] = mapped_column(SmallInteger)
    reason: Mapped[str] = mapped_column(Text)
    apply_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    applied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmCase(Base):
    """검토 한 건: 한 모임의 한 사람에 대한 신고와 추천이 모인다. about_id가 비면 모임 자체에 대한 신고"""

    __tablename__ = "cm_case"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    group_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_group.id"))
    about_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), nullable=True)
    # open / closed
    status: Mapped[str] = mapped_column(String(10), default="open")
    muted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 멈춘 채 기다린다고 운영팀에 마지막으로 알린 때
    reminded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 내 이야기(한 번). 그 사람 열쇠로 암호화
    own_story: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    told_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # none 잘못 없음 / hide 글만 가리기 / remove 며칠 내보내기 / ban 다시 못 들어오게
    result: Mapped[str | None] = mapped_column(String(10), nullable=True)
    # 본인에게 보이는 까닭(신고 까닭 코드). 운영팀이 적은 글은 감사 기록에만
    result_reason: Mapped[str | None] = mapped_column(String(10), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decided_by: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), nullable=True)
    # 신고된 말 · 글의 사본(JSON). 그 사람 열쇠로 암호화
    snapshot: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmReport(Base):
    """신고. 한 사람이 같은 대상에 한 번. target_kind: message / post / comment / person / group"""

    __tablename__ = "cm_report"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    target_kind: Mapped[str] = mapped_column(String(10))
    target_id: Mapped[str] = mapped_column(Uuid(as_uuid=False))
    about_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), nullable=True)
    reason: Mapped[str] = mapped_column(String(10))
    case_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_case.id"), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmVote(Base):
    """내보내기 추천. 한 모임에서 한 사람이 한 사람에게 한 번"""

    __tablename__ = "cm_vote"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    group_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_group.id"))
    voter_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    about_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    reason: Mapped[str] = mapped_column(String(10))
    case_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_case.id"), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmBan(Base):
    """다시 못 들어오게 된 계정: 되돌릴 수 없는 값만. 초기화하고 다시 가입해도 남는다"""

    __tablename__ = "cm_ban"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    account_hash: Mapped[str] = mapped_column(String(64), unique=True)
    # sell 판매 / fraud 사기 / drug 약 거래 / child 아이에게 접근
    case_reason: Mapped[str] = mapped_column(String(10))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmSignal(Base):
    """살펴볼 신호: 사람 · 방 · 날마다 몇 번. 말 본문은 없다. 운영팀이 '문제 없음'을 누르면 seen_at"""

    __tablename__ = "cm_signal"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    person_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), nullable=True)
    room_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_room.id"), nullable=True)
    local_date: Mapped[date] = mapped_column(Date)
    # blocked 걸림 / repeat 되풀이 / burst 쏟아 냄 / reported 신고 받음 / voted_together 묶여 추천 / urgent 급한 낱말
    kind: Mapped[str] = mapped_column(String(20))
    hits: Mapped[int] = mapped_column(Integer, default=1)
    seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


# ── 모임 알림 · 자동 점검(0078, COM-6) ──


class CmPush(Base):
    """모임 알림 한 줄(보낼 것과 보낸 것). 종류와 가리키는 번호만 있고 말 · 이름은 없다.

    kind: talk 새 이야기 / reply 답글 / comment 댓글 / open 모임 열림 / seat 자리 남 / held 멈춤 · 풀림 · 처분 /
    lived 겪은 분께 부탁 / peer 보호자에게(ref_id = 또래 모임에 들어간 사람)"""

    __tablename__ = "cm_push"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"))
    kind: Mapped[str] = mapped_column(String(10))
    group_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_group.id"))
    ref_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), nullable=True)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class CmCheck(Base):
    """자동 점검 보고(닫아 둠, cm_autocheck). 이름과 말 원문 없이 간추린 글과 살펴볼 말 번호 · 까닭만"""

    __tablename__ = "cm_check"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    room_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_room.id"))
    from_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    to_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    summary: Mapped[str] = mapped_column(Text)
    worry: Mapped[list] = mapped_column(JSON, default=list)
    handled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


# ── 아픈 곳 고르기(명세 v4.110, 0072) ─────────────────────────────


class PlaceWord(Base):
    """아픈 곳 말 사전: 다나 말 하나. symptom_place.name에는 name이 들어간다"""

    __tablename__ = "place_word"

    code: Mapped[str] = mapped_column(String(20), primary_key=True)
    name: Mapped[str] = mapped_column(String(20), unique=True)
    # 아이 말. 비면 name 그대로
    kid_name: Mapped[str | None] = mapped_column(String(30), nullable=True)
    # 약 문서에 적힌 말 · 찾을 때 견주는 비슷한 말
    doc_words: Mapped[list] = mapped_column(_json(), default=list)
    find_words: Mapped[list] = mapped_column(_json(), default=list)
    # 미리 고르지 않는 까닭: mind 마음 / urgent 급할 수 있음
    hold_kind: Mapped[str | None] = mapped_column(String(10), nullable=True)
    # 누구에게나 기본인 말의 차례 · 자리가 남을 때 채우는 차례
    base_ord: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    fill_ord: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    ord: Mapped[int] = mapped_column(SmallInteger, default=0)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()


class PlaceWordCondition(Base):
    """병 하나 또는 병 고르기 묶음 하나에 이은 말. 출처가 꼭 있다"""

    __tablename__ = "place_word_condition"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    word_code: Mapped[str] = mapped_column(String(20), ForeignKey("place_word.code"))
    condition_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("cm_condition.id"), nullable=True)
    cond_group_id: Mapped[str | None] = mapped_column(
        Uuid(as_uuid=False), ForeignKey("cm_cond_group.id"), nullable=True
    )
    ord: Mapped[int] = mapped_column(SmallInteger, default=0)
    # 많이 겪는다고 답한 비율(%). 차례를 정하는 데만 쓰고 화면에는 안 보인다
    rate: Mapped[float | None] = mapped_column(Numeric(5, 2, asdecimal=False), nullable=True)
    source_url: Mapped[str] = mapped_column(Text)
    source_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    checked_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = _created_by()
    updated_at: Mapped[datetime] = _updated_at()
    updated_by: Mapped[str | None] = _updated_by()
