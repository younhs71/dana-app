#!/usr/bin/env bash
# 다나(구앱 다온케어에서 가져옴) GitHub Actions 자체 러너 설치 (Ubuntu 22.04/24.04, WSL2 Ubuntu 포함, x86_64)
#
#   bash scripts/setup-runner.sh
#
# 하는 일: ① 필요한 패키지·Docker ② KVM 권한(에뮬레이터 DB 이전 시험용) ③ 안드로이드 SDK
#          ④ 러너 내려받기·등록(라벨 RUNNER_LABEL, 기본 dana-ci)·서비스 등록
# 등록 토큰은 GitHub 저장소 Settings → Actions → Runners → New self-hosted runner 화면에 나오는 값을
# 실행 중에 붙여 넣는다(화면에 보이지 않게 읽고, 파일·로그에 남기지 않는다. 1시간 뒤 만료).
# 다시 실행해도 된다(이미 있는 것은 건너뜀). 자세한 안내: docs/self-hosted-runner.md
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/younhs71/dana-app}"
LABEL="${RUNNER_LABEL:-dana-ci}"
# 같은 PC에 러너를 여럿 둘 때는 이름이 달라야 한다(같으면 --replace로 앞 러너를 덮어씀)
NAME="${RUNNER_NAME:-$(hostname)-$LABEL}"
RUNNER_DIR="${RUNNER_DIR:-$HOME/actions-runner-$LABEL}"
SDK_DIR="${ANDROID_SDK_DIR:-/opt/android-sdk}"
# 안드로이드 명령줄 도구 zip. 비우면 구글 SDK 목록에서 최신 번호를 찾는다(못 찾으면 아래 기본값, 2026-11 확인)
CMDLINE_TOOLS_ZIP="${CMDLINE_TOOLS_ZIP:-}"
CMDLINE_TOOLS_DEFAULT="commandlinetools-linux-16111833_latest.zip"
SDK_PACKAGES=(
  "platform-tools"
  "platforms;android-36"
  "build-tools;36.0.0"
  "emulator"
  "system-images;android-34;google_apis;x86_64"   # ci.yml migration-test와 같은 이미지
)

