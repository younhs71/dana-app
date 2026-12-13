"""기기 해제(F-03 · 관리자 6번 분실 기기 해제의 서버 쪽). 옛 /admin에서 옮김(A4 제안 6). 화면은 A3 가족 · 기기.

이유는 꼭 적고(개인정보 말고 문의 번호 등) 감사(admin_audit)에 남는다.
풀린 폰은 다음 요청에서 DEV0003을 받아 폰 사본을 지우고 O00r을 띄운다.
"""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import errors
from ...db import get_db
from ...models import Device
from .auth import Admin, current_admin, record

router = APIRouter(prefix="/devices", include_in_schema=False)


class RevokeIn(BaseModel):
    reason: str = Field(max_length=500)


@router.post("/{did}/revoke")
def revoke_device(
    did: str, body: RevokeIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    if not body.reason.strip():
        raise errors.fail(errors.ADMIN_NEED_REASON)
    dev = db.get(Device, did)
    if dev is None:
        raise errors.fail(errors.NOT_FOUND)
    if dev.revoked_at is None:
        dev.revoked_at = datetime.now(UTC)
        dev.revoke_reason = "admin"
        dev.push_token = None
    record(db, admin, action="device_revoke", target=did, reason=body.reason, ok=True)
    db.commit()
    return {"device_id": did, "revoked": True}
