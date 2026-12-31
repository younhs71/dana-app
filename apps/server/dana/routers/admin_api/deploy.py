"""배포(SRV-ADM-10, 관리자 와이어프레임 v4.2 ②-4 · 설계안 5번 · IX-10 · IX-13, 희성님 12/13 23:29 A5 제안 6가지).

- 지금 판: 화면 묶음(거두지 않은 가장 높은 판) · 최소 지원 앱 판(min_native) · 비상 스위치(web_mode)
  · 기능 스위치(switches).
- 기기별 적용 결과: 화면 묶음 · 앱 판은 폰이 모든 요청에 보내는 머리글(X-Dana-App, device.app_version)로,
  약 사전 · 교정표 판은 폰이 사전을 받아 갈 때 적은 device.dict_etag로 센다(앱 수정 없음).
- 최소 지원 앱 판을 올리기 전 '이 판 아래 기기 n대 · 가구 n' 미리 보기, 이유 필수, 감사(IX-10).
- 묶음 '복원' = 거둬들이기: 폰은 낮은 판으로 내려가지 않고(WebUpdater) 서버는 묶음에 서명할 수 없으므로,
  거둔 판은 아직 안 받은 폰에 주지 않는다. 이미 받은 폰은 비상 스위치(APK 안 화면) 또는 CI 새 판으로.
- 화면 묶음 '시험 가구 먼저'(bundle_rollout)는 설계안대로 P1.
- APK 판(자체배포 설계서 v4.1 DST-07, 0047): CI가 올린 '대기' 판을 공개 · 중지(이유 필수 · 감사). 공개 판이 바뀌어도
  min_native는 자동으로 올리지 않고 안내만 한다.
"""

from collections import Counter
from datetime import timedelta

import sqlalchemy as sa
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ... import appver, drugs, errors, history, ocrfix, releases, support
from ...code_word import Words
from ...db import get_db
from ...models import AppRelease, Device, WebBundle
from ..app_version import WEB_MODES, load_policy
from .auth import Admin, current_admin, record
from .drugs import dict_counts

router = APIRouter(prefix="/deploy", include_in_schema=False)

ACTIVE_DAYS = 30  # 이 날수 안에 서버에 온 폰만 센다(오래 안 쓴 폰은 따로)
PREVIEW_MAX = 20


def _devices(db: Session) -> list[Device]:
    return list(db.scalars(sa.select(Device).where(Device.revoked_at.is_(None))))


def _active(d: Device, since) -> bool:
    seen = history.aware(d.last_seen_at)
    return seen is not None and seen >= since


def _serving(db: Session) -> WebBundle | None:
    return db.scalar(
        sa.select(WebBundle).where(WebBundle.withdrawn_at.is_(None)).order_by(WebBundle.version.desc()).limit(1)
    )


