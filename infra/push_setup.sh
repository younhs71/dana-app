#!/usr/bin/env bash
# 다나 푸시(FCM) 설정(한 번만). 구글 Cloud Shell(https://shell.cloud.google.com)에서 팀장 계정으로 실행한다.
#
#   bash <(curl -fsSL https://raw.githubusercontent.com/younhs71/dana-app/main/infra/push_setup.sh)
#
# 하는 일(다시 돌려도 안전):
#  1) Firebase 프로젝트(기본: 구앱과 같은 daoncare-5f2a5)에 안드로이드 앱 com.yoonmaru.dana 등록(없을 때만)
#  2) 앱 설정값 → GitHub Variables DANA_FCM_APP_ID·DANA_FCM_PROJECT_ID·DANA_FCM_SENDER_ID, Secret DANA_FCM_API_KEY
#     (APK가 빌드 때 받아 Firebase를 켠다. google-services.json은 저장소에 두지 않는다)
#  3) 서버 발송용 서비스 계정 dana-fcm-sender(권한: Firebase Cloud Messaging API 관리자만)
#     새 키 → GitHub Secret DANA_FCM_SERVICE_ACCOUNT로 바로 → 임시 파일 지움 → 이전 키 삭제
#     (CI가 배포 때 Container App 비밀값으로 넣는다. 키 내용은 화면·로그·문서에 나오지 않는다)
#  4) CI 한 번 실행(서버 배포 + 푸시 켜진 APK + 도메인 DNS가 준비됐으면 연결)
#
# 바꿔 쓰기: P=<Firebase 프로젝트 ID> REPO=<owner/repo> bash push_setup.sh
set -euo pipefail

P="${P:-daoncare-5f2a5}"
REPO="${REPO:-younhs71/dana-app}"
PKG="com.yoonmaru.dana"
SA="dana-fcm-sender"
SA_EMAIL="$SA@$P.iam.gserviceaccount.com"
FB="https://firebase.googleapis.com/v1beta1"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

step() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
api() { # 메서드 경로 [본문]
  curl -fsS -X "$1" "$FB/$2" \
    -H "Authorization: Bearer $(gcloud auth print-access-token)" \
    -H "x-goog-user-project: $P" -H "Content-Type: application/json" ${3:+-d "$3"}
}

step "0. 구글 계정·프로젝트 확인"
gcloud config set project "$P" >/dev/null 2>&1
gcloud projects describe "$P" --format='value(projectId)' >/dev/null
echo "계정 $(gcloud config get-value account 2>/dev/null) · 프로젝트 $P"
gcloud services enable firebase.googleapis.com fcm.googleapis.com iam.googleapis.com --project "$P"

step "1. GitHub 로그인"
if ! command -v gh >/dev/null 2>&1; then
  GHV=2.63.2
  curl -fsSL "https://github.com/cli/cli/releases/download/v$GHV/gh_${GHV}_linux_amd64.tar.gz" | tar -xz -C "$WORK"
  mkdir -p "$HOME/bin" && cp "$WORK/gh_${GHV}_linux_amd64/bin/gh" "$HOME/bin/gh" && export PATH="$HOME/bin:$PATH"
fi
if ! gh auth status -h github.com >/dev/null 2>&1; then
  echo "브라우저에서 github.com/login/device 를 열고 아래에 나오는 코드를 넣어 주세요"
  gh auth login -h github.com -p https -w -s repo,workflow
fi
gh repo view "$REPO" --json name -q .name >/dev/null
gvar() { gh variable set "$1" --repo "$REPO" --body "$2" >/dev/null; }
gsec() { gh secret set "$1" --repo "$REPO" >/dev/null; } # 값은 표준 입력으로(화면에 안 나옴)

