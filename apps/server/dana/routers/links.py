"""가족초대 링크 https://dana.yoonmaru.com/i/{토큰} (배포 때 이 주소를 API로 잇는다).

- `/i/` 주소 자체가 가족초대 구분자(family)다. 일반초대(앱 추천)는 `/download?k=g`(정의 v4.2 1장).
- 앱이 있으면 안드로이드가 앱으로 바로 연다(앱 링크, assetlinks.json으로 확인).
- 아이폰은 apple-app-site-association으로 확인하고, 이 쪽의 버튼은 `dana://i/{토큰}`으로 앱을 연다(API-IOS-05).
- 앱이 없으면 이 쪽이 열린다(G1): 설치 안내 + 6자리 코드(명세 v4.21). 설치를 거치며 링크가 사라지면
  첫 화면(O03)의 '초대를 받았어요'에 넣는다(보호자 · 환자 · 아이 폰 모두, B4 v4.49).
  토큰은 화면에 다시 쓰지 않는다.
- 카카오톡이 링크 아래에 보여 주는 미리보기(og)에도 이름 · 병 · 약은 넣지 않는다(명세 v4.54).
"""

import html
import urllib.parse

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse
from sqlalchemy.orm import Session

from .. import knobs, people
from ..config import settings
from ..db import get_db
from .download import BASE, UNBLOCK, in_kakao, is_iphone, kakao_notice

router = APIRouter(include_in_schema=False)

PACKAGE = "com.yoonmaru.dana"

PAGE = """<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>다나 가족 초대</title>
<meta property="og:title" content="다나 가족 초대">
<meta property="og:description" content="눌러서 초대를 확인해요">
<body style="font-family:sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem;line-height:1.6">
<h1>다나 가족 초대</h1>
{body}
</body></html>"""

# 살아 있는 초대: 앱 열기 → 앱 받기 → 코드(마지막 방법). 카카오톡 · 브라우저는 링크를 눌러도 앱을 바로 열지 않고
# 이 쪽을 보여 줄 때가 있어, 누르면 앱이 열리는 버튼을 맨 위에 둔다(희성님 실사용 12/26)
OPEN = """<p>다나 앱이 있으면 바로 눌러 주세요.</p>
<p style="text-align:center"><a href="/download" id="open-app" style="{main}">다나 앱에서 초대 열기</a></p>
<script>document.getElementById("open-app").href="intent://"+location.host+location.pathname+"{app}"</script>
{kakao}<h2 style="font-size:1.1rem;margin-top:2rem">앱이 아직 없어요</h2>
<p>앱을 받아 설치한 뒤, 이 페이지로 돌아와 위의 <b>다나 앱에서 초대 열기</b>를 눌러 주세요.</p>
<p style="text-align:center"><a href="/download/apk" style="{sub}">다나 앱 받기</a></p>
<h3 style="font-size:1rem;margin-top:1.5rem">설치를 눌러도 반응이 없을 때</h3>
{unblock}{code}"""

MAIN = (
    "display:block;padding:.9rem 1.6rem;border-radius:.7rem;background:#222;color:#fff;"
    "border:2px solid #222;font-weight:700;text-decoration:none"
)
# 다나 앱을 콕 집어 여는 주소의 뒷부분(크롬 · 삼성 인터넷 · 카카오톡). 앞부분(토큰이 있는 주소)은 폰에서 붙인다.
# 앱이 없으면 앱 받는 쪽으로
APP_INTENT = (
    f"#Intent;scheme=https;package={PACKAGE};"
    f"S.browser_fallback_url={urllib.parse.quote(BASE + '/download', safe='')};end"
)
# 아이폰: 앱을 콕 집어 여는 주소는 dana://. 스토어에 아직 없어 '앱 받기' 대신 안내 한 줄
OPEN_IPHONE = """<p>다나 앱이 있으면 바로 눌러 주세요.</p>
<p style="text-align:center"><a href="/download" id="open-app" style="{main}">다나 앱에서 초대 열기</a></p>
<script>document.getElementById("open-app").href="dana:/"+location.pathname</script>
{kakao}<h2 style="font-size:1.1rem;margin-top:2rem">앱이 아직 없어요</h2>
<p>아이폰 앱은 준비 중이에요. 초대한 가족에게 알려 주세요.</p>
{code}"""
KAKAO_IPHONE = """<p><a href="{ext}">사파리로 열기</a> · 카카오톡 안에서 앱이 안 열리면 눌러 주세요.</p>
"""
SUB = MAIN.replace("background:#222;color:#fff", "background:#fff;color:#222")


CODE = """<h2 style="font-size:1.1rem;margin-top:2rem">그래도 앱이 안 열려요</h2>
<p>다나 앱 첫 화면에서 <b>{where}</b>를 누르고 아래 코드를 넣어 주세요.</p>
<p style="font-size:2rem;font-weight:700;letter-spacing:.2em;text-align:center">{code}</p>
<p>{code_minutes}분 동안 쓸 수 있어요. 지나면 이 페이지를 다시 열어 주세요.</p>"""

WHERE = "초대를 받았어요"

GONE = "<p>이 초대는 이미 썼거나 기한({invite_days}일)이 지났어요. 가족에게 새 초대를 부탁해 주세요.</p>"


@router.get("/.well-known/assetlinks.json")
def assetlinks() -> JSONResponse:
    fp = settings().android_cert_sha256
    if not fp:
        raise HTTPException(404)
    return JSONResponse(
        [
            {
                "relation": ["delegate_permission/common.handle_all_urls"],
                "target": {
                    "namespace": "android_app",
                    "package_name": PACKAGE,
                    "sha256_cert_fingerprints": [f.strip() for f in fp.split(",") if f.strip()],
                },
            }
        ]
    )


@router.get("/.well-known/apple-app-site-association")
def apple_links() -> JSONResponse:
    """API-IOS-05: 초대 링크(/i/)만 아이폰 앱이 연다"""
    app_id = settings().ios_app_id
    if not app_id:
        raise HTTPException(404)
    return JSONResponse({"applinks": {"details": [{"appIDs": [app_id], "components": [{"/": "/i/*"}]}]}})


@router.get("/i/{token}", response_class=HTMLResponse)
def invite_page(token: str, request: Request, db: Session = Depends(get_db)) -> HTMLResponse:
    found = people.page_code(db, token) if len(token) <= 120 else None
    db.commit()
    if found is None:
        body = knobs.fill(db, GONE)
    else:
        code = found[1]
        ua = request.headers.get("user-agent", "")
        in_talk, iphone = in_kakao(ua), is_iphone(ua)
        if not in_talk:
            kakao = ""
        elif iphone:
            url = urllib.parse.quote(f"{BASE}/i/{token}", safe="")
            kakao = KAKAO_IPHONE.format(ext=html.escape(f"kakaotalk://web/openExternal?url={url}"))
        else:
            kakao = kakao_notice(f"/i/{token}", "", ' style="margin:1rem 0"')
        body = (OPEN_IPHONE if iphone else OPEN).format(
            app=APP_INTENT,
            main=MAIN,
            sub=SUB,
            kakao=kakao,
            unblock=UNBLOCK,
            code=knobs.fill(db, CODE).format(where=WHERE, code=html.escape(f"{code[:3]} {code[3:]}")),
        )
    headers = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}
    return HTMLResponse(PAGE.format(body=body), headers=headers)
