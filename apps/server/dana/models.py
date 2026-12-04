"""최소 배포 구조의 표(기기·화면 묶음·앱 정책). 업무 표는 schema.py가 schema_spec.py에서 만든다."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import DateTime, ForeignKey, Integer, LargeBinary, String, Text, Uuid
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
