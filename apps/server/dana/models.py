"""최소 배포 구조의 표(기기·화면 묶음·앱 정책). 업무 표는 schema.py가 schema_spec.py에서 만든다."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, LargeBinary, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


def _now() -> datetime:
    return datetime.now(UTC)


def _uuid() -> str:
    return str(uuid.uuid4())


class Device(Base):
    """기기 하나. 토큰은 해시만 저장한다."""

    __tablename__ = "device"

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=_uuid)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 앱이 보내는 판 머리글(X-Dana-App) 그대로. 누가 어느 판을 쓰는지 운영 확인용
    app_version: Mapped[str | None] = mapped_column(String(40), nullable=True)
    # 이 폰을 쓰는 사람과 역할. 초대를 받기 전에는 비어 있다(데이터모델 D1: 사람과 폰은 다르다)
    person_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False), ForeignKey("person.id"), nullable=True)
    role: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # FCM 토큰(앱 단 암호화, 보안설계서 4장)
    push_token: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    # D-070: 초대 코드 틀린 수(10분 창). 메모리에 두면 컨테이너가 0대로 줄었다 다시 뜰 때 셈이 사라진다
    code_fail_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    code_fail_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class WebBundle(Base):
    """서명된 화면 묶음. 파일은 보관소(로컬 폴더·Blob)에, 여기는 확인 정보만."""

    __tablename__ = "web_bundle"

    version: Mapped[int] = mapped_column(Integer, primary_key=True)
    sha256: Mapped[str] = mapped_column(String(64))
    min_bridge: Mapped[int] = mapped_column(Integer)
    signature: Mapped[str] = mapped_column(Text)
    size: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class AppPolicy(Base):
    """한 줄짜리 정책. min_native보다 낮은 앱은 업데이트 안내, web_mode=BUILTIN이면 APK 안 화면으로(비상 스위치)."""

    __tablename__ = "app_policy"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    min_native: Mapped[int] = mapped_column(Integer, default=1)
    web_mode: Mapped[str] = mapped_column(String(10), default="AUTO")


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
    seen_run: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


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
