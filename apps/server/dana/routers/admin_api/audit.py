"""감사 이력 · 접근 기록 · 문서 판 조회(SRV-ADM-11, 관리자 와이어프레임 v4.2 ⑩ · A6 제안 1 · 6).

- 감사 이력(admin_audit): 관리자 조치 한 줄(누가 · 무엇 · 대상 · 이유 · 결과). 조치 · 관리자 · 기간(일)으로 거른다.
- 접근 기록(admin_access_log): 관리자 웹 들어옴 · 문의 열람. 화면은 감사 이력 아래 한 표.
- 문서 판: policy_doc(없으면 서버 legal/*.md 첫 판) + 지금 사람들이 동의한 문구 판별 사람 수(consent.text_version 묶음).
  문서 판 게시는 판 체계를 하나로 정할 때까지(F-07) 조회만. 다시 동의 대상 지정은 P1.
응답에 이름 · 병 · 약 칸은 없다(관리자 별명 · 가명 · 코드만).
"""

from datetime import timedelta

import sqlalchemy as sa
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ... import history, legal
from ...access import bypass
from ...db import get_db
from ...models import AdminAccessLog, AdminAudit, AdminUser, PolicyDoc
from ...schema import TABLES
from .auth import Admin, current_admin

router = APIRouter(include_in_schema=False)

# 조치 이름 → 화면 말(감사 이력 표). 모르는 이름은 그대로 보인다
ACTION_WORD = {
    "drugs_rerun": "약 배치 다시 돌리기",
    "event_view": "사건 열람",
    "resync": "동기화 신호 다시 보내기",
    "scenario_reset": "질문 상태 초기화",
    "improve_register": "개선 등록",
    "device_revoke": "기기 해제",
    "ticket_photo_view": "문의 사진 보기",
    "ticket_reply": "문의 답 보냄",
    "ticket_stage": "문의 단계 바꿈",
    "ticket_meta": "문의 분류 · 담당",
    "faq_save": "자주 묻는 질문 초안",
    "faq_publish": "자주 묻는 질문 게시",
    "faq_unpublish": "자주 묻는 질문 내림",
    "faq_export": "자주 묻는 질문 내보내기",
    "faq_import": "자주 묻는 질문 가져오기",
    "test_household_mark": "시험 가구 지정",
    "studio_test_run": "시나리오 시험 실행",
    "studio_retest_sc10": "SC10 재시험",
    "transfer_step1": "수동 옮기기 1단계",
    "transfer_step2": "수동 옮기기 2단계",
    "transfer_cancel": "수동 옮기기 취소",
    "transfer_review": "수동 옮기기 사후 검토",
    "notice_create": "공지 씀",
    "notice_update": "공지 고침",
    "banner_create": "배너 만듦",
    "banner_update": "배너 고침",
    "credit_set": "크레딧 잔액 입력",
    "code_meta_set": "코드 메타 고침",
    "code_add": "코드 예약 등록",
    "code_hide": "코드 숨김",
    "code_show": "코드 다시 씀",
    "setting_set": "설정값 고침",
    "apk_publish": "APK 판 공개",
    "apk_withdraw": "APK 판 중지",
    "diag_read": "진단 조회(읽기)",
}
CI_ALIAS = "CI 자동"  # 사람이 아닌 자동 조치(admin_id 비움)
ACCESS_WORD = {
    "admin_web_open": "관리자 웹 들어옴",
    "ticket_list": "문의함 목록 봄",
    "ticket_view": "문의 열람",
    "faq_export": "자주 묻는 질문 내보냄",
}
DOC_WORD = {"privacy": "개인정보 처리방침", "terms": "이용약관"}


def _target_link(action: str, target: str | None) -> str | None:
    """대상이 기기 · 사건 · 가구면 화면 주소(가명만). 그 밖은 없음"""
    if not target:
        return None
    if action in ("resync", "scenario_reset", "device_revoke") and target.startswith("D-"):
        return f"/audit/devices/{target}"
    if action == "event_view":
        return f"/history/events/{target}"
    if action.startswith("transfer_") or action.startswith("ticket_"):
        return "/support"
    return None


