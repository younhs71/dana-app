"""앱 판 확인 · 화면 묶음 배포 · 최소 판 정책 (도메인: 앱 판, 아키텍처 정의서 나-8)."""

from fastapi import APIRouter, Depends, File, Form, Header, Response, UploadFile
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import appver, bundles, drugs, errors, knobs, ocrfix, places, releases, support
from ..db import get_db
from ..deps import require_internal, token_hash
from ..models import AppPolicy, Device, WebBundle

router = APIRouter(tags=["app"])

WEB_MODES = ("AUTO", "BUILTIN")


def _device_or_none(db: Session, authorization: str | None) -> Device | None:
    if not authorization or not authorization.startswith("Bearer "):
        return None
    d = db.scalar(select(Device).where(Device.token_hash == token_hash(authorization[7:].strip())))
    return d if d is not None and d.revoked_at is None else None


def load_policy(db: Session) -> AppPolicy:
    return db.get(AppPolicy, 1) or AppPolicy(id=1, min_native=1, min_native_ios=1, web_mode="AUTO")


@router.get("/v1/app/version")
def read_app_version(
    x_dana_app: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict:
    """앱이 켜질 때 부른다. 받을 화면 묶음과 정책을 알려 준다.

    폰의 브리지 판보다 높은 min_bridge를 요구하는 묶음은 주지 않는다(그 폰은 APK가 먼저 올라와야 함).
    """
    policy = load_policy(db)
    ver = appver.parse(x_dana_app)
    # A5: 거둬들인 묶음은 주지 않는다(이미 받은 폰은 낮은 판으로 내려가지 않음)
    query = select(WebBundle).where(WebBundle.withdrawn_at.is_(None)).order_by(WebBundle.version.desc())
    if ver is not None:
        query = query.where(WebBundle.min_bridge <= ver.bridge)
    latest = db.scalars(query.limit(1)).first()
    web = None
    if latest is not None and policy.web_mode != "BUILTIN":
        web = {
            "version": latest.version,
            "sha256": latest.sha256,
            "min_bridge": latest.min_bridge,
            "signature": latest.signature,
        }
    device = _device_or_none(db, authorization)
    person = str(device.person_id) if device and device.person_id else None
    switches = support.switches_for(db, person)
    newer = releases.newer_for(db, ver)
    least = appver.min_native(policy, ver)
    return {
        "policy": {"min_native": least, "web_mode": policy.web_mode},
        # 원격 스위치(기능 켜고 끄기). 앱은 받은 값을 저장해 두고 다음 실행까지 쓴다
        "switches": switches,
        # P-6 설정 키(데이터 사전 v4.20): 앱은 받은 값을 저장해 두고 문구 · 선택지에 쓴다
        # (못 받으면 마지막 값 → 코드 기본값).
        # 예약(S4) 키는 빠진다. 옛 앱은 모르는 칸이라 무시
        "settings": knobs.settings(db),
        "update_native": bool(ver and ver.native < least),
        # 막지 않는 '새 앱이 나왔어요' 안내(명세 v4.87): 이 폰보다 높은 공개 APK가 있을 때만. 공개를 멈추면 같이 사라짐
        "new_native": {"version": newer.version_code, "name": newer.version_name} if newer else None,
        "web": web,
        # F-06 약 사전 판(GET /v1/drugs/dict의 ETag). 폰에 받아 둔 판과 다르면 7일을 기다리지 않고 바로 받는다
        # A5: 토큰을 실어 부르면(앱 화면) 시험 가구 폰은 교정표 시험 판이 붙은 판을 받는다.
        # 토큰이 없거나 틀려도 막지 않음
        "drug_dict": drugs.dict_etag(
            db,
            ocrfix.payload(db, ocrfix.for_device(db, device)),
            places.stamp(db) if switches[places.SWITCH] else None,
        ),
    }


@router.get("/v1/app/web-bundles/{version}")
def download_web_bundle(version: int) -> Response:
    data = bundles.store().get(version)
    if data is None:
        raise errors.fail(errors.BUNDLE_NOT_FOUND)
    # 판마다 내용이 바뀌지 않으므로 오래 캐시해도 된다
    return Response(
        data, media_type="application/zip", headers={"Cache-Control": "public, max-age=31536000, immutable"}
    )


@router.post("/internal/app/web-bundles", status_code=201, dependencies=[Depends(require_internal)])
def register_web_bundle(
    version: int = Form(...),
    min_bridge: int = Form(...),
    sha256: str = Form(...),
    signature: str = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> dict:
    """CI(web 작업)가 서명한 묶음을 올린다. 서명 확인은 앱이 APK 안 공개키로 한다(서버를 믿지 않아도 되게).

    저장소 · DB를 기다리는 동안 서버 전체가 멈추지 않게 async로 두지 않는다."""
    data = file.file.read(bundles.MAX_BYTES + 1)
    if len(data) > bundles.MAX_BYTES:
        raise errors.fail(errors.BUNDLE_TOO_LARGE)
    if bundles.sha256_hex(data) != sha256:
        raise errors.fail(errors.BUNDLE_SHA_MISMATCH)
    if version <= 0 or min_bridge <= 0:
        raise errors.fail(errors.BUNDLE_BAD_VERSION)
    if db.get(WebBundle, version) is not None:
        raise errors.fail(errors.BUNDLE_EXISTS)
    bundles.store().put(version, data)
    db.add(WebBundle(version=version, sha256=sha256, min_bridge=min_bridge, signature=signature, size=len(data)))
    db.commit()
    return {"version": version}


class PolicyChange(BaseModel):
    min_native: int | None = None
    min_native_ios: int | None = None
    web_mode: str | None = None
    # 원격 스위치: {"support": false}처럼 바꿀 것만
    switches: dict[str, bool] | None = None


@router.post("/internal/app/policy", dependencies=[Depends(require_internal)])
def change_policy(change: PolicyChange, db: Session = Depends(get_db)) -> dict:
    policy = db.get(AppPolicy, 1)
    if policy is None:
        policy = AppPolicy(id=1, min_native=1, web_mode="AUTO")
        db.add(policy)
    if change.min_native is not None:
        policy.min_native = max(1, change.min_native)
    if change.min_native_ios is not None:
        policy.min_native_ios = max(1, change.min_native_ios)
    if change.web_mode is not None:
        if change.web_mode not in WEB_MODES:
            raise errors.fail(errors.BAD_WEB_MODE)
        policy.web_mode = change.web_mode
    sw = support.set_switches(db, change.switches) if change.switches is not None else support.switches(db)
    db.commit()
    return {
        "min_native": policy.min_native,
        "min_native_ios": policy.min_native_ios,
        "web_mode": policy.web_mode,
        "switches": sw,
    }