step "2. Firebase 안드로이드 앱 $PKG"
find_app() { api GET "projects/$P/androidApps?pageSize=100" | python3 -c '
import json, sys
pkg = sys.argv[1]
for a in json.load(sys.stdin).get("apps", []):
    if a.get("packageName") == pkg and a.get("state", "ACTIVE") == "ACTIVE":
        print(a["appId"]); break' "$PKG"; }
APP_ID=$(find_app)
if [ -z "$APP_ID" ]; then
  OP=$(api POST "projects/$P/androidApps" "{\"packageName\":\"$PKG\",\"displayName\":\"다나\"}" | python3 -c 'import json,sys;print(json.load(sys.stdin)["name"])')
  for _ in $(seq 1 30); do
    DONE=$(api GET "$OP" | python3 -c 'import json,sys;print(json.load(sys.stdin).get("done", False))')
    [ "$DONE" = True ] && break
    sleep 2
  done
  APP_ID=$(find_app)
  [ -n "$APP_ID" ] || { echo "앱 등록이 끝나지 않았어요. 잠시 뒤 다시 실행해 주세요"; exit 1; }
  echo "새로 등록함"
else
  echo "이미 등록돼 있음"
fi

# google-services.json 내용에서 필요한 값만 꺼낸다(파일은 만들지 않음)
api GET "projects/$P/androidApps/$APP_ID/config" | python3 -c '
import base64, json, sys
pkg, out = sys.argv[1], sys.argv[2]
cfg = json.loads(base64.b64decode(json.load(sys.stdin)["configFileContents"]))
info = cfg["project_info"]
client = next(c for c in cfg["client"] if c["client_info"]["android_client_info"]["package_name"] == pkg)
vals = [client["client_info"]["mobilesdk_app_id"], info["project_id"], info["project_number"]]
open(out + "/vars", "w").write("\n".join(vals) + "\n")
open(out + "/apikey", "w").write(client["api_key"][0]["current_key"])
' "$PKG" "$WORK"
{ read -r FCM_APP_ID; read -r FCM_PROJECT_ID; read -r FCM_SENDER_ID; } < "$WORK/vars"
gvar DANA_FCM_APP_ID "$FCM_APP_ID"
gvar DANA_FCM_PROJECT_ID "$FCM_PROJECT_ID"
gvar DANA_FCM_SENDER_ID "$FCM_SENDER_ID"
gsec DANA_FCM_API_KEY < "$WORK/apikey"
rm -f "$WORK/apikey"
echo "앱 설정값을 GitHub에 넣음(API 키는 Secret)"

step "3. 서버 발송용 서비스 계정 $SA"
if ! gcloud iam service-accounts describe "$SA_EMAIL" --project "$P" >/dev/null 2>&1; then
  gcloud iam service-accounts create "$SA" --project "$P" --display-name "Dana push sender (server)" >/dev/null
  sleep 5
fi
gcloud projects add-iam-policy-binding "$P" --member "serviceAccount:$SA_EMAIL" \
  --role roles/firebasecloudmessaging.admin --condition=None -q >/dev/null
OLD_KEYS=$(gcloud iam service-accounts keys list --iam-account "$SA_EMAIL" --project "$P" --managed-by user --format='value(name.basename())')
KEY="$WORK/sa.json"
gcloud iam service-accounts keys create "$KEY" --iam-account "$SA_EMAIL" --project "$P" >/dev/null 2>&1
gsec DANA_FCM_SERVICE_ACCOUNT < "$KEY"
shred -u "$KEY" 2>/dev/null || rm -f "$KEY"
for k in $OLD_KEYS; do
  gcloud iam service-accounts keys delete "$k" --iam-account "$SA_EMAIL" --project "$P" -q >/dev/null
done
echo "발송 키를 GitHub Secret에 넣고 임시 파일을 지움(이전 키 $(wc -w <<<"$OLD_KEYS")개 삭제)"

step "4. CI 실행(서버 배포 · 푸시 켜진 APK · 도메인)"
gh workflow run ci.yml --repo "$REPO" --ref main
echo "시작함: https://github.com/$REPO/actions"
echo "끝나면 새 APK가 드라이브 새앱_다나/배포 폴더에 올라가고 메일이 옵니다."
