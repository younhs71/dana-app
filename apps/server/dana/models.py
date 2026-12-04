"""최소 배포 구조에 필요한 테이블만 먼저 둔다. 업무 테이블(가족·약·기록)은 데이터 모델 정의서 뒤에 더한다."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


def _now() -> datetime:
    return datetime.now(UTC)


def _uuid() -> str:
    return str(uuid.uuid4())


class Device(Base):
    """기기 하나. 토큰은 해시만 저장한다."""

    __tablename__ = "device"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 앱이 보내는 판 머리글(X-Dana-App) 그대로. 누가 어느 판을 쓰는지 운영 확인용
    app_version: Mapped[str | None] = mapped_column(String(40), nullable=True)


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
