"""앱 받는 곳 https://dana.yoonmaru.com/download (자체배포 설계서 v4.1, 화면명세 v4.9 W-DL1~3).

- 공개 웹 페이지(로그인 없음). 건강정보 · 이름 · 초대 토큰을 넣지 않는다(DST-13). 검색 노출만 noindex로 줄인다.
- 파일은 비공개 보관소에서 서버가 읽어 보낸다(D-1 B안). 공개(live) 판만, 받은 수는 숫자만 센다(DST-12).
- CI는 /internal/app/releases로 '대기' 판을 올리고, 관리자가 F2-4에서 공개한다(DST-07).
- 브라우저 정보(UA)로는 안내만 바꾸고 막지 않는다(DST-05).
"""

import html
import re
import urllib.parse
from pathlib import Path

import sqlalchemy as sa
from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse, Response, StreamingResponse
from sqlalchemy.orm import Session

from .. import errors, history, legal, notices, releases
from ..config import settings
from ..db import get_db
from ..deps import require_internal
from ..models import AdminAudit, AppRelease

router = APIRouter(include_in_schema=False)

STATIC = Path(__file__).resolve().parent.parent / "download_static"
STATIC_FILES = {"dana-b4.css": "text/css", "download.css": "text/css", "og.png": "image/png"}
BASE = "https://dana.yoonmaru.com"
APK_TYPE = "application/vnd.android.package-archive"
MIN_ANDROID = 14
LEAD = "약은 꼬박꼬박, 몸 상태는 바로바로."
PAGE_HEADERS = {
    "Cache-Control": "no-cache",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
}
_ANDROID = re.compile(r"Android\s+(\d+)", re.I)
# Chrome 계열은 어떤 폰이든 UA를 'Android 10; K'로 줄여 보낸다(D-1226-32) → 이 글자는 판을 모른다는 뜻
_REDUCED = re.compile(r"Android 10; K[;)]")
# 진짜 판은 이 머리글로만 온다. Critical-CH를 받은 Chrome은 첫 방문에도 머리글을 붙여 곧바로 다시 묻는다
_VERSION_HINT = "Sec-CH-UA-Platform-Version"
HINT_HEADERS = {"Accept-CH": _VERSION_HINT, "Critical-CH": _VERSION_HINT}


def phone_kind(ua: str, version_hint: str = "") -> str:
    """ok(Android 14 이상) · old(Android 14 미만 또는 Android가 아님). 판단을 못 하면 ok(막지 않음)."""
    m = _ANDROID.search(ua or "")
    if m:
        told = re.match(r'"?(\d+)', version_hint or "")
        if told:
            return "ok" if int(told.group(1)) >= MIN_ANDROID else "old"
        if _REDUCED.search(ua):
            return "ok"
        return "ok" if int(m.group(1)) >= MIN_ANDROID else "old"
    if re.search(r"iPhone|iPad|Windows NT|Macintosh", ua or ""):
        return "old"
    return "ok"


def in_kakao(ua: str) -> bool:
    return "kakaotalk" in (ua or "").lower()


def is_iphone(ua: str) -> bool:
    return bool(re.search(r"iPhone|iPad|iPod", ua or ""))


def kakao_notice(path: str, cls: str = "confirm-box", style: str = "") -> str:
    """카톡 인앱 브라우저 안내. 카톡 ⋮ 메뉴는 오른쪽 아래. 자동으로 외부 브라우저 열기를 한 번 시도하고,
    안 되면 '크롬으로 열기' 버튼(intent)과 바른 위치 안내를 보여 준다"""
    url = BASE + path
    ext = "kakaotalk://web/openExternal?url=" + urllib.parse.quote(url, safe="")
    host_path = url.split("://", 1)[1]
    chrome = f"intent://{host_path}#Intent;scheme=https;package=com.android.chrome;end"
    e = html.escape
    return f"""<section class="{cls}"{style}><b>카카오톡 안에서는 설치가 막힐 수 있어요.</b><br>
<a href="{e(ext)}" id="kk-ext">다른 브라우저로 열기</a> · <a href="{e(chrome)}" id="kk-chrome">크롬으로 열기</a>
<br>안 열리면 화면 오른쪽 아래 ⋮ → ‘다른 브라우저로 열기’를 눌러 주세요.</section>
<script>try{{if(!sessionStorage.kkTry){{sessionStorage.kkTry=1;
location.href=document.getElementById("kk-ext").href}}}}catch(e){{}}</script>"""


