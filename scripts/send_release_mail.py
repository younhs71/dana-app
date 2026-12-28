#!/usr/bin/env python3
"""배포 APK를 메일로 보낸다 (CI 전용).

필요한 값은 GitHub 저장소 설정에서 팀장님이 등록한다. 코드·문서에는 값을 두지 않는다.
  Secrets   RELEASE_MAIL_USER          보내는 Gmail 주소
            RELEASE_MAIL_APP_PASSWORD  그 계정의 앱 비밀번호(2단계 인증 필요)
  Secrets   RELEASE_MAIL_TO            받는 주소, 쉼표로 구분 (Variables는 공개 기록에 찍히므로 쓰지 않는다)
DOWNLOAD_LINK 환경 변수가 있으면 다나 받는 곳(/download, 자체배포 설계서 v4.1 D-7)으로 안내하고 첨부하지 않는다.
  이때 새 판은 서버에 '대기'로만 올라가 있어 관리자 웹 F2-4에서 공개해야 페이지에 나온다(메일이 그 알림을 겸함).
DRIVE_LINK 환경 변수가 있으면 드라이브 다운로드 링크로 안내하고 첨부하지 않는다(옛 방식).
없으면 GitHub 릴리스 링크로 안내한다(Gmail은 APK 첨부를 거절하므로 첨부는 시도 후 링크로 다시 보냄).
값이 없으면 발송을 건너뛰고 성공으로 끝낸다(빌드는 실패시키지 않는다).

배포 노트: docs/release-notes/v{버전}.md 가 있으면 '바뀐 점'·'확인할 것'·'알려진 한계'를 메일에 넣는다.
없으면 커밋 목록과 기본 확인 항목으로 대신한다. 새 버전을 올릴 때 이 파일을 함께 쓴다.

사용: send-release-mail.py <apk 경로> <버전> <날짜> <커밋> <빌드 번호>
"""

import os
import smtplib
import subprocess
import sys
from email.message import EmailMessage

MAX_ATTACH_MB = 24

DEFAULT_CHECKS = """- [ ] 앱이 열리고 대화 화면까지 가는지
- [ ] 약 시간에 알람이 울리고, 알림에서 바로 '먹었어요'가 눌리는지
- [ ] 약봉투 찍기로 약 이름이 읽히는지"""


def release_notes(version: str) -> dict[str, str]:
    """docs/release-notes/v{version}.md 를 '## 제목' 단위로 나눈다"""
    path = os.path.join(os.path.dirname(__file__), "..", "docs", "release-notes", f"v{version}.md")
    if not os.path.exists(path):
        return {}
    sections: dict[str, list[str]] = {}
    current = None
    with open(path, encoding="utf-8") as f:
        for line in f:
            if line.startswith("## "):
                current = line[3:].strip()
                sections[current] = []
            elif current:
                sections[current].append(line.rstrip())
    return {k: "\n".join(v).strip() for k, v in sections.items() if "\n".join(v).strip()}


