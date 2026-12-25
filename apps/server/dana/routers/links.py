"""가족초대 링크 https://dana.yoonmaru.com/i/{토큰} (배포 때 이 주소를 API로 잇는다).

- `/i/` 주소 자체가 가족초대 구분자(family)다. 일반초대(앱 추천)는 `/download?k=g`(정의 v4.2 1장).
- 앱이 있으면 안드로이드가 앱으로 바로 연다(앱 링크, assetlinks.json으로 확인).
- 앱이 없으면 이 쪽이 열린다(G1): 설치 안내 + 6자리 코드(명세 v4.21). 설치를 거치며 링크가 사라지면
  첫 화면(O03)의 '초대를 받았어요'에 넣는다(보호자 · 환자 · 아이 폰 모두, B4 v4.49).
  토큰은 화면에 다시 쓰지 않는다.
- 카카오톡이 링크 아래에 보여 주는 미리보기(og)에도 이름 · 병 · 약은 넣지 않는다(명세 v4.54).
"""

import html

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse
from sqlalchemy.orm import Session

from .. import knobs, people
from ..config import settings
from ..db import get_db
from .download import in_kakao, kakao_notice

router = APIRouter(include_in_schema=False)

PAGE = """<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>다나 가족 초대</title>
<meta property="og:title" content="다나 가족 초대">
<meta property="og:description" content="눌러서 초대를 확인해요">
<body style="font-family:sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem;line-height:1.6">
<h1>다나 가족 초대</h1>
{kakao}<p>다나 앱이 없다면 아래에서 가장 최신 판을 받아 설치한 뒤, 이 링크를 다시 눌러 주세요.</p>
<p style="text-align:center"><a href="/download/apk"
 style="display:inline-block;padding:.9rem 1.6rem;border-radius:.7rem;background:#222;color:#fff;
font-weight:700;text-decoration:none">다나 앱 받기</a></p>
{code}
</body></html>"""

CODE = """<p>링크가 열리지 않으면 앱에서 <b>{where}</b>를 누르고 아래 코드를 넣어 주세요.</p>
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
                    "package_name": "com.yoonmaru.dana",
                    "sha256_cert_fingerprints": [f.strip() for f in fp.split(",") if f.strip()],
                },
            }
        ]
    )


@router.get("/i/{token}", response_class=HTMLResponse)
def invite_page(token: str, request: Request, db: Session = Depends(get_db)) -> HTMLResponse:
    found = people.page_code(db, token) if len(token) <= 120 else None
    db.commit()
    if found is None:
        body = knobs.fill(db, GONE)
    else:
        role, code = found
        body = knobs.fill(db, CODE).format(where=WHERE, code=html.escape(f"{code[:3]} {code[3:]}"))
    kakao = (
        kakao_notice(f"/i/{token}", "", ' style="margin:1rem 0"')
        if in_kakao(request.headers.get("user-agent", ""))
        else ""
    )
    headers = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}
    return HTMLResponse(PAGE.format(code=body, kakao=kakao), headers=headers)
