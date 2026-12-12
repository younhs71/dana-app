"""DB-06 초기 적재 · 공지 · 홈 배너 · 문서 판 견본(B6, 관리자 웹 전까지 이 스크립트로 넣는다).

여러 번 돌려도 같은 결과(고정 id, 있으면 고침). 공지 · 배너 글은 견본이라 실제 운영 때 고쳐 쓴다.
실명 · 실제 병명 · 실제 약 이름은 쓰지 않는다.

쓰는 법(apps/server):
    DANA_DATABASE_URL=sqlite:///dana.db PYTHONPATH=. python scripts/seed_notices.py
    원격 DB는 --allow-remote 를 붙여야 돈다.
"""

import argparse
import os
import sys
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from dana import db, legal
from dana.access import bypass
from dana.models import Banner, Notice, PolicyDoc

NS = uuid.uuid5(uuid.NAMESPACE_URL, "dana/seed/notices")


def sid(key: str) -> str:
    return str(uuid.uuid5(NS, key))


def seed(s: Session, now: datetime | None = None) -> dict[str, int]:
    now = now or datetime.now(UTC)
    notices = [
        {
            "key": "maint",
            "title": "12월 20일 새벽 점검 안내",
            "body": (
                "12월 20일 새벽 2시~4시에 점검이 있어요.\n서버를 더 튼튼하게 고치는 점검이에요.\n"
                "· 점검 중에도 약 알람은 폰에서 그대로 울려요\n"
                "· 그 사이 적은 기록은 폰에 두었다가 점검이 끝나면 가족 폰에 보내요\n"
                "· 가족 폰에는 조금 늦게 보일 수 있어요\n궁금한 점은 더보기 › 도움·문의에서 물어봐 주세요."
            ),
            "important": True,
            "pinned": True,
            "starts_at": now - timedelta(days=1),
        },
        {
            "key": "policy",
            "title": "개인정보 처리방침이 바뀌어요",
            "body": "개인정보 처리방침 새 판이 나왔어요. 더보기 › 앱 정보에서 바뀐 부분을 볼 수 있어요.",
            "important": False,
            "pinned": False,
            "link": "X14c",
            "starts_at": now - timedelta(days=2),
        },
        {
            "key": "release",
            "title": "다나 새 판이 나왔어요",
            "body": "약봉투 사진으로 약을 적는 길이 더 쉬워졌어요.",
            "important": False,
            "pinned": False,
            "starts_at": now - timedelta(days=7),
        },
    ]
    for n in notices:
        row = s.get(Notice, sid("notice/" + n["key"]))
        if row is None:
            row = Notice(id=sid("notice/" + n["key"]))
            s.add(row)
        row.title, row.body, row.important, row.pinned = n["title"], n["body"], n["important"], n["pinned"]
        row.link = n.get("link", "")
        row.starts_at, row.ends_at, row.published, row.updated_at = n["starts_at"], None, True, now
    banner = s.get(Banner, sid("banner/photo"))
    if banner is None:
        banner = Banner(id=sid("banner/photo"))
        s.add(banner)
    banner.kind, banner.title, banner.sub = "app", "약봉투 사진으로 약 적기", "찍으면 이름 · 시간을 읽어 드려요"
    banner.link, banner.starts_at, banner.ends_at, banner.ord, banner.status = (
        "MN1",
        now - timedelta(days=1),
        None,
        0,
        "on",
    )
    for kind in legal.KINDS:  # 첫 판은 dana/legal/*.md. 새 판은 운영 때 policy_doc에 줄을 더한다
        d = legal.load(kind)
        doc = s.get(PolicyDoc, sid(f"doc/{kind}/{d['version']}"))
        if doc is None:
            doc = PolicyDoc(id=sid(f"doc/{kind}/{d['version']}"), kind=kind, version=d["version"], created_at=now)
            s.add(doc)
        doc.effective, doc.title, doc.body, doc.changes, doc.reconsent_required = (
            d["effective"] or now.strftime("%Y-%m-%d"),
            d["title"],
            d["body"],
            "",
            False,
        )
    s.flush()
    return {"notice": len(notices), "banner": 1, "policy_doc": len(legal.KINDS)}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--allow-remote", action="store_true")
    args = ap.parse_args()
    url = os.environ.get("DANA_DATABASE_URL", "")
    if not url.startswith("sqlite") and not args.allow_remote:
        sys.exit("원격 DB입니다. 정말 넣으려면 --allow-remote 를 붙이세요.")
    with db.session_factory()() as s, bypass(s):
        print(seed(s))
        s.commit()


if __name__ == "__main__":
    main()