def _mb(size: int) -> str:
    return f"{size / 1_000_000:.0f}" if size >= 10_000_000 else f"{size / 1_000_000:.1f}"


def _page(title: str, main: str) -> str:
    e = html.escape
    return f"""<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>{e(title)}</title>
<meta property="og:type" content="website">
<meta property="og:title" content="다나 · Android 베타">
<meta property="og:description" content="{e(LEAD)}">
<meta property="og:image" content="{BASE}/download/static/og.png">
<meta property="og:url" content="{BASE}/download">
<link rel="stylesheet" href="/download/static/dana-b4.css">
<link rel="stylesheet" href="/download/static/download.css">
</head><body><main class="dl">
<header class="dl-head"><img src="/download/static/og.png" alt=""><span class="name">다나</span>
<span class="tag">Android 베타</span></header>
<p class="dl-lead">{e(LEAD)}</p>
{main}
</main></body></html>"""


def _foot(rel: AppRelease | None) -> str:
    contact = settings().download_contact
    ask = f'<a href="{html.escape(contact)}">문의</a>' if contact else "<span>문의: 다나를 알려 준 분께</span>"
    sha = f'<p class="dl-hash">SHA-256 {html.escape(rel.sha256)}</p>' if rel else ""
    return f"""<footer class="dl-foot"><div class="links">
<a href="/download/docs/privacy">개인정보 처리방침</a>
<a href="/download/docs/terms">이용약관</a>{ask}</div>{sha}</footer>"""


# 갤럭시 '보안 위험 자동 차단'이 켜져 있으면 설치를 눌러도 아무 일 없이 끝난다(R-0101-02, 희성님 1/1 13:53).
# 잠깐 끄는 법은 늘 '다시 켜기'와 함께 적는다. 초대 쪽(links.py)도 같은 글을 쓴다
UNBLOCK = """<p>갤럭시는 ‘보안 위험 자동 차단’이 켜져 있으면 설치가 안 돼요. 잠깐 끄고 설치한 뒤 꼭 다시 켜 주세요.</p>
<ol><li>폰의 ‘설정 › 보안 및 개인정보 보호’를 열어요.</li>
<li>‘보안 위험 자동 차단’을 꺼요.</li>
<li>받은 파일을 다시 눌러 다나를 설치해요.</li>
<li>같은 곳에서 ‘보안 위험 자동 차단’을 <b>다시 켜요</b>.</li></ol>
"""

HOW = (
    """<section class="card"><h2>설치하는 방법</h2><ol>
<li>‘다나 앱 받기’를 눌러 받아요.</li>
<li>알림창이나 ‘내 파일 › 다운로드’에서 받은 파일을 눌러요.</li>
<li>‘이 출처 허용’을 물으면 이번만 허용해요.</li>
<li>설치가 끝나면 열어요.</li></ol>
<p class="dl-meta">설치가 끝나면 허용을 다시 꺼도 돼요.</p></section>
<section class="card"><h2>설치를 눌러도 반응이 없을 때</h2>
"""
    + UNBLOCK
    + """</section>
<section class="card"><h2>‘Play 프로텍트’ 경고가 나올 때</h2>
<p>설정을 끄지 말고 다나를 알려 준 분께 연락해 주세요.</p></section>"""
)