@router.get("")
def state(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    policy = load_policy(db)
    since = history.now() - timedelta(days=ACTIVE_DAYS)
    devs = [d for d in _devices(db) if _active(d, since)]
    vers = [appver.parse(d.app_version) for d in devs]
    by_web = Counter(v.web for v in vers if v)
    by_native = Counter(v.native for v in vers if v and v.platform == "android")
    serving = _serving(db)
    bundles = [
        {
            "version": b.version,
            "min_bridge": b.min_bridge,
            "size": b.size,
            "created_at": history.as_iso(b.created_at),
            "withdrawn_at": history.as_iso(b.withdrawn_at),
            "devices": by_web.get(b.version, 0),
        }
        for b in db.scalars(sa.select(WebBundle).order_by(WebBundle.version.desc()).limit(10))
    ]
    live = ocrfix.by_status(db, "live")
    test = ocrfix.by_status(db, "test")
    return {
        "policy": {
            "min_native": policy.min_native,
            "web_mode": policy.web_mode,
            "web_mode_word": Words(db).web_mode(policy.web_mode),
            "switches": support.switches(db),
        },
        "serving": serving.version if serving else None,
        "bundles": bundles,
        "devices": {
            "active": len(devs),
            "active_days": ACTIVE_DAYS,
            "unknown": sum(1 for v in vers if v is None),
            "by_web": [{"version": k, "devices": n} for k, n in sorted(by_web.items(), reverse=True)],
            "by_native": [{"version": k, "devices": n} for k, n in sorted(by_native.items(), reverse=True)],
        },
        "dict": {
            "live_etag": drugs.dict_etag(db, ocrfix.payload(db, live)),
            "test_etag": drugs.dict_etag(db, ocrfix.payload(db, test)) if test else None,
            "by_etag": dict_counts(db),
        },
        "fix": {"live": live.version if live else 0, "test": test.version if test else None},
    }


@router.get("/preview")
def preview(
    min_native: int = Query(ge=1, le=999999), _: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    """최소 지원 앱 판을 이 값으로 올리면 업데이트 안내(X14a)를 받을 폰: 판을 아는 안드로이드 폰 중 더 낮은 것"""
    rows = []
    households = set()
    for d in _devices(db):
        v = appver.parse(d.app_version)
        if v is None or v.platform != "android" or v.native >= min_native:
            continue
        hh = history.household(db, d.person_id) if d.person_id else None
        if hh:
            households.add(hh)
        rows.append(
            {
                "device": history.short("D", d.id, 2),
                "household": hh,
                "native": v.native,
                "web": v.web,
                "seen_at": history.as_iso(d.last_seen_at),
            }
        )
    db.commit()  # 가명 가구 ID를 처음 정했으면 남긴다
    rows.sort(key=lambda r: (r["native"], r["seen_at"] or ""))
    return {"min_native": min_native, "devices": len(rows), "households": len(households), "items": rows[:PREVIEW_MAX]}


class PolicyIn(BaseModel):
    min_native: int | None = None
    web_mode: str | None = None
    switches: dict[str, bool] | None = None
    reason: str = Field(min_length=1, max_length=500)


@router.patch("/policy")
def change(body: PolicyIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """정책 바꾸기(이유 필수 · 감사). 기능 스위치는 아는 이름(support)만"""
    policy = load_policy(db)
    db.add(policy)
    changes: list[str] = []  # 감사에는 코드로 짧게, 보여 줄 때 한글을 붙인다(code_word)
    if body.min_native is not None:
        if body.min_native < 1:
            raise errors.fail(errors.ADMIN_POLICY_BAD)
        if body.min_native != policy.min_native:
            changes.append(f"min_native {policy.min_native}→{body.min_native}")
            policy.min_native = body.min_native
    if body.web_mode is not None:
        if body.web_mode not in WEB_MODES:
            raise errors.fail(errors.ADMIN_POLICY_BAD)
        if body.web_mode != policy.web_mode:
            changes.append(f"web_mode {policy.web_mode}→{body.web_mode}")
            policy.web_mode = body.web_mode
    if body.switches:
        if any(k not in support.DEFAULT_SWITCHES for k in body.switches):
            raise errors.fail(errors.ADMIN_POLICY_BAD)
        cur = support.switches(db)
        diff = {k: v for k, v in body.switches.items() if cur.get(k) != v}
        if diff:
            support.set_switches(db, diff)
            changes += [f"{k} {'켬' if v else '끔'}" for k, v in diff.items()]
    if changes:
        record(db, admin, action="policy_change", target=", ".join(changes)[:60], reason=body.reason, ok=True)
    db.commit()
    sw, words = support.switches(db), Words(db)
    said = [words.audit_target("policy_change", c) for c in changes]
    return {"min_native": policy.min_native, "web_mode": policy.web_mode, "switches": sw, "changed": said}


def _bundle(db: Session, version: int) -> WebBundle:
    b = db.get(WebBundle, version)
    if b is None:
        raise errors.fail(errors.BUNDLE_NOT_FOUND)
    return b


class ReasonIn(BaseModel):
    reason: str = Field(min_length=1, max_length=500)


@router.post("/bundles/{version}/withdraw")
def withdraw(
    version: int, body: ReasonIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    """화면 묶음 거둬들이기: 아직 안 받은 폰에는 그 아래 판을 준다. 남은 판이 없으면 막는다"""
    b = _bundle(db, version)
    if b.withdrawn_at is None:
        others = db.scalar(
            sa.select(sa.func.count())
            .select_from(WebBundle)
            .where(WebBundle.withdrawn_at.is_(None), WebBundle.version != version)
        )
        if not others:
            raise errors.fail(errors.ADMIN_BUNDLE_LAST)
        b.withdrawn_at = history.now()
        record(db, admin, action="bundle_withdraw", target=f"w{version}", reason=body.reason, ok=True)
        db.commit()
    s = _serving(db)
    return {"version": version, "withdrawn": True, "serving": s.version if s else None}


@router.post("/bundles/{version}/restore")
def restore(version: int, body: ReasonIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    """거둔 묶음을 다시 주기"""
    b = _bundle(db, version)
    if b.withdrawn_at is not None:
        b.withdrawn_at = None
        record(db, admin, action="bundle_restore", target=f"w{version}", reason=body.reason, ok=True)
        db.commit()
    s = _serving(db)
    return {"version": version, "withdrawn": False, "serving": s.version if s else None}


# ---------- APK 판(자체 배포, F2-4 'APK 판' 카드) ----------
RELEASES_SHOWN = 5


def _release_row(r: AppRelease) -> dict:
    return {
        "version_code": r.version_code,
        "version_name": r.version_name,
        "size": r.size,
        "sha256": r.sha256,
        "cert_sha256": r.cert_sha256,
        "git_sha": r.git_sha,
        "notes": r.notes,
        "status": r.status,
        "download_count": r.download_count,
        "created_at": history.as_iso(r.created_at),
        "published_at": history.as_iso(r.published_at),
        "withdrawn_at": history.as_iso(r.withdrawn_at),
    }


def _release_state(db: Session) -> dict:
    live = releases.latest_live(db)
    policy = load_policy(db)
    rows = db.scalars(sa.select(AppRelease).order_by(AppRelease.version_code.desc()).limit(RELEASES_SHOWN))
    return {
        "serving": live.version_code if live else None,
        "min_native": policy.min_native,
        # 공개 판이 최소 지원 판보다 높으면 '올릴까요?' 안내만(자동으로 올리지 않음)
        "suggest_min_native": live.version_code if live and live.version_code > policy.min_native else None,
        "items": [_release_row(r) for r in rows],
    }


@router.get("/releases")
def release_list(_: Admin = Depends(current_admin), db: Session = Depends(get_db)) -> dict:
    return _release_state(db)


def _release(db: Session, code: int) -> AppRelease:
    r = db.get(AppRelease, code)
    if r is None:
        raise errors.fail(errors.APK_NOT_FOUND)
    return r


class PublishIn(BaseModel):
    reason: str = Field(min_length=1, max_length=500)
    # 페이지 '이번 판에서 바뀐 것'(3줄 이하). 비우면 CI가 올린 글 그대로
    notes: str | None = Field(default=None, max_length=600)


@router.post("/releases/{code}/publish")
def release_publish(
    code: int, body: PublishIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    """대기 · 중지 판을 공개한다. 다운로드 페이지는 공개 판 중 가장 높은 것을 준다"""
    r = _release(db, code)
    if r.status == "live":
        raise errors.fail(errors.ADMIN_APK_STATE)
    if body.notes is not None:
        lines = [ln.strip()[:120] for ln in body.notes.splitlines() if ln.strip()][:3]
        r.notes = "\n".join(lines) or None
    r.status = "live"
    r.published_at = history.now()
    r.withdrawn_at = None
    record(db, admin, action="apk_publish", target=f"apk{code}", reason=body.reason, ok=True)
    db.commit()
    return _release_state(db)


@router.post("/releases/{code}/withdraw")
def release_withdraw(
    code: int, body: ReasonIn, admin: Admin = Depends(current_admin), db: Session = Depends(get_db)
) -> dict:
    """공개 판을 중지한다. 바로 앞 공개 판이 있으면 그 판이, 없으면 '준비 중'(W-DL3)이 나온다"""
    r = _release(db, code)
    if r.status != "live":
        raise errors.fail(errors.ADMIN_APK_STATE)
    r.status = "withdrawn"
    r.withdrawn_at = history.now()
    record(db, admin, action="apk_withdraw", target=f"apk{code}", reason=body.reason, ok=True)
    db.commit()
    return _release_state(db)
