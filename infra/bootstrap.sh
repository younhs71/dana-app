#!/usr/bin/env bash
# 다나 첫 배포(한 번만). Azure Cloud Shell(Bash)에서 팀장이 실행한다.
#
#   bash <(curl -fsSL https://raw.githubusercontent.com/younhs71/dana-app/main/infra/bootstrap.sh)
#
# 하는 일(다시 돌려도 안전):
#  1) GitHub 로그인(브라우저에 코드 입력) — 저장소 변수·비밀값을 넣기 위해
#  2) 구앱 배포 앱 등록에 dana-app(main) 연결(페더레이션 자격 증명, 비밀번호 없음)
#  3) 같이 쓰는 자원 찾기(Container Apps 환경·PostgreSQL·Storage·Registry)
#  4) 비밀값 만들기 → GitHub Secrets로 바로(화면·파일에 남기지 않음)
#     내부 비밀(매번 새로), 화면 묶음 서명 키·APK 서명 키(없을 때만 — 바꾸면 폰에 깐 앱이 못 받음)
#  5) 인프라(Bicep) → DB 권한(dana-api-id) → 서버 이미지 → 다시 배포(포트 8000) → /healthz 확인
#  6) GitHub Variables(식별자·주소·공개값) + DANA_DEPLOY=on → CI 한 번 돌려 APK 만들기
#
# 비밀값은 이 파일·로그·문서에 적지 않는다. 식별자(구독·테넌트·클라이언트 id)는 비밀이 아니지만 저장소 변수에만 둔다.
set -euo pipefail

REPO="${REPO:-younhs71/dana-app}"
RG="${RG:-rg-daoncare-dev}"
APP_NAME="${APP_NAME:-daoncare-github-deploy}"
WORK="$(mktemp -d)"
FW_RULE="dana-bootstrap-cloudshell"
PG=""

step() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
cleanup() {
  [ -n "$PG" ] && az postgres flexible-server firewall-rule delete -g "$RG" --server-name "$PG" --name "$FW_RULE" --yes -o none 2>/dev/null || true
  rm -rf "$WORK"
}
trap cleanup EXIT

step "0. Azure 계정 확인"
SUB=$(az account show --query id -o tsv)
TENANT=$(az account show --query tenantId -o tsv)
az group show -n "$RG" -o none
echo "구독 확인됨 · 자원 그룹 $RG"

step "1. GitHub 로그인"
if ! gh auth status -h github.com >/dev/null 2>&1; then
  echo "브라우저에서 github.com/login/device 를 열고 아래에 나오는 코드를 넣어 주세요"
  gh auth login -h github.com -p https -w -s repo,workflow
fi
gh repo view "$REPO" --json name -q .name >/dev/null
gvar() { gh variable set "$1" --repo "$REPO" --body "$2" >/dev/null; }
gsec() { gh secret set "$1" --repo "$REPO" >/dev/null; } # 값은 표준 입력으로(화면에 안 나옴)
has_secret() { gh secret list --repo "$REPO" --json name -q '.[].name' | grep -qx "$1"; }

step "2. 배포 앱 등록에 dana-app 연결"
APP_ID=$(az ad app list --display-name "$APP_NAME" --query "[0].appId" -o tsv)
[ -n "$APP_ID" ] || { echo "앱 등록 '$APP_NAME'이 없어요(구앱 docs/azure-setup.md)"; exit 1; }
if ! az ad app federated-credential list --id "$APP_ID" --query "[?name=='dana-app-main'].name" -o tsv | grep -q .; then
  az ad app federated-credential create --id "$APP_ID" -o none --parameters "{
    \"name\": \"dana-app-main\",
    \"issuer\": \"https://token.actions.githubusercontent.com\",
    \"subject\": \"repo:$REPO:ref:refs/heads/main\",
    \"audiences\": [\"api://AzureADTokenExchange\"]
  }"
  echo "연결함(main 분기만)"
else
  echo "이미 연결돼 있음"
fi

step "3. 같이 쓰는 자원 찾기"
ENV=$(az containerapp env list -g "$RG" --query "[0].name" -o tsv)
PG=$(az postgres flexible-server list -g "$RG" --query "[0].name" -o tsv)
ST=$(az storage account list -g "$RG" --query "[0].name" -o tsv)
ACR=$(az acr list -g "$RG" --query "[0].name" -o tsv)
ACR_LS=$(az acr show -n "$ACR" --query loginServer -o tsv)
for v in ENV PG ST ACR; do [ -n "${!v}" ] || { echo "$v 를 찾지 못함"; exit 1; }; done
echo "환경 $ENV · DB 서버 $PG · 저장소 $ST · 레지스트리 $ACR"

step "4. 비밀값 → GitHub Secrets"
INTERNAL=$(openssl rand -hex 32)
printf '%s' "$INTERNAL" | gsec DANA_INTERNAL_SECRET
echo "내부 비밀: 새로 만듦"
if ! has_secret DANA_WEB_SIGNING_KEY; then
  openssl genpkey -algorithm ed25519 -out "$WORK/web.pem"
  gsec DANA_WEB_SIGNING_KEY <"$WORK/web.pem"
  gvar DANA_WEB_PUBLIC_KEY "$(openssl pkey -in "$WORK/web.pem" -pubout -outform DER | base64 -w0)"
  echo "화면 묶음 서명 키: 새로 만듦"
