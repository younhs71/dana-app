"""화면 묶음 만들기·서명·등록 (CI web 작업).

  python scripts/web_bundle.py --dist apps/mobile/web/dist --version N --min-bridge B [--upload URL]

- dist 폴더를 zip으로 묶고(파일 순서·시각 고정 → 같은 내용이면 같은 sha256) SHA-256을 낸다.
- 서명 키(Ed25519 개인키, PEM)는 환경 변수 DANA_WEB_SIGNING_KEY로만 받는다(GitHub Secret). 파일로 쓰지 않는다.
- --upload를 주면 /internal/app/web-bundles 로 올린다(DANA_INTERNAL_SECRET 머리글).
서명 내용은 서버(dana/bundles.py)·앱(BundleVerifier.kt)과 같다: "dana-web:{version}:{sha256}:{min_bridge}"
"""

import argparse
import base64
import hashlib
import io
import os
import sys
import urllib.request
import uuid
import zipfile
from pathlib import Path

MAX_BYTES = 10_000_000


def build_zip(dist: Path) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted(x for x in dist.rglob("*") if x.is_file()):
            info = zipfile.ZipInfo(p.relative_to(dist).as_posix(), date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, p.read_bytes())
    return buf.getvalue()


def sign(message: bytes) -> str:
    from cryptography.hazmat.primitives.serialization import load_pem_private_key

    pem = os.environ.get("DANA_WEB_SIGNING_KEY", "").encode()
    if not pem:
        sys.exit("DANA_WEB_SIGNING_KEY 없음")
    return base64.b64encode(load_pem_private_key(pem, password=None).sign(message)).decode()


def upload(url: str, fields: dict, data: bytes) -> None:
    secret = os.environ.get("DANA_INTERNAL_SECRET", "")
    if not secret:
        sys.exit("DANA_INTERNAL_SECRET 없음")
    boundary = uuid.uuid4().hex
    parts = []
    for k, v in fields.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    file_head = (
        f"--{boundary}\r\n"
        'Content-Disposition: form-data; name="file"; filename="web.zip"\r\n'
        "Content-Type: application/zip\r\n\r\n"
    )
    parts.append(file_head.encode() + data + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    req = urllib.request.Request(
        url.rstrip("/") + "/internal/app/web-bundles",
        data=b"".join(parts),
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}", "X-Dana-Internal": secret},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        print("등록", r.status)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dist", required=True)
    ap.add_argument("--version", type=int, required=True)
    ap.add_argument("--min-bridge", type=int, required=True)
    ap.add_argument("--upload")
    ap.add_argument("--out")
    a = ap.parse_args()
    dist = Path(a.dist)
    if not (dist / "index.html").is_file():
        sys.exit("dist/index.html 없음")
    data = build_zip(dist)
    if len(data) > MAX_BYTES:
        sys.exit(f"묶음이 너무 큼: {len(data)} 바이트")
    sha = hashlib.sha256(data).hexdigest()
    print(f"web {a.version} · bridge {a.min_bridge} · {len(data)} 바이트 · sha256 {sha}")
    if a.out:
        Path(a.out).write_bytes(data)
    if a.upload:
        sig = sign(f"dana-web:{a.version}:{sha}:{a.min_bridge}".encode())
        upload(a.upload, {"version": a.version, "min_bridge": a.min_bridge, "sha256": sha, "signature": sig}, data)


if __name__ == "__main__":
    main()