@router.get("/audit")
def audit_list(
    days: int = Query(default=7, ge=1, le=90),
    action: str = Query(default="", max_length=40),
    admin_alias: str = Query(default="", alias="admin", max_length=20),
    _: Admin = Depends(current_admin),
    db: Session = Depends(get_db),
) -> dict:
    since = history.now() - timedelta(days=days)
    q = (
        sa.select(AdminAudit, AdminUser.alias)
        .outerjoin(AdminUser, AdminUser.id == AdminAudit.admin_id)
        .where(AdminAudit.at >= since)
        .order_by(AdminAudit.at.desc())
        .limit(200)
    )
    if action:
        q = q.where(AdminAudit.action == action)
    if admin_alias:
        q = q.where(AdminUser.alias == admin_alias)
    items = [
        {
            "at": history.as_iso(a.at),
            "admin": alias or CI_ALIAS,
            "action": a.action,
            "action_word": ACTION_WORD.get(a.action, a.action),
            "target": a.target,
            "link": _target_link(a.action, a.target),
            "reason": a.reason,
            "result": a.result,
        }
        for a, alias in db.execute(q)
    ]
    access = [
        {
            "at": history.as_iso(r.at),
            "action": r.action,
            "action_word": ACCESS_WORD.get(r.action, r.action),
            "target": r.target,
        }
        for r in db.scalars(
            sa.select(AdminAccessLog).where(AdminAccessLog.at >= since).order_by(AdminAccessLog.at.desc()).limit(50)
        )
    ]
    admins = list(db.scalars(sa.select(AdminUser.alias).order_by(AdminUser.alias)))
    return {
        "days": days,
        "items": items,
        "access": access,
        "filters": {"actions": ACTION_WORD, "admins": admins},
    }


@router.get("/policy-docs")
def policy_docs(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    with bypass(db):  # consent는 RLS 표
        return _policy_docs(db)


def _policy_docs(db: Session) -> dict:
    docs = [
        {
            "kind": d.kind,
            "kind_word": DOC_WORD.get(d.kind, d.kind),
            "version": d.version,
            "effective": d.effective,
            "state": "published" if d.published else "draft",
            "changes": d.changes,
            "reconsent_required": bool(d.reconsent_required),
        }
        for d in db.scalars(sa.select(PolicyDoc).order_by(PolicyDoc.kind, PolicyDoc.effective, PolicyDoc.created_at))
    ]
    have = {d["kind"] for d in docs}
    for kind in ("privacy", "terms"):  # 표에 없으면 서버 legal/*.md(첫 판)가 앱에 가는 판
        if kind not in have:
            f = legal.load(kind)
            docs.append(
                {
                    "kind": kind,
                    "kind_word": DOC_WORD[kind],
                    "version": f["version"],
                    "effective": f.get("effective", ""),
                    "state": "file",
                    "changes": "",
                    "reconsent_required": False,
                }
            )
    # 동의 문구 판별 사람 수: 사람마다 마지막 민감정보 동의(granted)의 text_version
    c = TABLES["consent"]
    last = (
        sa.select(c.c.given_by, sa.func.max(c.c.at).label("at"))
        .where(c.c.kind == "sensitive", c.c.granted.is_(True))
        .group_by(c.c.given_by)
        .subquery()
    )
    rows = db.execute(
        sa.select(c.c.text_version, sa.func.count(sa.distinct(c.c.given_by)))
        .join(last, sa.and_(last.c.given_by == c.c.given_by, last.c.at == c.c.at))
        .where(c.c.kind == "sensitive", c.c.granted.is_(True))
        .group_by(c.c.text_version)
        .order_by(c.c.text_version)
    )
    consent = [{"version": v or "—", "people": int(n)} for v, n in rows]
    return {"docs": docs, "consent": consent}