say() { printf '\n== %s\n' "$*"; }
die() { printf '오류: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -ne 0 ] || die "root가 아닌 일반 사용자로 실행하세요(러너는 root로 돌리지 않는다). sudo 권한만 있으면 된다"
[ "$(uname -m)" = "x86_64" ] || die "x86_64 기계만 지원합니다(에뮬레이터 x86_64 이미지 때문)"
command -v apt-get >/dev/null || die "Ubuntu(apt)용 스크립트입니다"
IS_WSL=0
grep -qi microsoft /proc/version 2>/dev/null && IS_WSL=1
HAS_SYSTEMD=0
[ -d /run/systemd/system ] && HAS_SYSTEMD=1
if [ "$IS_WSL" = 1 ]; then
  case "$PWD" in /mnt/*) die "WSL에서는 저장소를 리눅스 쪽 폴더(예: ~/dana-app)에 받아 실행하세요(/mnt/c 아래는 느리고 권한 문제가 생김)";; esac
  [ "$HAS_SYSTEMD" = 1 ] || die "WSL systemd가 꺼져 있습니다. /etc/wsl.conf에 [boot] systemd=true 를 넣고, 윈도 PowerShell에서 wsl --shutdown 뒤 다시 실행하세요 (docs/self-hosted-runner.md)"
fi

say "1/4 패키지 설치"
sudo apt-get update -y
# gh: APK 릴리스 올리기·배포 메일 단계가 쓴다(2026-12-03 데스크탑에서 빠져 실패)
sudo apt-get install -y git curl unzip zip jq openssl python3 ca-certificates cpu-checker gh
# server.yml 시험의 Postgres 서비스 컨테이너용. Docker Desktop이 WSL에 연결해 둔 docker 명령(command -v로 보임)은
# Docker Desktop이 꺼지면 못 쓰고 docker 그룹도 없으므로, 이 배포판 안에 docker.io 패키지를 직접 설치한다
if ! dpkg -s docker.io >/dev/null 2>&1; then
  sudo apt-get install -y docker.io
fi
getent group docker >/dev/null || sudo groupadd docker
sudo usermod -aG docker "$USER"
# server.yml 배포 작업을 자체 러너에서 돌릴 때 필요한 Azure CLI (로그인은 워크플로가 OIDC로 한다)
# 다나 배포 작업은 GitHub 러너에서 돌아 Azure CLI가 꼭 필요하지는 않다. 스크립트가 있고 az가 없을 때만 설치
if ! command -v az >/dev/null && [ -f "$(dirname "$0")/install-azure-cli.sh" ]; then bash "$(dirname "$0")/install-azure-cli.sh"; fi

say "2/4 KVM 권한 (에뮬레이터)"
if [ -e /dev/kvm ]; then
  echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules >/dev/null
  sudo udevadm control --reload-rules 2>/dev/null || true
  sudo udevadm trigger --name-match=kvm 2>/dev/null || true
  getent group kvm >/dev/null && sudo usermod -aG kvm "$USER"
  sudo chmod 666 /dev/kvm || true
  # WSL은 켤 때마다 /dev/kvm 권한이 되돌아갈 수 있어 부팅 때 다시 맞춘다
  if [ "$HAS_SYSTEMD" = 1 ]; then
    sudo tee /etc/systemd/system/daon-kvm-perm.service >/dev/null <<'UNIT'
[Unit]
Description=DaonCare runner: /dev/kvm permission
ConditionPathExists=/dev/kvm

[Service]
Type=oneshot
ExecStart=/bin/chmod 666 /dev/kvm

[Install]
WantedBy=multi-user.target
UNIT
    sudo systemctl daemon-reload
    sudo systemctl enable --now daon-kvm-perm.service >/dev/null 2>&1 || true
  fi
  kvm-ok || true
elif [ "$IS_WSL" = 1 ]; then
  echo "경고: WSL에 /dev/kvm이 없습니다. Windows 11인지, BIOS 가상화(VT-x/AMD-V)가 켜졌는지,"
  echo "      윈도 사용자 폴더의 .wslconfig 에 [wsl2] nestedVirtualization=true 가 있는지 확인하세요(scripts/wsl-keepalive.ps1이 넣어 줌)."
  echo "      KVM 없이도 앱 빌드·서버 시험은 되지만 DB 이전 시험(migration-test)은 실패합니다."
else
  echo "경고: /dev/kvm이 없습니다. BIOS 가상화(VT-x/AMD-V)를 켜거나, Azure VM이면 중첩 가상화를 지원하는 크기를 쓰세요."
  echo "      KVM 없이도 앱 빌드·서버 시험은 되지만 DB 이전 시험(migration-test)은 실패합니다."
fi

say "3/4 안드로이드 SDK ($SDK_DIR)"
if [ ! -x "$SDK_DIR/cmdline-tools/latest/bin/sdkmanager" ]; then
  sudo mkdir -p "$SDK_DIR" && sudo chown "$USER" "$SDK_DIR"
  if [ -z "$CMDLINE_TOOLS_ZIP" ]; then
    CMDLINE_TOOLS_ZIP=$(curl -fsSL https://dl.google.com/android/repository/repository2-3.xml \
      | grep -o 'commandlinetools-linux-[0-9]*_latest.zip' | sort -t- -k3 -n | tail -1 || true)
    CMDLINE_TOOLS_ZIP="${CMDLINE_TOOLS_ZIP:-$CMDLINE_TOOLS_DEFAULT}"
  fi
  tmp=$(mktemp -d)
  curl -fL --retry 3 -o "$tmp/tools.zip" "https://dl.google.com/android/repository/$CMDLINE_TOOLS_ZIP" \
    || die "명령줄 도구를 받지 못했습니다. CMDLINE_TOOLS_ZIP 값을 최신 번호로 바꿔 다시 실행하세요"
  unzip -q "$tmp/tools.zip" -d "$tmp"
  mkdir -p "$SDK_DIR/cmdline-tools"
  rm -rf "$SDK_DIR/cmdline-tools/latest"
  mv "$tmp/cmdline-tools" "$SDK_DIR/cmdline-tools/latest"
  rm -rf "$tmp"
fi
SDKM="$SDK_DIR/cmdline-tools/latest/bin/sdkmanager"
# sdkmanager는 Java가 필요하다. 없으면 설치(작업에서는 setup-java가 Java 21을 따로 준비)
command -v java >/dev/null || sudo apt-get install -y openjdk-21-jre-headless || sudo apt-get install -y openjdk-17-jre-headless
yes | "$SDKM" --sdk_root="$SDK_DIR" --licenses >/dev/null || true
"$SDKM" --sdk_root="$SDK_DIR" "${SDK_PACKAGES[@]}"

say "4/4 러너 ($RUNNER_DIR, 라벨 $LABEL)"
mkdir -p "$RUNNER_DIR"
cd "$RUNNER_DIR"
if [ ! -x ./config.sh ]; then
  VER=$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest | jq -r .tag_name | sed 's/^v//')
  [ -n "$VER" ] && [ "$VER" != "null" ] || die "러너 최신 버전을 알 수 없습니다"
  curl -fL --retry 3 -o runner.tgz "https://github.com/actions/runner/releases/download/v${VER}/actions-runner-linux-x64-${VER}.tar.gz"
  tar xzf runner.tgz && rm runner.tgz
fi

# 작업에서 쓰는 환경 값(비밀 아님). 한글 시험 이름 때문에 UTF-8을 고정한다
cat > .env <<EOF
ANDROID_HOME=$SDK_DIR
ANDROID_SDK_ROOT=$SDK_DIR
LANG=C.UTF-8
LC_ALL=C.UTF-8
EOF

if [ ! -f .runner ]; then
  # 붙여 넣기: Windows Terminal은 Ctrl+Shift+V 또는 마우스 오른쪽 클릭(Ctrl+V는 안 들어가는 창이 있다)
  REG=""
  for try in 1 2 3; do
    echo "GitHub 화면의 등록 토큰을 붙여 넣고 Enter (화면에 보이지 않음, 붙여 넣기는 Ctrl+Shift+V 또는 오른쪽 클릭):"
    read -rs REG </dev/tty || true
    echo
    REG="$(printf '%s' "$REG" | tr -d '[:space:]')"
    [ -n "$REG" ] && { echo "토큰 ${#REG}글자를 받았습니다(값은 표시하지 않음)"; break; }
    echo "토큰이 비었습니다. 다시 붙여 넣어 주세요 ($try/3)"
  done
  [ -n "$REG" ] || die "토큰이 비었습니다. GitHub Runners 화면의 --token 뒤 값만 복사했는지 확인하세요(1시간 뒤 만료)"
  ./config.sh --unattended --replace --url "$REPO_URL" --token "$REG" \
    --name "$NAME" --labels "$LABEL" --work _work
  unset REG
else
  echo "이미 등록된 러너입니다(.runner 있음). 다시 등록하려면 ./config.sh remove 뒤 이 스크립트를 다시 실행"
fi

if [ "$HAS_SYSTEMD" = 1 ]; then
  sudo ./svc.sh install "$USER" >/dev/null 2>&1 || true
  sudo ./svc.sh stop >/dev/null 2>&1 || true   # 새 그룹(docker·kvm)과 .env를 읽도록 다시 시작
  sudo ./svc.sh start
  sudo ./svc.sh status | head -5 || true
else
  echo "systemd가 없습니다. 러너를 켜려면: cd $RUNNER_DIR && ./run.sh"
fi

cat <<EOF

설치 끝. 남은 일 (GitHub 화면에서):
  1) dana-app Settings → Actions → Runners 에 '$NAME'(라벨 $LABEL)이 Idle(초록)인지 확인
  2) Variables: 에뮬레이터 러너면 EMU_RUNNER = 그 라벨, 시험·빌드 러너면 CI_RUNNER = 그 라벨
러너 PC를 오래 끌 때는 CI_RUNNER 변수를 지우면 다시 GitHub 러너(무료 분량)를 쓴다.
EOF
if [ "$IS_WSL" = 1 ]; then
  echo
  echo "WSL은 창을 모두 닫으면 꺼지고, systemd 서비스만으로는 계속 켜져 있지 않습니다."
  echo "윈도 PowerShell에서 scripts/wsl-keepalive.ps1 을 한 번 실행해 두세요(로그인할 때 WSL을 숨은 채 켜 둠)."
fi
