"""관리자 웹 API(/admin/api, 계획서 v4.0 6.1). 관리자 이름(admin_host)으로만 열리고 모든 경로가 관리자 JWT를 요구한다.

응답에는 가명 ID · 상태 · 건수 · 시각 · 오류 코드만 싣는다(이름 · 병 · 약 · 증상 칸은 내보내지 않음, 설계 원칙).
"""

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from ...db import get_db
from ...models import AdminAccessLog
from .auth import ROLE_WORD, Admin, current_admin

router = APIRouter(prefix="/admin/api", include_in_schema=False)


@router.get("/me")
def me(request: Request, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """화면이 처음 열릴 때 부른다 = 들어옴 기록(admin_access_log, 대상 칸에 별명)."""
    db.add(AdminAccessLog(action="admin_web_open", target=admin.alias, ip_hash=None))
    db.commit()
    return {"alias": admin.alias, "role": admin.role, "role_word": ROLE_WORD.get(admin.role, admin.role)}


# A1 상태판 · 실행 이력 · 조치(계획서 v4.0 SRV-ADM-02 · 03 · 04)
from . import devices, events, status  # noqa: E402

router.include_router(status.router)
router.include_router(events.router)
router.include_router(devices.router)

# A4 문의 · FAQ(SRV-ADM-07 · 08) · 금지어 검사. 기기 해제 이관은 devices.py에
from . import faq, tickets, words  # noqa: E402

for _r in (tickets.router, faq.router, words.router):
    router.include_router(_r)

# A2 대화 스튜디오(SRV-ADM-05)
from . import studio  # noqa: E402

router.include_router(studio.router)

# A3 가족 · 기기(SRV-ADM-03 · 06): 가구 연결 상태 · 옮기기 이력 · 수동 옮기기
from . import households, transfers  # noqa: E402

router.include_router(households.router)
router.include_router(transfers.router)

# A5 약 · OCR · 배포(SRV-ADM-09 · 10): 교정표 · 채점 결과 · 정책 · 묶음 거둬들이기
from . import deploy  # noqa: E402
from . import drugs as drugs_admin  # noqa: E402

router.include_router(drugs_admin.router)
router.include_router(deploy.router)

# A6 감사 · 공지 · 설정 · 배너(SRV-ADM-11~14): 감사 이력 · 문서 판 · 코드 · 설정값 · 메시지 · 공지 · 배너
from . import audit, catalog, notices  # noqa: E402

for _r in (audit.router, catalog.router, notices.router):
    router.include_router(_r)

# 오류 신고 자동 처리(설계안 v4.0): 자동 처리 질문 · 웹 푸시 구독
from . import auto  # noqa: E402

router.include_router(auto.router)

# 모임(COM-1, ADM-CMA3 · CMA8): 병 목록 · 모임 범위 · 거를 낱말 · 설정값 · 스위치
from . import community, community_ops, community_write  # noqa: E402

router.include_router(community.router)
# COM-5: 운영 한 장 · 모임 · 살펴보기 · 검토(CMAH · CMA5 · CMA2 · CMA1)
router.include_router(community_ops.router)
# 안내 · 오늘의 질문 · 고른 글 · 이모티콘 · 찾는 말(CMA4 · CMA6 · CMA7)
router.include_router(community_write.router)

# 아픈 곳 고르기(N11 '아픈 곳 말'): 말 사전 · 병에 이은 말
from . import places as places_admin  # noqa: E402

router.include_router(places_admin.router)