else
  echo "화면 묶음 서명 키: 있음(그대로)"
fi
if ! has_secret DANA_ANDROID_KEYSTORE; then
  KSPASS=$(openssl rand -hex 24)
  # openssl만으로(Cloud Shell에 Java가 없어도): RSA 3072 자가 서명 인증서 → PKCS12(별칭 dana)
  openssl req -x509 -newkey rsa:3072 -nodes -days 10000 -subj "/CN=Dana/O=yoonmaru" \
    -keyout "$WORK/key.pem" -out "$WORK/cert.pem" 2>/dev/null
  openssl pkcs12 -export -name dana -inkey "$WORK/key.pem" -in "$WORK/cert.pem" \
    -out "$WORK/dana.p12" -passout "pass:$KSPASS"
  base64 -w0 "$WORK/dana.p12" | gsec DANA_ANDROID_KEYSTORE
  printf '%s' "$KSPASS" | gsec DANA_ANDROID_KEYSTORE_PASSWORD
  CERT=$(openssl x509 -in "$WORK/cert.pem" -noout -fingerprint -sha256 | cut -d= -f2)
  gvar DANA_ANDROID_CERT_SHA256 "$CERT"
  echo "APK 서명 키: 새로 만듦(이 키로 서명한 APK만 서로 덮어 깔 수 있어요)"
else
  CERT=$(gh variable get DANA_ANDROID_CERT_SHA256 --repo "$REPO")
  echo "APK 서명 키: 있음(그대로)"
fi

step "5-1. 코드 받기"
git clone -q --depth 1 "https://github.com/$REPO" "$WORK/src"
cd "$WORK/src"
TAG=$(git rev-parse --short HEAD)
deploy() {
  az deployment group create -g "$RG" -n dana-infra -f infra/main.bicep -o none \
    -p envName="$ENV" postgresName="$PG" storageName="$ST" registryName="$ACR" \
    -p internalSecret="$INTERNAL" androidCertSha256="$CERT" "$@"
}

step "5-2. 인프라 1차(관리 ID·Key Vault·dana DB, 예제 이미지)"
deploy
echo "완료"

step "5-3. DB 권한(dana-api-id에게 dana DB만)"
ME_OID=$(az ad signed-in-user show --query id -o tsv)
ME_UPN=$(az ad signed-in-user show --query userPrincipalName -o tsv)
az postgres flexible-server microsoft-entra-admin create -g "$RG" -s "$PG" -u "$ME_UPN" -i "$ME_OID" -t User -o none 2>/dev/null ||
  az postgres flexible-server ad-admin create -g "$RG" -s "$PG" -u "$ME_UPN" -i "$ME_OID" -t User -o none
MYIP=$(curl -fsS https://api.ipify.org)
az postgres flexible-server firewall-rule create -g "$RG" --server-name "$PG" --name "$FW_RULE" --start-ip-address "$MYIP" --end-ip-address "$MYIP" -o none
PGHOST=$(az postgres flexible-server show -g "$RG" -n "$PG" --query fullyQualifiedDomainName -o tsv)
PGPASSWORD=$(az account get-access-token --resource-type oss-rdbms --query accessToken -o tsv) \
  psql "host=$PGHOST dbname=postgres user=$ME_UPN sslmode=require" -v ON_ERROR_STOP=0 -q -f infra/sql/dana-role.sql
az postgres flexible-server firewall-rule delete -g "$RG" --server-name "$PG" --name "$FW_RULE" --yes -o none
echo "완료(임시 방화벽 규칙은 지움)"

step "5-4. 서버 이미지 만들기(Registry 안에서)"
az acr build -r "$ACR" -t "dana-api:$TAG" --build-arg BUILD="$TAG" --no-logs apps/server -o none
echo "dana-api:$TAG"

step "5-5. 인프라 2차(다나 서버, 포트 8000)"
deploy -p apiImage="$ACR_LS/dana-api:$TAG" apiTargetPort=8000
URL=$(az deployment group show -g "$RG" -n dana-infra --query properties.outputs.apiUrl.value -o tsv)
echo "서버 주소 $URL"
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$URL/healthz" || true)
  [ "$code" = 200 ] && break
  sleep 10
done
echo "healthz → $code (200이면 정상. 처음엔 잠에서 깨느라 1~2분 걸릴 수 있어요)"

step "6. GitHub Variables · CI 한 번"
gvar AZURE_CLIENT_ID "$APP_ID"
gvar AZURE_TENANT_ID "$TENANT"
gvar AZURE_SUBSCRIPTION_ID "$SUB"
gvar AZURE_RESOURCE_GROUP "$RG"
gvar ACR_NAME "$ACR"
gvar ACR_LOGIN_SERVER "$ACR_LS"
gvar DANA_ENV_NAME "$ENV"
gvar DANA_PG_NAME "$PG"
gvar DANA_STORAGE_NAME "$ST"
gvar DANA_SERVER_URL "$URL"
gvar DANA_DEPLOY on
gh workflow run ci --repo "$REPO" --ref main >/dev/null && echo "CI 시작함(APK·화면 묶음). 끝나면 클로이가 확인해요"

printf '\n\033[1m끝났어요.\033[0m 이 창을 닫아도 돼요. 클로이에게 "다 됐어"라고 알려 주세요.\n'
