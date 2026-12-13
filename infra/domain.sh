#!/usr/bin/env bash
# 사용자 도메인 상태 보기(아키텍처 나-2.3). CI server-deploy가 Bicep 배포 전에 부른다.
#
#   bash infra/domain.sh <자원 그룹>  >> "$GITHUB_OUTPUT"
#
# 표준 출력(=GITHUB_OUTPUT): api_host·web_host(붙일 이름, 아직이면 빈칸),
#   bind_api·bind_web(최종 배포에서 인증서를 붙일지), two_phase(이름을 먼저 올려야 하는지)
# 사람이 볼 내용(넣어야 할 DNS 값·상태)은 표준 오류와 작업 요약($GITHUB_STEP_SUMMARY)에 쓴다.
#
# 도메인별 상태:
#   bound  앱에 올라가 있고 인증서가 붙음      → 그대로 유지(DNS 조회가 잠깐 실패해도 떼지 않는다)
#   added  앱에 이름만 올라감(Disabled)        → DNS가 맞으면 인증서를 붙인다
#   new    앱에 없음                           → DNS가 맞으면 ① 이름 올리기 ② 인증서 붙이기(두 번 배포)
# CNAME·TXT 값은 비밀이 아니다(누구나 DNS로 볼 수 있음). Cloudflare는 프록시 끔(DNS만)이어야 인증서가 나온다.
#
# 관리자 이름(dana-admin, 관리자 개발 계획서 v4.0 · D-A2 Cloudflare Access, 희성님 승인 12/13):
#   인증서는 Azure 관리 인증서가 아니라 Cloudflare Origin CA(GitHub Secrets) → ADMIN_CERT_READY=true 일 때만 붙인다.
#   처음 붙일 때는 DNS만(회색 구름)이어야 Azure가 CNAME을 확인한다. 붙은(bound) 뒤에 프록시를 켜도(주황 구름) 그대로 둔다.
#   출력: admin_host(붙일 이름, 아직이면 빈칸). 한 번 배포로 붙는다(인증서를 우리가 가져오므로 두 번 배포 필요 없음).
set -euo pipefail

RG="$1"
APP="${APP:-dana}"
API_HOST="${API_HOST:-dana-api.yoonmaru.com}"
WEB_HOST="${WEB_HOST:-dana.yoonmaru.com}"
ADMIN_HOST="${ADMIN_HOST:-dana-admin.yoonmaru.com}"
ADMIN_CERT_READY="${ADMIN_CERT_READY:-false}"
RESOLVER="${RESOLVER:-1.1.1.1}"
SUMMARY="${GITHUB_STEP_SUMMARY:-/dev/null}"

note() { printf '%s\n' "$*" >&2; printf '%s\n' "$*" >> "$SUMMARY"; }

# 구앱 Express 환경은 사용자 도메인이 안 돼 다나 전용 일반 환경(dana-cae)으로 옮겼다. 끄려면 DANA_DOMAINS=off
if [ "${DOMAINS:-on}" != on ]; then
  note "도메인: 꺼 둠(DANA_DOMAINS != on). 기본 주소만 씁니다."
  printf 'api_host=\nweb_host=\nadmin_host=\nbind_api=false\nbind_web=false\np1_bind_api=false\np1_bind_web=false\ntwo_phase=false\n'
  exit 0
fi

if ! command -v dig >/dev/null 2>&1; then
  sudo apt-get install -y -qq dnsutils >/dev/null 2>&1 || true
fi

# containerapp 확장 없이 쓰려고 일반 리소스 조회로 읽는다(속성은 같음)
SHOW=$(az resource show -g "$RG" -n "$APP" --resource-type Microsoft.App/containerApps -o json 2>/dev/null || echo '{}')
FQDN=$(jq -r '.properties.configuration.ingress.fqdn // empty' <<<"$SHOW")
VID=$(jq -r '.properties.customDomainVerificationId // empty' <<<"$SHOW")

if [ -z "$FQDN" ] || [ -z "$VID" ]; then
  note "도메인: $APP 가 아직 없어 이번에는 기본 주소만 씁니다."
  printf 'api_host=\nweb_host=\nadmin_host=\nbind_api=false\nbind_web=false\np1_bind_api=false\np1_bind_web=false\ntwo_phase=false\n'
  exit 0
fi

