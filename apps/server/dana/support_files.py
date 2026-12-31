"""오류 접수에 붙인 사진 · 문서(명세 v4.122, FR-COM-033): 받는 종류 · 크기 검사와 보관 기간.

- 받는 것: JPG · PNG · WEBP, PDF, HWP · HWPX, DOCX, XLSX, TXT · CSV. 폰이 보낸 종류는 믿지 않고
  이름과 내용으로 정한다.
- 매크로가 든 문서 · 압축 · 설치 파일 · 동영상은 받지 않는다.
- 내용과 이름은 주인의 키로 암호화한다. 고친 뒤 30일, 늦어도 90일(설정값)이면 내용을 지우고 '지웠다'는 자리만 남긴다.
"""

import base64
import io
import uuid
import zipfile
from datetime import datetime, timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from . import errors, knobs, rows, support
from .models import SupportAttachment, SupportTicket

MB = 1024 * 1024
PHOTO_MIMES = support.PHOTO_MIMES
DOC_MIMES = {
    "pdf": "application/pdf",
    "hwp": "application/x-hwp",
    "hwpx": "application/hwp+zip",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "txt": "text/plain",
    "csv": "text/csv",
}
EXT = {v: k for k, v in DOC_MIMES.items()} | {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
# 압축 모양 문서마다 꼭 들어 있는 자리
_INSIDE = {"docx": "word/", "xlsx": "xl/", "hwpx": "Contents/"}


def ext_of(mime: str) -> str:
    return EXT.get(mime, "bin")


def _decode(data: str) -> bytes:
    try:
        return base64.b64decode(data, validate=True)
    except ValueError:
        raise errors.fail(errors.SUPPORT_FILE_KIND) from None


def _doc_ok(ext: str, raw: bytes) -> bool:
    if ext == "pdf":
        return raw[:1024].find(b"%PDF-") >= 0
    if ext == "hwp":
        return raw.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")
    if ext in _INSIDE:
        try:
            names = zipfile.ZipFile(io.BytesIO(raw)).namelist()
        except (zipfile.BadZipFile, ValueError):
            return False
        macro = any(n.lower().endswith("vbaproject.bin") for n in names)
        return not macro and any(n.startswith(_INSIDE[ext]) for n in names)
    return b"\0" not in raw  # txt · csv: 글자만(실행 파일의 이름만 바꾼 것을 막음)


def check(db: Session, kind: str, files: list[dict]) -> list[tuple[str, str | None, bytes]]:
    """[(종류, 문서 이름, 내용)]. 문의(question)는 전처럼 사진만, 장 수도 문의 사진 한도"""
    if len(files) > knobs.value(db, "support_file_max" if kind == "bug" else "support_photo_max"):
        raise errors.fail(errors.SUPPORT_FILE if kind == "bug" else errors.SUPPORT_PHOTO, db=db)
    out: list[tuple[str, str | None, bytes]] = []
    for f in files:
        raw = _decode(f["data"])
        if f["mime"] in PHOTO_MIMES:
            if len(raw) > knobs.value(db, "support_photo_mb") * MB:
                raise errors.fail(errors.SUPPORT_PHOTO, db=db)
            out.append((f["mime"], None, raw))
            continue
        name = (f.get("name") or "").replace("\\", "/").rsplit("/", 1)[-1].strip()
        ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
        if kind != "bug" or not raw or ext not in DOC_MIMES or not _doc_ok(ext, raw):
            raise errors.fail(errors.SUPPORT_FILE_KIND if kind == "bug" else errors.SUPPORT_PHOTO, db=db)
        if len(raw) > knobs.value(db, "support_doc_mb") * MB:
            raise errors.fail(errors.SUPPORT_FILE, db=db)
        out.append((DOC_MIMES[ext], name[-120:], raw))
    if sum(len(r) for _, _, r in out) > knobs.value(db, "support_files_mb") * MB:
        raise errors.fail(errors.SUPPORT_FILE, db=db)
    return out


def store(db: Session, pid: str, tid: str, mid: str, files: list[tuple[str, str | None, bytes]], now: datetime) -> None:
    for i, (mime, name, raw) in enumerate(files):
        aid = str(uuid.uuid4())
        db.add(
            SupportAttachment(
                id=aid,
                ticket_id=tid,
                person_id=pid,
                message_id=mid,
                name=support._enc(db, pid, "support_attachment", "name", aid, name) if name else None,
                mime=mime,
                size=len(raw),
                data=support._enc(db, pid, "support_attachment", "data", aid, base64.b64encode(raw).decode()),
                created_at=now + timedelta(microseconds=i),  # 붙인 차례대로 보이게
            )
        )


def read(db: Session, a: SupportAttachment) -> bytes:
    if a.purged_at is not None:
        raise errors.fail(errors.SUPPORT_NOT_FOUND)
    return base64.b64decode(support._dec(db, str(a.person_id), "support_attachment", "data", str(a.id), a.data))


def listing(db: Session, tid: str) -> list[dict]:
    """내용 없이 이름 · 종류 · 크기만"""
    att = SupportAttachment
    q = (
        sa.select(att.id, att.person_id, att.message_id, att.name, att.mime, att.size, att.purged_at)
        .where(att.ticket_id == tid)
        .order_by(att.created_at, att.id)
    )
    return [
        {
            "id": str(r.id),
            "message_id": str(r.message_id) if r.message_id else None,
            "name": support._dec(db, str(r.person_id), "support_attachment", "name", str(r.id), r.name) or None,
            "mime": r.mime,
            "size": r.size,
            "purged": r.purged_at is not None,
        }
        for r in db.execute(q)
    ]


def purge(db: Session, now: datetime | None = None) -> int:
    """주기 작업(bypass 안에서): 고친 뒤 30일 · 받은 지 90일이 지난 것의 내용과 이름을 지운다.
    0083 전에 받은 사진(message_id 없음)은 전에 알린 대로 문의와 함께 1년 뒤에 지운다"""
    now = now or rows.now()
    att, tk = SupportAttachment, SupportTicket
    closed = sa.select(tk.id).where(
        tk.stage == "closed", tk.updated_at <= now - timedelta(days=knobs.value(db, "support_file_fixed_days"))
    )
    done = db.execute(
        sa.update(att)
        .where(
            att.message_id.is_not(None),
            att.purged_at.is_(None),
            sa.or_(
                att.created_at <= now - timedelta(days=knobs.value(db, "support_file_days")),
                att.ticket_id.in_(closed),
            ),
        )
        .values(data=b"", name=None, purged_at=now)
        .execution_options(synchronize_session=False)
    )
    return int(done.rowcount or 0)
