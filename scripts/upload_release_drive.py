#!/usr/bin/env python3
"""배포 APK로 구글 드라이브의 고정 파일 하나를 덮어쓰고 보기 링크를 출력한다 (CI 전용).

방식: 서비스 계정 + 팀장님 소유 파일 덮어쓰기
- 서비스 계정은 내 드라이브에 새 파일을 만들 수 없다(저장 용량이 없음).
  그래서 팀장님 드라이브 '배포' 폴더에 미리 만든 파일(Dana_latest.apk)을
  서비스 계정에 '편집자'로 공유해 두고, CI는 그 파일의 내용과 이름만 바꾼다.
- 링크가 바뀌지 않으므로 받는 사람은 같은 링크로 늘 최신본을 받는다.
- 서비스 계정은 공유받은 이 파일 말고는 팀장님 드라이브의 어떤 파일도 볼 수 없다.

설정 (값은 GitHub 저장소 설정에만 둔다. 코드·문서·로그에는 두지 않는다)
  Secrets   DRIVE_SA_KEY           서비스 계정 키(JSON 파일 내용 전체)
  Variables RELEASE_DRIVE_FILE_ID  덮어쓸 드라이브 파일 ID (비밀 아님)

사용: upload-release-drive.py <파일 경로> [드라이브 파일 ID] [MIME]
  파일 ID를 주지 않으면 DRIVE_FILE_ID(배포 APK 고정 파일)를 쓴다. 소스 zip 동기화에도 같은 방식으로 쓴다
표준 출력: 성공 시 보기 링크 한 줄. 진행 기록은 표준 오류로 낸다.
설정이 비었거나 실패하면 아무것도 출력하지 않고 0으로 끝낸다(빌드는 실패시키지 않는다).

같은 APK 두 번 보내지 않기: 환경 변수 RELEASE_KEY(앱 내용을 가르는 값의 해시)를 주면
드라이브 파일의 appProperties.release_key와 비교해 같으면 올리지 않고 3으로 끝낸다(메일도 보내지 않게).
화면만 바뀐 병합은 앱이 스스로 화면 묶음을 받으므로(OTA) 새 APK가 필요 없다.
"""

import base64
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

APK_MIME = "application/vnd.android.package-archive"
SCOPE = "https://www.googleapis.com/auth/drive"
UPLOAD = "https://www.googleapis.com/upload/drive/v3/files"


def log(msg: str) -> None:
    print(msg, file=sys.stderr)


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def access_token(key: dict) -> str:
    """서비스 계정 JWT를 openssl로 서명해 접근 토큰으로 바꾼다(외부 라이브러리 없이)."""
    now = int(time.time())
    header = b64url(json.dumps({"alg": "RS256", "typ": "JWT"}).encode())
    claims = b64url(
        json.dumps(
            {
                "iss": key["client_email"],
                "scope": SCOPE,
                "aud": key["token_uri"],
                "iat": now,
                "exp": now + 3600,
            }
        ).encode()
    )
    unsigned = f"{header}.{claims}".encode()
    with tempfile.NamedTemporaryFile("w", suffix=".pem", delete=False) as f:
        f.write(key["private_key"])
        pem = f.name
    try:
        os.chmod(pem, 0o600)
        sig = subprocess.run(  # noqa: S603, S607 — 고정 openssl 인자
            ["/usr/bin/openssl", "dgst", "-sha256", "-sign", pem], input=unsigned, capture_output=True, check=True
        ).stdout
    finally:
        os.remove(pem)
    form = urllib.parse.urlencode(
        {
            "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
            "assertion": f"{unsigned.decode()}.{b64url(sig)}",
        }
    ).encode()
    req = urllib.request.Request(
        key["token_uri"], data=form, method="POST", headers={"Content-Type": "application/x-www-form-urlencoded"}
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())["access_token"]


def current_key(tok: str, file_id: str) -> str:
    req = urllib.request.Request(
        f"https://www.googleapis.com/drive/v3/files/{file_id}?fields=appProperties&supportsAllDrives=true",
        headers={"Authorization": f"Bearer {tok}"},
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        return (json.loads(r.read()).get("appProperties") or {}).get("release_key", "")


def overwrite(tok: str, file_id: str, apk: str, mime: str = APK_MIME, release_key: str = "") -> str:
    size = os.path.getsize(apk)
    body: dict = {"name": os.path.basename(apk)}
    if release_key:
        body["appProperties"] = {"release_key": release_key}
    meta = json.dumps(body).encode()
    req = urllib.request.Request(
        f"{UPLOAD}/{file_id}?uploadType=resumable&fields=id,webViewLink&supportsAllDrives=true",
        data=meta,
        method="PATCH",
        headers={
            "Authorization": f"Bearer {tok}",
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Type": mime,
            "X-Upload-Content-Length": str(size),
        },
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        session = r.headers["Location"]
    with open(apk, "rb") as f:
        req = urllib.request.Request(session, data=f.read(), method="PUT", headers={"Content-Type": mime})
    with urllib.request.urlopen(req, timeout=300) as r:
        return json.loads(r.read())["webViewLink"]


def main() -> int:
    apk = sys.argv[1]
    raw = os.environ.get("DRIVE_SA_KEY", "").strip()
    file_id = (sys.argv[2] if len(sys.argv) > 2 else os.environ.get("DRIVE_FILE_ID", "")).strip()
    mime = sys.argv[3] if len(sys.argv) > 3 else APK_MIME
    missing = [n for n, v in (("DRIVE_SA_KEY(Secret)", raw), ("RELEASE_DRIVE_FILE_ID(Variable)", file_id)) if not v]
    if missing:
        log("::notice::드라이브 업로드 설정이 비어 있어 건너뜁니다: " + ", ".join(missing))
        return 0
    try:
        key = json.loads(raw)
        tok = access_token(key)
        release_key = os.environ.get("RELEASE_KEY", "").strip()
        if release_key and current_key(tok, file_id) == release_key:
            log("::notice::앱 내용이 지난 배포와 같아 APK를 올리지 않습니다(화면은 OTA로 갑니다)")
            return 3
        link = overwrite(tok, file_id, apk, mime, release_key)
    except urllib.error.HTTPError as e:
        reason = ""
        try:
            err = json.loads(e.read()).get("error", {})
            reason = err.get("message", "") if isinstance(err, dict) else str(err)
        except Exception:  # noqa: S110 — 오류 본문을 못 읽으면 코드만 알린다
            pass
        hint = " (파일이 서비스 계정에 '편집자'로 공유됐는지 확인)" if e.code in (403, 404) else ""
        log(f"::warning::드라이브 업로드 실패 (HTTP {e.code}) {reason[:200]}{hint}")
        return 0
    except Exception as e:  # 키 형식 오류, 네트워크 등. 키 내용은 출력하지 않는다
        log(f"::warning::드라이브 업로드 실패 ({type(e).__name__})")
        return 0
    log(f"드라이브 업로드 완료: {os.path.basename(apk)}")
    print(link)
    return 0


if __name__ == "__main__":
    sys.exit(main())
