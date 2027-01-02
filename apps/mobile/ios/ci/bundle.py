"""시뮬레이터 시험용 새 화면 묶음: 방금 지은 dist를 한 번 쓰고 버릴 열쇠로 서명해 맥 안 시험 서버에 넣고, 공개키를 찍는다.

쓰는 법(build.sh): python bundle.py <dist>. DANA_DATABASE_URL · DANA_BUNDLE_DIR가 시험 서버 것이어야 한다.
첫 아이폰 앱이 새 화면을 받다 멈춘 것을 시험이 못 본 까닭은 시험 앱에 공개키가 없어 받기가 꺼져 있었기 때문이다.
"""

import base64
import hashlib
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
sys.path[:0] = [str(ROOT / "apps/server"), str(ROOT / "scripts")]

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey  # noqa: E402
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat  # noqa: E402

VERSION = 7

if not os.environ["DANA_DATABASE_URL"].startswith("sqlite:"):
    sys.exit("시험 서버(SQLite)에만 쓴다")

from dana import bundles  # noqa: E402
from dana.db import session_factory  # noqa: E402
from dana.models import WebBundle  # noqa: E402
from web_bundle import build_zip  # noqa: E402

key = Ed25519PrivateKey.generate()
data = build_zip(Path(sys.argv[1]))
sha = hashlib.sha256(data).hexdigest()
sig = base64.b64encode(key.sign(f"dana-web:{VERSION}:{sha}:1".encode())).decode()
bundles.store().put(VERSION, data)
with session_factory()() as db:
    db.merge(WebBundle(version=VERSION, sha256=sha, min_bridge=1, signature=sig, size=len(data)))
    db.commit()
print(base64.b64encode(key.public_key().public_bytes(Encoding.DER, PublicFormat.SubjectPublicKeyInfo)).decode())
