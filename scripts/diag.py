#!/usr/bin/env python3
"""진단 조회 부르기: 정해진 조회를 Actions(diag)로 돌리고 암호화된 결과를 받아 푼다. 표준 라이브러리 + gh · openssl만.

  python3 scripts/diag.py link R-1220-04 --reason 'R-1220-04 원인'
  python3 scripts/diag.py server --days 2 --reason '오류 건수'
  python3 scripts/diag.py azure 2026-12-26T00:10/00:40 --reason '서버 멈춤 원인'   (한국 시각, 비우면 --days)

여는 열쇠는 임시 폴더에 만들고 끝나면 지운다. 결과는 화면에만 낸다 — 저장소 · PR · 이슈 · 메모리에 옮기지 않는다.
"""

import argparse
import base64
import gzip
import json
import re
import secrets
import subprocess
import sys
import tempfile
import time
from pathlib import Path

REPO = "younhs71/dana-app"
QUERIES = ("families", "link", "sync", "dose", "notify", "chat", "ticket", "server", "shared", "azure")


def sh(*cmd: str, stdin: bytes | None = None) -> bytes:
    r = subprocess.run(cmd, input=stdin, capture_output=True, check=False)
    if r.returncode:
        sys.exit(f"{cmd[0]} 실패: {r.stderr.decode(errors='replace').strip()[:500]}")
    return r.stdout


def api(path: str) -> dict:
    return json.loads(sh("gh", "api", f"repos/{REPO}/{path}"))


def wait_run(rid: str, limit_s: int) -> dict:
    end = time.monotonic() + limit_s
    while time.monotonic() < end:
        time.sleep(5)
        runs = api("actions/workflows/diag.yml/runs?event=repository_dispatch&per_page=20")["workflow_runs"]
        run = next((r for r in runs if r["display_title"] == f"diag {rid}"), None)
        if run and run["status"] == "completed":
            return run
    sys.exit(f"{limit_s}초 안에 끝나지 않음(실행 이름: diag {rid})")


def decrypt(log: str, key: Path, cert: Path) -> bytes:
    lines = [re.sub(r"^\S+Z ", "", x.lstrip("\ufeff")).strip() for x in log.splitlines()]
    try:
        # 명령 글 자체에도 같은 표시가 찍히므로 줄 전체가 표시와 같은 것만 본다
        a, b = lines.index("-----DIAG BEGIN-----"), lines.index("-----DIAG END-----")
    except ValueError:
        sys.exit("결과가 로그에 없음 — 실행 로그를 볼 것")
    cms = base64.b64decode("".join(lines[a + 1 : b]))
    cmd = ("openssl", "cms", "-decrypt", "-binary", "-inform", "DER", "-inkey", str(key), "-recip", str(cert))
    return gzip.decompress(sh(*cmd, stdin=cms))


def show(out: dict) -> None:
    print(json.dumps({k: v for k, v in out.items() if k != "tables"}, ensure_ascii=False))
    for name, rows in out.get("tables", {}).items():
        print(f"\n## {name} ({len(rows)})")
        for r in rows:
            print(json.dumps({k: v for k, v in r.items() if v is not None}, ensure_ascii=False))


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("query", choices=QUERIES)
    p.add_argument("target", nargs="?", default="", help="문의번호 R-/Q- · 가구 H- · 사람/기기 번호 앞 8자 · azure는 때")
    p.add_argument("--days", type=int, default=7)
    p.add_argument("--reason", required=True, help="감사 이력에 남는 이유(이름 · 약 이름 없이)")
    p.add_argument("--wait", type=int, default=240)
    a = p.parse_args()
    rid = secrets.token_hex(6)
    with tempfile.TemporaryDirectory() as d:
        key, cert = Path(d, "key.pem"), Path(d, "cert.pem")
        sh(
            "openssl", "req", "-x509", "-newkey", "rsa:3072", "-nodes", "-days", "2",
            "-subj", "/CN=dana-diag", "-keyout", str(key), "-out", str(cert),
        )  # fmt: skip
        payload = {"rid": rid, "query": a.query, "target": a.target, "days": a.days, "reason": a.reason}
        body = {"event_type": "diag", "client_payload": payload | {"cert": cert.read_text()}}
        sh("gh", "api", f"repos/{REPO}/dispatches", "--input", "-", stdin=json.dumps(body).encode())
        run = wait_run(rid, a.wait)
        job = api(f"actions/runs/{run['id']}/jobs")["jobs"][0]
        log = sh("gh", "api", f"repos/{REPO}/actions/jobs/{job['id']}/logs").decode(errors="replace")
        out = json.loads(decrypt(log, key, cert))
    show(out)
    if run["conclusion"] != "success":
        sys.exit(1)


if __name__ == "__main__":
    main()
