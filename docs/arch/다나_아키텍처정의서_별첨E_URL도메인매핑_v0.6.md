# [별첨 E] URL·도메인 매핑 v0.6

다나 아키텍처정의서 v0.6 나-2.3의 별첨 · 작성: 클로이 · 2026-12-05 · 참고: LDC [별첨] To-Be URL 도메인 정리 · DEV/QA URL mapping · PRD URL mapping(그림 2장)
출처: `infra/main.bicep` · `infra/domain.sh` · `apps/server/dana/config.py` · `routers/links.py` · `.github/workflows/ci.yml`
CNAME·TXT 값은 DNS로 누구나 볼 수 있는 공개 값이지만 이 문서에는 형식만 적는다.

## 1. 이름 풀이 → 인증서 → 서버

```mermaid
flowchart LR
  U["폰 · 브라우저"] -->|"① dana-api.yoonmaru.com ?"| CF["Cloudflare DNS<br/>(프록시 끔)"]
  CF -->|"② CNAME → dana.〈환경 접미사〉.japaneast.azurecontainerapps.io"| U
  U -->|"③ HTTPS SNI"| ING["dana-cae 입구"]
  ING -->|"④ 관리 인증서 dana-dana-api-yoonmaru-com"| APP["dana :8000"]
  subgraph CHK["인증서 발급 확인 (처음 한 번 · 자동 갱신)"]
    T["TXT asuid.dana-api = 구독 도메인 확인 값"]
    C["CNAME 확인"]
  end
  CF -.-> CHK -.-> ING
  L["범례: 실선 요청 · 점선 인증서 확인"]
```
그림 E1. 이름 풀이와 인증서

## 2. 환경별 주소

| 구분 | 로컬 | CI | 가족용 | 파일럿 |
|---|---|---|---|---|
| 앱 API | http://localhost:8000 | 러너 안(일회용) | **https://dana-api.yoonmaru.com** | 미정(Q-27) |
| 초대 링크 · 보호자 웹(계획) | 로컬 vite | — | **https://dana.yoonmaru.com** | 미정 |
| 서버 기본 주소 | — | — | https://dana.〈환경 접미사〉.japaneast.azurecontainerapps.io(대체용) | — |
| 앱 링크 확인 | — | — | https://dana.yoonmaru.com/.well-known/assetlinks.json | — |
| CORS 허용 출처 | https://localhost | 같음 | https://localhost · https://dana.yoonmaru.com | — |

## 3. 경로 매핑

| 주소 | 경로 | 가는 곳 | 비고 |
|---|---|---|---|
| dana-api.yoonmaru.com | /v1/* | 업무 API | 기기 토큰 |
| 〃 | /healthz · /readyz | 상태 | 인증 없음 |
| 〃 | /internal/* | CI 전용 | 내부 비밀, 비밀 없으면 404 |
| dana.yoonmaru.com | /i/{토큰} | 초대 안내 쪽 → 앱 열기 | 같은 서버(호스트 이름 둘) |
| 〃 | /.well-known/assetlinks.json | 앱 링크 확인 | APK 서명 인증서 SHA-256(공개값) |
| 〃 | /v1/* | 같은 서버(보호자 웹이 생기면 부를 API) | 같은 서버 |
| 〃 | / (정적 파일) | 보호자 웹 | **계획**, 아직 서버에 없음 |
| (APK 안) | https://localhost | WebView 안 화면 | 앱 출처 |

## 4. DNS 레코드 (Cloudflare, 형식)

| 종류 | 이름 | 값 형식 | 프록시 |
|---|---|---|---|
| CNAME | dana-api | 서버 dana의 기본 주소 | 끔(DNS만) |
| CNAME | dana | 같음 | 끔 |
| TXT | asuid.dana-api | 구독의 도메인 확인 값 | — |
| TXT | asuid.dana | 같음 | — |

서버를 다시 만들어 기본 주소가 바뀌면 CNAME만 고친다. 다른 앱도 `앱이름.yoonmaru.com` 1단계 이름 규칙(Cloudflare 무료 인증서가 루트와 1단계만 덮음 — 프록시를 켤 경우 대비).

## 5. 붙이는 순서 (CI `infra/domain.sh`)

| 상태 | 뜻 | CI가 하는 일 |
|---|---|---|
| new | 앱에 이름 없음 | DNS가 맞으면 ① 이름만 올리기(Disabled) ② 인증서 발급·SniEnabled — 두 번 배포 |
| added | 이름만 있음 | DNS가 맞으면 인증서 붙이기 |
| bound | 인증서 붙음 | 그대로(DNS 조회가 잠깐 실패해도 떼지 않음) |
| DNS 아직 | — | 넣을 CNAME·TXT 값을 배포 작업 요약에 적고 이름 없이 배포 |
| 끄기 | — | 저장소 변수 DANA_DOMAINS=off |

## 6. 확인 방법

| 확인 | 방법 | 기대 |
|---|---|---|
| 이름 | `nslookup dana-api.yoonmaru.com` | CNAME → azurecontainerapps.io |
| 인증서 | 브라우저 자물쇠 · `curl -vI https://dana-api.yoonmaru.com/healthz` | 발급자 Microsoft(관리 인증서), 200 |
| 앱 링크 | `/.well-known/assetlinks.json` | 앱 ID com.yoonmaru.dana · 인증서 지문 |
| CI 대체 | 배포 로그 '서버 주소' | 도메인이 살아 있으면 도메인 |