def render(rel: AppRelease | None, ua: str, version_hint: str = "") -> str:
    """W-DL1 다운로드 · W-DL2 지원 안 되는 폰 · W-DL3 준비 중"""
    e = html.escape
    if rel is None:  # W-DL3
        main = """<section class="notice-box"><b>지금 새 판을 준비하고 있어요</b>잠시 뒤 다시 와 주세요.</section>"""
        return _page("다나 · 준비 중", main + _foot(None))
    kakao = kakao_notice("/download") if in_kakao(ua) and not is_iphone(ua) else ""
    meta = f"판 {e(rel.version_name)} · 약 {_mb(rel.size)} MB · Android {MIN_ANDROID} 이상"
    if phone_kind(ua, version_hint) == "old":  # W-DL2
        # 아이폰에는 APK를 깔 수 없어 '그래도 받기'를 두지 않는다(APP-IOS-06)
        anyway = "" if is_iphone(ua) else '<a class="link small" href="/download/apk">그래도 받기</a>'
        get = f"""<section class="dl-get"><div class="notice-box"><b>이 폰에서는 아직 다나를 쓸 수 없어요</b>
Android {MIN_ANDROID} 이상에서 쓸 수 있어요. 아이폰은 준비 중이에요.</div>
{anyway}<p class="dl-meta">{meta}</p></section>"""
    else:  # W-DL1
        get = f"""<section class="dl-get"><a class="btn l primary" href="/download/apk">다나 앱 받기</a>
<p class="dl-meta">{meta}</p></section>"""
    notes = [ln.strip() for ln in (rel.notes or "").splitlines() if ln.strip()][:3]
    changed = (
        '<section class="card"><h2>이번 판에서 바뀐 것</h2><ul>'
        + "".join(f"<li>{e(n)}</li>" for n in notes)
        + "</ul></section>"
        if notes
        else ""
    )
    return _page("다나 앱 받기", kakao + get + HOW + changed + _foot(rel))


@router.get("/")
def root() -> RedirectResponse:
    """dana.yoonmaru.com/ → /download (DST-01). 관리자 이름은 관리자 관문이 먼저 받는다"""
    return RedirectResponse("/download", status_code=302)


@router.get("/download", response_class=HTMLResponse)
def download_page(request: Request, db: Session = Depends(get_db)) -> HTMLResponse:
    rel = releases.latest_live(db)
    page = render(rel, request.headers.get("user-agent", ""), request.headers.get(_VERSION_HINT, ""))
    return HTMLResponse(page, headers=PAGE_HEADERS | HINT_HEADERS)


@router.get("/download/apk")
def latest_apk(db: Session = Depends(get_db)) -> Response:
    """가장 높은 공개 판의 판 주소로 보낸다(판 주소만 캐시)"""
    rel = releases.latest_live(db)
    if rel is None:
        return RedirectResponse("/download", status_code=302, headers={"Cache-Control": "no-store"})
    return RedirectResponse(f"/download/apk/{rel.version_code}", status_code=302, headers={"Cache-Control": "no-store"})


@router.api_route("/download/apk/{code}", methods=["GET", "HEAD"])
def apk_file(code: int, request: Request, db: Session = Depends(get_db)) -> Response:
    rel = db.get(AppRelease, code)
    if rel is None or rel.status != "live":
        raise errors.fail(errors.APK_NOT_FOUND)
    name = f"DANA_{rel.version_name}.apk"
    headers = {
        "Content-Length": str(rel.size),
        "Content-Disposition": f'attachment; filename="{name}"',
        # APK는 이미 압축된 파일: 응답 압축(GZip)을 건너뛰어 크기(Content-Length)가 그대로 가게
        "Content-Encoding": "identity",
        # 판 주소는 내용이 바뀌지 않지만, 중지 · 받은 수가 맞게 중간 캐시(CDN)에는 두지 않는다
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
    }
    if request.method == "HEAD":  # 내려받기 관리자가 크기만 묻는 것: 세지 않고 머리글만
        return Response(media_type=APK_TYPE, headers=headers)
    chunks = releases.store().open(code)
    if chunks is None:
        raise errors.fail(errors.APK_NOT_FOUND)
    # 받은 수는 숫자만(DST-12). 동시에 받아도 빠지지 않게 DB에서 더한다
    db.execute(
        sa.update(AppRelease)
        .where(AppRelease.version_code == code)
        .values(download_count=AppRelease.download_count + 1)
    )
    db.commit()
    return StreamingResponse(chunks, media_type=APK_TYPE, headers=headers)


