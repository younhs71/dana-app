"""이모티콘과 시작 문장(SRV-COM-08, FR-COM-015). 관리자 웹에서 올리면 새 앱 없이 바로 보인다."""

import base64
import hashlib
import json

import sqlalchemy as sa
from sqlalchemy.orm import Session

from .. import code_meta
from ..code_word import Words
from ..models import CmSticker, CmStickerPack

FACE = "dana/face"  # 그림 파일이 아니라 폰이 그리는 캐릭터 코드(밑그림)
STARTER = "cm_message.starter"


def _picture(s: CmSticker) -> dict:
    if s.mime == FACE:
        return {"face": json.loads(s.image)}
    return {"image": f"data:{s.mime};base64,{base64.b64encode(s.image).decode()}"}


def tools(db: Session) -> dict:
    """＋ · 웃는 얼굴 칸이 쓰는 것 모두. 판(version)이 같으면 폰이 받아 둔 것을 쓴다"""
    packs = db.scalars(
        sa.select(CmStickerPack).where(CmStickerPack.published.is_(True)).order_by(CmStickerPack.ord)
    ).all()
    by: dict[str, list[dict]] = {}
    for s in db.scalars(sa.select(CmSticker).where(CmSticker.published.is_(True)).order_by(CmSticker.ord)):
        by.setdefault(s.pack_id, []).append({"id": s.id, "name": s.name, **_picture(s)})
    words = Words(db)
    out = {
        "packs": [{"id": p.id, "name": p.name, "stickers": by[p.id]} for p in packs if p.id in by],
        "starters": [words.find(STARTER, c) or "" for c in code_meta.system_values(STARTER)],
    }
    raw = json.dumps(out, sort_keys=True, ensure_ascii=False).encode()
    return {"version": hashlib.sha256(raw).hexdigest()[:16], **out}
