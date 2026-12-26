"""감사 이력 · 접근 기록 · 문서 판 조회(SRV-ADM-11, 관리자 와이어프레임 v4.2 ⑩ · A6 제안 1 · 6).

- 감사 이력(admin_audit): 관리자 조치 한 줄(누가 · 무엇 · 대상 · 이유 · 결과). 조치 · 관리자 · 기간(일)으로 거른다.
- 접근 기록(admin_access_log): 관리자 웹 들어옴 · 문의 열람. 화면은 감사 이력 아래 한 표.
- 지운 사람(명세 v4.81): 지운 때 · 지운 폰 · 방법 · 완전히 지울 때만. 기록 내용 · 되살리기는 없다.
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
from ...code_word import Words
from ...db import get_db
from ...models import AdminAccessLog, AdminAudit, AdminUser, PersonErase, PolicyDoc
from ...schema import TABLES
from .auth import Admin, current_admin

router = APIRouter(include_in_schema=False)

CI_ALIAS = "CI 자동"  # 사람이 아닌 자동 조치(admin_id 비움)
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
    words = Words(db)
    items = [
        {
            "at": history.as_iso(a.at),
            "admin": alias or CI_ALIAS,
            "action": a.action,
            "action_word": words.audit_action(a.action),
            "target": a.target,
            "target_word": words.audit_target(a.action, a.target),
            "link": _target_link(a.action, a.target),
            "reason": a.reason,
            "reason_word": words.audit_reason(a.action, a.reason, a.target),
            "result": a.result,
        }
        for a, alias in db.execute(q)
    ]
    access = [
        {
            "at": history.as_iso(r.at),
            "action": r.action,
            "action_word": words.word("admin_access_log.action", r.action),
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
        "filters": {"actions": words.all("admin_audit.action"), "admins": admins},
    }


@router.get("/policy-docs")
def policy_docs(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    with bypass(db):  # consent는 RLS 표
        return _policy_docs(db)


def _policy_docs(db: Session) -> dict:
    docs = [
        {
            "kind": d.kind,
            "kind_word": f"{DOC_WORD.get(d.kind, '이름 없는 문서')}({d.kind})",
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
                    "kind_word": f"{DOC_WORD[kind]}({kind})",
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


@router.get("/erased")
def erased_list(
    method: str = Query(default="", max_length=20), _: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    """지운 사람 목록(최근 200). 문의가 왔을 때 언제 · 어느 폰에서 · 어떻게 지웠는지만 확인한다"""
    q = sa.select(PersonErase).order_by(PersonErase.erased_at.desc()).limit(200)
    if method:
        q = q.where(PersonErase.method == method)
    words = Words(db)
    return {
        "items": [
            {
                "person": history.short("P", str(r.person_id), 3),
                "device": history.short("D", str(r.device_id), 2) if r.device_id else None,
                "method": r.method,
                "method_word": words.word("person_erase.method", r.method),
                "erased_at": history.as_iso(r.erased_at),
                "purge_after": history.as_iso(r.purge_after),
                "purged_at": history.as_iso(r.purged_at),
            }
            for r in db.scalars(q)
        ]
    }