@router.get("/download/static/{name}")
def static_file(name: str) -> FileResponse:
    if name not in STATIC_FILES:
        raise errors.fail(errors.NOT_FOUND)
    return FileResponse(STATIC / name, media_type=STATIC_FILES[name], headers={"Cache-Control": "public, max-age=3600"})


@router.get("/download/docs/{kind}", response_class=HTMLResponse)
def doc_page(kind: str, db: Session = Depends(get_db)) -> HTMLResponse:
    """처리방침 · 약관을 사람이 읽는 쪽으로(앱 X14b와 같은 원문, /v1/docs/{kind})"""
    if kind not in legal.KINDS:
        raise errors.fail(errors.NOT_FOUND)
    d = notices.latest_doc(db, kind)
    e = html.escape
    main = f"""<section class="card"><h2>{e(str(d.get("title", kind)))}</h2>
<p class="dl-meta">판 {e(str(d.get("version", "")))} · {e(str(d.get("effective", "")))} 시행</p>
<div class="dl-doc">{e(str(d.get("body", "")))}</div></section>
<a class="link small" href="/download">← 앱 받는 곳</a>"""
    return HTMLResponse(_page(str(d.get("title", kind)), main), headers=PAGE_HEADERS)


@router.post("/internal/app/releases", status_code=201, dependencies=[Depends(require_internal)])
def register_release(
    version_code: int = Form(...),
    version_name: str = Form(..., max_length=40),
    sha256: str = Form(..., min_length=64, max_length=64),
    cert_sha256: str = Form(..., max_length=100),
    git_sha: str = Form(..., min_length=7, max_length=40),
    notes: str = Form("", max_length=600),
    auto_publish: str = Form(""),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> dict:
    """CI(android 작업)가 release APK를 '대기'로 올린다. 해시 확인 · 같은 판 거절 · 다나 키 지문 대조(S-03)."""
    if version_code <= 0:
        raise errors.fail(errors.BUNDLE_BAD_VERSION)
    if db.get(AppRelease, version_code) is not None:
        raise errors.fail(errors.APK_EXISTS)
    if not releases.cert_allowed(cert_sha256):
        raise errors.fail(errors.APK_CERT_MISMATCH)
    digest, size = releases.hash_file(file.file)
    if size > releases.MAX_BYTES:
        raise errors.fail(errors.APK_TOO_LARGE)
    if digest != sha256.lower():
        raise errors.fail(errors.BUNDLE_SHA_MISMATCH)
    releases.store().put(version_code, file.file, size)
    lines = [ln.strip()[:120] for ln in notes.splitlines() if ln.strip()][:3]
    row = AppRelease(
        version_code=version_code,
        version_name=version_name,
        sha256=digest,
        size=size,
        cert_sha256=releases.norm_cert(cert_sha256),
        git_sha=git_sha[:7],
        notes="\n".join(lines) or None,
        status="pending",
    )
    db.add(row)
    status = "pending"
    if auto_publish == "1":
        # CI 자동 공개(희성님 승인, Variable DANA_AUTO_PUBLISH 기본 켬). 사람 없는 조치라 감사에 admin_id 없이 남긴다
        status = "live"
        row.status = "live"
        row.published_at = history.now()
        db.add(
            AdminAudit(
                admin_id=None,
                action="apk_publish",
                target=f"apk{version_code}",
                reason="CI 자동 공개(DANA_AUTO_PUBLISH 켬)",
                result="ok",
            )
        )
    db.commit()
    return {"version_code": version_code, "status": status}