# 앱이 Express 환경에 있으면 도메인을 붙이지 않는다(배포 전체가 실패하므로)
ENV_ID=$(jq -r '.properties.managedEnvironmentId // .properties.environmentId // empty' <<<"$SHOW")
MODE=$(az resource show --ids "$ENV_ID" -o json 2>/dev/null | jq -r '.properties.environmentMode // empty' || true)
note "환경: ${ENV_ID##*/} (모드: ${MODE:-알 수 없음})"
if [ "$MODE" = Express ]; then
  note "도메인: Express 환경이라 붙일 수 없어 기본 주소만 씁니다."
  printf 'api_host=\nweb_host=\nadmin_host=\nbind_api=false\nbind_web=false\np1_bind_api=false\np1_bind_web=false\ntwo_phase=false\n'
  exit 0
fi

state_of() { # bound | added | new
  local b
  b=$(jq -r --arg h "$1" '[.properties.configuration.ingress.customDomains // [] | .[] | select(.name == $h) | .bindingType][0] // empty' <<<"$SHOW")
  case "$b" in
    SniEnabled) echo bound ;;
    "") echo new ;;
    *) echo added ;;
  esac
}

dns_ok() { # CNAME이 앱 기본 주소를, asuid TXT가 확인 값을 가리키는지
  local cname txt
  cname=$(dig +short +time=5 +tries=2 CNAME "$1" "@$RESOLVER" 2>/dev/null | head -1 | sed 's/\.$//' || true)
  txt=$(dig +short +time=5 +tries=2 TXT "asuid.$1" "@$RESOLVER" 2>/dev/null | tr -d '"' || true)
  [ "$cname" = "$FQDN" ] && grep -qx "$VID" <<<"$txt"
}

TWO=false
declare -A HOST BIND P1
missing=()
for key in api web; do
  if [ "$key" = api ]; then h="$API_HOST"; else h="$WEB_HOST"; fi
  st=$(state_of "$h")
  ok=false
  dns_ok "$h" && ok=true
  HOST[$key]=""
  BIND[$key]=false
  P1[$key]=false
  case "$st" in
    bound) HOST[$key]="$h"; BIND[$key]=true; P1[$key]=true ;;
    added) HOST[$key]="$h"; BIND[$key]=$ok; P1[$key]=$ok ;;
    new)
      if [ "$ok" = true ]; then HOST[$key]="$h"; BIND[$key]=true; TWO=true; fi ;;
  esac
  note "- $h: 앱=$st, DNS=$([ "$ok" = true ] && echo '맞음' || echo '아직')"
  [ "$ok" = true ] || [ "$st" = bound ] || missing+=("$h")
done

if [ "${#missing[@]}" -gt 0 ]; then
  note ""
  note "Cloudflare DNS에 넣을 값(프록시: DNS만, 회색 구름):"
  note ""
  note "| 유형 | 이름 | 값 |"
  note "|---|---|---|"
  for h in "${missing[@]}"; do
    sub="${h%%.yoonmaru.com}"
    note "| CNAME | $sub | $FQDN |"
    note "| TXT | asuid.$sub | $VID |"
  done
fi

# 관리자 이름: Origin CA 인증서(Secrets)가 있고, 이미 붙었거나 DNS(CNAME · asuid TXT)가 맞을 때만
ADMIN_OUT=""
ast=$(state_of "$ADMIN_HOST")
if [ "$ADMIN_CERT_READY" != true ]; then
  note "- $ADMIN_HOST: 관리자 인증서(DANA_ADMIN_ORIGIN_CERT · KEY)가 아직 없어 건너뜀"
elif [ "$ast" = bound ]; then
  ADMIN_OUT="$ADMIN_HOST"
  note "- $ADMIN_HOST: 앱=bound(유지)"
elif dns_ok "$ADMIN_HOST"; then
  ADMIN_OUT="$ADMIN_HOST"
  note "- $ADMIN_HOST: 앱=$ast, DNS=맞음 → 이번 배포에서 Origin CA 인증서로 붙임. 붙은 뒤 Cloudflare에서 프록시(주황 구름)를 켜세요"
else
  sub="${ADMIN_HOST%%.yoonmaru.com}"
  note "- $ADMIN_HOST: 앱=$ast, DNS=아직. Cloudflare DNS에 넣을 값(처음에는 DNS만, 회색 구름):"
  note ""
  note "| 유형 | 이름 | 값 |"
  note "|---|---|---|"
  note "| CNAME | $sub | $FQDN |"
  note "| TXT | asuid.$sub | $VID |"
fi
printf 'admin_host=%s\n' "$ADMIN_OUT"

# p1_*: 두 번 배포할 때 첫 배포의 인증서 여부(새 이름은 아직 false)
printf 'api_host=%s\nweb_host=%s\nbind_api=%s\nbind_web=%s\np1_bind_api=%s\np1_bind_web=%s\ntwo_phase=%s\n' \
  "${HOST[api]}" "${HOST[web]}" "${BIND[api]}" "${BIND[web]}" "${P1[api]}" "${P1[web]}" "$TWO"