def main() -> int:
    apk, version, day, commit, run = sys.argv[1:6]
    user = os.environ.get("MAIL_USER", "").strip()
    secret = os.environ.get("MAIL_APP_PASSWORD", "").strip()
    to = [a.strip() for a in os.environ.get("MAIL_TO", "").split(",") if a.strip()]
    missing = [
        n
        for n, v in (
            ("RELEASE_MAIL_USER(Secret)", user),
            ("RELEASE_MAIL_APP_PASSWORD(Secret)", secret),
            ("RELEASE_MAIL_TO(Secret)", to),
        )
        if not v
    ]
    if missing:
        # 값은 출력하지 않고, 비어 있는 항목 이름만 알린다
        print("::notice::배포 메일 설정이 비어 있어 발송을 건너뜁니다: " + ", ".join(missing))
        return 0

    size_mb = os.path.getsize(apk) / 1_048_576
    commits = subprocess.run(  # noqa: S603 — 고정 git 인자
        ["git", "log", "--pretty=- %s", f"{os.environ.get('BEFORE_SHA', '')}..HEAD"]
        if os.environ.get("BEFORE_SHA")
        else ["git", "log", "-1", "--pretty=- %s"],
        capture_output=True,
        text=True,
    ).stdout.strip()
    # CI 봇의 자동 커밋(스키마·wrapper)은 빼고 보여 준다
    commits = (
        "\n".join(ln for ln in commits.splitlines() if "[skip ci]" not in ln and "CI 자동" not in ln)
        or "- (커밋 정보 없음)"
    )
    notes = release_notes(version)
    changes = notes.get("바뀐 점", commits)
    checks = notes.get("확인할 것", DEFAULT_CHECKS)
    limits = notes.get("알려진 한계", "")
    repo = os.environ.get("GITHUB_REPOSITORY", "")

    download = os.environ.get("DOWNLOAD_LINK", "").strip()
    drive = download or os.environ.get("DRIVE_LINK", "").strip()
    link = drive or f"https://github.com/{repo}/releases/tag/debug-latest"
    auto = os.environ.get("DANA_AUTO_PUBLISH", "off").strip().lower() not in ("off", "0", "false", "no", "")
    how = (
        "(다나 받는 곳입니다. 이 판은 CI가 자동으로 공개했습니다. 관리자 웹 > 배포 > APK 판에서 중지할 수 있습니다)"
        if download and auto
        else "(다나 받는 곳입니다. 이 판은 '대기'로 올라가 있어, "
        "관리자 웹 > 배포 > APK 판에서 '공개'를 눌러야 여기에 나옵니다)"
        if download
        else "(구글 드라이브 링크입니다. 링크는 늘 같고 내용만 최신본으로 바뀝니다. 열어서 다운로드를 누릅니다)"
        if drive
        else "(GitHub에 로그인한 상태에서 Assets의 APK를 받습니다)"
    )
    limits_block = f"\n■ 알려진 한계\n{limits}\n" if limits else ""
    intro = (
        "다나 새 판이 공개되었습니다. 아래 받는 곳에서 받을 수 있습니다."
        if download and auto
        else "다나 새 판이 '대기'로 올라왔습니다. 관리자 웹에서 확인 뒤 공개해 주세요."
        if download
        else "다나 새 빌드가 배포되었습니다."
    )
    body = f"""{intro}

버전: v{version} (빌드 {run})
날짜: {day}
파일: {os.path.basename(apk)} ({size_mb:.1f}MB)

■ 바뀐 점
{changes}

■ 설치 방법
1. 아래 링크를 폰에서 엽니다.
   {link}
   {how}
2. 오른쪽 위 ⋮(더보기) 또는 아래쪽 '다운로드'를 눌러 받습니다.
3. 알림창이나 '내 파일 > 다운로드'에서 받은 APK를 누릅니다.
4. "출처를 알 수 없는 앱" 안내가 나오면 '설정'에서 이 출처 허용을 켜고 돌아와 '설치' 또는 '업데이트'를 누릅니다.
   갤럭시에서 막히면: 설정 > 보안 및 개인정보 보호 > 자동 차단을 잠시 끄고 설치한 뒤 다시 켭니다.
5. 기존 다나 앱 위에 덮어 설치되며 기록은 그대로 남습니다(다온케어 앱과는 다른 앱이라 따로 깔립니다).
   "앱이 설치되지 않았습니다"가 나오면 지우기 전에 클로이에게 알려 주세요.
6. 앱을 열고, 알림·정확한 알람 권한 안내가 나오면 허용합니다.

■ 확인할 것 (결과를 알려 주세요)
{checks}
{limits_block}
■ 참고: 이번 빌드의 커밋
{commits}

커밋 {commit} · 이 메일은 GitHub CI가 자동으로 보냈습니다.
"""
    subject = f"[다나] v{version} 배포 ({day}, {commit})"

    def build(attach: bool) -> EmailMessage:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = user
        msg["To"] = ", ".join(to)
        msg.set_content(
            body if (attach or drive) else body + "\n※ 메일 서버가 설치 파일 첨부를 허용하지 않아 링크로 안내합니다.\n"
        )
        if attach:
            with open(apk, "rb") as f:
                msg.add_attachment(
                    f.read(),
                    maintype="application",
                    subtype="vnd.android.package-archive",
                    filename=os.path.basename(apk),
                )
        return msg

    attached = not drive and size_mb <= MAX_ATTACH_MB and os.environ.get("MAIL_ATTACH", "1") == "1"
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=60) as s:
        s.login(user, secret)
        try:
            s.send_message(build(attached))
        except smtplib.SMTPDataError as e:
            # Gmail은 APK 첨부를 보안상 거절한다(552). 첨부 없이 링크로 다시 보낸다
            if not attached:
                raise
            print(f"::warning::첨부가 거절되어 링크로 다시 보냅니다 ({e.smtp_code})")
            attached = False
            s.send_message(build(False))
    how_sent = (
        "예"
        if attached
        else ("아니오(받는 곳 링크)" if download else "아니오(드라이브 링크)" if drive else "아니오(GitHub 링크)")
    )
    print(f"배포 메일 발송: 수신 {len(to)}명, 첨부 {how_sent}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
