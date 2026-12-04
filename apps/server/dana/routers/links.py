"""초대 링크 https://dana.yoonmaru.com/i/{토큰} (배포 때 이 주소를 API로 잇는다).

- 앱이 있으면 안드로이드가 앱으로 바로 연다(앱 링크, assetlinks.json으로 확인).
- 앱이 없으면 이 쪽이 열린다: 설치 안내와 '코드로 잇기' 안내만. 토큰은 화면에 다시 쓰지 않는다.
"""

from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse, JSONResponse

from ..config import settings

router = APIRouter(include_in_schema=False)

PAGE = """<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>다나 초대</title>
<body style="font-family:sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem;line-height:1.6">
<h1>다나 가족 초대</h1>
<p>다나 앱을 설치한 뒤 이 링크를 다시 눌러 주세요.</p>
<p>또는 앱에서 <b>시작하기 › 초대를 받았어요</b>를 누르고, 가족 폰에 보이는 6자리 코드를 넣어 주세요.</p>
</body></html>"""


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
def invite_page(token: str) -> HTMLResponse:  # noqa: ARG001 — 토큰은 앱이 읽는다
    return HTMLResponse(PAGE, headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})
