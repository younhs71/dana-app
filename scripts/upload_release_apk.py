#!/usr/bin/env python3
"""release APK를 서버에 '대기' 판으로 올린다 (CI 전용, 자체배포 설계서 v4.1 D2).

- 서명 인증서 지문(SHA-256)은 Android SDK의 apksigner로 읽는다(minSdk 34라 v1 서명이 없어 keytool로는 못 읽음).
- 서버(/internal/app/releases)가 해시 · 같은 판 · 다나 키 지문(DANA_ANDROID_CERT_SHA256)을 다시 확인한다.
- 올린 판은 관리자 웹 F2-4에서 '공개'해야 다운로드 페이지(/download)에 나온다.

환경 변수: DANA_INTERNAL_SECRET(비밀) · ANDROID_HOME 또는 ANDROID_SDK_ROOT
사용: upload_release_apk.py <apk> <서버 주소> <versionCode> <versionName> <커밋>
표준 출력: 지문(공개 값) 한 줄. 같은 판이 이미 있으면(409 APP0010) 3으로 끝낸다.
"""

import glob
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
import uuid


def apksigner() -> str:
    sdk = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT") or ""
    found = sorted(
        glob.glob(os.path.join(sdk, "build-tools", "*", "apksigner")),
        key=lambda p: [int(x) if x.isdigit() else 0 for x in re.split(r"[.-]", p.split(os.sep)[-2])],
    )
    if not found:
        sys.exit("apksigner 없음(ANDROID_HOME/build-tools)")
    return found[-1]


def cert_sha256(apk: str) -> str:
    out = subprocess.run(  # noqa: S603 — 고정 인자
        [apksigner(), "verify", "--print-certs", apk], capture_output=True, text=True, check=True
    ).stdout
    m = re.search(r"Signer #1 certificate SHA-256 digest:\s*([0-9a-fA-F]{64})", out)
    if not m:
        sys.exit("서명 지문을 읽지 못함(서명되지 않은 APK?)")
    return m.group(1).upper()


def main() -> int:
    apk, url, code, name, commit = sys.argv[1:6]
    secret = os.environ.get("DANA_INTERNAL_SECRET", "")
    if not secret:
        sys.exit("DANA_INTERNAL_SECRET 없음")
    with open(apk, "rb") as f:
        data = f.read()
    fp = cert_sha256(apk)
    fields = {
        "version_code": code,
        "version_name": name,
        "sha256": hashlib.sha256(data).hexdigest(),
        "cert_sha256": fp,
        "git_sha": commit[:7],
        # 페이지 '이번 판에서 바뀐 것'은 관리자가 공개할 때 적는다(커밋 글을 공개 페이지에 내지 않음)
        "notes": "",
    }
    boundary = uuid.uuid4().hex
    parts = [
        f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items()
    ]
    parts.append(
        (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="DANA_{name}.apk"\r\n'
            "Content-Type: application/vnd.android.package-archive\r\n\r\n"
        ).encode()
        + data
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode())
    req = urllib.request.Request(
        url.rstrip("/") + "/internal/app/releases",
        data=b"".join(parts),
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}", "X-Dana-Internal": secret},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            print(f"APK 판 {code} 대기로 올림({r.status}) · 크기 {len(data) / 1_000_000:.1f}MB", file=sys.stderr)
    except urllib.error.HTTPError as e:
        body = e.read().decode(errors="replace")
        code_ = (json.loads(body) if body.startswith("{") else {}).get("code", "")
        if code_ == "APP0010":
            print(f"APK 판 {code}는 이미 있음", file=sys.stderr)
            print(fp)
            return 3
        sys.exit(f"APK 올리기 실패 {e.code} {code_}")
    print(fp)
    return 0


if __name__ == "__main__":
    sys.exit(main())
