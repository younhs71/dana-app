"""운영자 알림 메일(FR-COM-008). 본문에는 접수 번호 · 분류 · 시각만 — 내용은 운영자 웹에서 본다.

CI 출시 메일(scripts/send_release_mail.py)과 같은 Gmail SMTP(앱 비밀번호). 설정이 없으면 보내지 않는다.
"""

import logging
import smtplib
from email.message import EmailMessage

from .config import settings

log = logging.getLogger("dana.mail")


def send(subject: str, body: str, attachments: list[tuple[str, bytes, str]] | None = None) -> bool:
    """attachments: (mime, 바이트, 파일 이름) — 오류 신고 자동 처리용 메일의 사진만 쓴다"""
    s = settings()
    if not (s.mail_user and s.mail_app_password and s.mail_to):
        return False
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = s.mail_user
    msg["To"] = s.mail_to
    msg.set_content(body)
    for mime, data, name in attachments or []:
        main, _, sub = mime.partition("/")
        msg.add_attachment(data, maintype=main, subtype=sub or "octet-stream", filename=name)
    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=15) as smtp:
            smtp.login(s.mail_user, s.mail_app_password)
            smtp.send_message(msg)
        return True
    except Exception as e:  # noqa: BLE001 — 메일이 실패해도 접수는 그대로(운영자 웹 목록에 있음)
        log.warning("mail failed %s", type(e).__name__)
        return False
