# [별첨 C] CI/CD 정의서 v0.6

다나 아키텍처정의서 v0.6 나-8의 별첨 · 작성: 클로이 · 2026-12-05 · 참고: LDC [별첨] CI/CD 정의서(그림 34장) · [별첨] CI/CD 서버 개발-운영 연계(1장)
출처: `.github/workflows/ci.yml` · `tick.yml` · `cleanup.yml` · `two-phone.yml`, `infra/bootstrap.sh` · `domain.sh`, `scripts/*`, `CONTRIBUTING.md`
설정값은 이름만 적는다(값은 GitHub 저장소 설정에만).

## 1. 개요

| 항목 | 정함 |
|---|---|
| 도구 | GitHub(저장소·PR) + GitHub Actions(CI/CD) + Azure(OIDC 배포). JIRA·Jenkins·ArgoCD·GitLab 같은 도구 서버를 두지 않는다 |
| 원칙 | 바뀐 폴더의 작업만 돈다 · main에 바로 올리지 않는다 · 배포는 `DANA_DEPLOY=on`일 때만 · 비밀번호 없는 배포(OIDC) |
| 비용 | 공개 저장소라 GitHub 러너 무료. 무거운 시험은 희성님 데스크탑 러너(dana-emu)로 |
| 산출물 | 서버 이미지(ACR) · 서명 화면 묶음(서버 Blob) · APK(드라이브 `새앱_다나/배포/Dana_latest.apk` + 메일) |

## 2. 러너 구성

```mermaid
flowchart LR
  subgraph GH["GitHub"]
    R["저장소 dana-app(공개)"]
    GR["GitHub 러너 ubuntu-latest"]
  end
  subgraph HOME["희성님 데스크탑(WSL 우분투)"]
    DR["자체 러너 dana-emu<br/>Docker · Android SDK · 에뮬레이터 2대"]
  end
  subgraph AZ["Azure"]
    ACR["Registry"]
    RG["리소스 그룹"]
  end
  DRV["Google Drive"]
  R -->|"CI_RUNNER 있으면"| DR
  R -->|"없으면"| GR
  R -->|"EMU_RUNNER 있으면 두 폰 시험"| DR
  GR -->|"OIDC · docker push"| ACR
  GR -->|"Bicep"| RG
  GR -->|"APK"| DRV
```
그림 C1. 러너 구성

| 작업 | 러너 | 이유 |
|---|---|---|
| changes · server · web · android | `CI_RUNNER`(dana-emu) 있으면 그쪽, 없으면 GitHub | GitHub 분량 아끼기, server 시험은 Docker 필요 |
| server-deploy · infra | GitHub 러너 | Azure OIDC, docker 빌드(학생 구독은 ACR Tasks 막힘) |
| two-phone | `EMU_RUNNER`(dana-emu)만 | 에뮬레이터 2대, 포크 PR은 돌지 않음 |
| tick · cleanup | GitHub 러너 | 가벼움 |

러너 PC를 오래 끌 때는 `CI_RUNNER`를 지워 GitHub 러너로 돌린다.

## 3. CI/CD 흐름

```mermaid
flowchart TB
  subgraph DEV["개발"]
    B["① 작업 브랜치 · 커밋 '종류: 요약'"]
    PR["② PR"]
  end
  subgraph CI["CI (PR · main 공통)"]
    CH["③ changes: 바뀐 폴더 판단"]
    SV["server: ruff · mypy · 폰 스키마 비교 · pytest(PG 16 · SQLite) · pip-audit"]
    WB["web: npm audit · lint · vitest · tsc · 빌드 · axe · 크기 예산 · 브리지 판"]
    AN["android: ktlint · 단위 시험 · APK"]
    IF["infra: Bicep 빌드"]
    TP["two-phone: 에뮬레이터 2대 시험"]
  end
  subgraph CD["배포 (main · DANA_DEPLOY=on)"]
    SD["④ server-deploy: 이미지 → domain.sh → Bicep(2단계) → healthz"]
    WR["⑤ 화면 묶음 서명 · 등록"]
    AR["⑥ APK → 드라이브 · 메일(앱 내용 같으면 생략)"]
  end
  B --> PR --> CH
  CH --> SV & WB & AN & IF
  PR --> TP
  PR -->|"CI 초록 · 팀장 확인 · 병합"| CH
  SV --> SD --> WR & AR
  WB --> WR
  AN --> AR
  L["범례: 역할 — 개발(클로이) · 승인·병합(희성님) · 자동(CI)"]
```
그림 C2. CI/CD 흐름도

| 단계 | 누가 | 하는 일 | 끝났다는 기준 |
|---|---|---|---|
| ① | 클로이 | 작업 브랜치, 커밋 `종류: 요약` | — |
| ② | 클로이 | PR(설명·확인 목록) | CI 시작 |
| ③ | CI | 바뀐 폴더 작업만 | 모든 작업 초록 |
| 검토 | 희성님 | 확인 · 병합 | main에 들어감 |
| ④ | CI | 서버·인프라 배포 | /healthz 200(24회×10초 안) |
| ⑤ | CI | 서명 묶음 등록 | 폰이 다음 실행 때 교체 |
| ⑥ | CI | APK 드라이브·메일 | 메일 도착(앱 내용 같으면 없음) |

## 4. 브랜치 규칙

```mermaid
flowchart LR
  subgraph L1["main"]
    m1(("병합")) --> m2(("병합")) --> m3(("병합"))
  end
  subgraph L2["작업 브랜치 claude/* · feat/* · fix/*"]
    f1["커밋"] --> f2["커밋"]
  end
  m1 -->|"① 만들기"| f1
  f2 -->|"② PR · CI 초록"| m2
  m2 -.->|"배포"| D["가족용 환경"]
```
그림 C3. 브랜치 흐름

| 브랜치 | 용도 | 규칙 |
|---|---|---|
| main | 배포 기준 | 바로 올리지 않음(CONTRIBUTING 4), PR로만, 병합 = 배포 |
| 작업 브랜치 | 기능·수정·문서 | main에서 만들고, 하나의 목적, CI 초록 뒤 병합 |
| (파일럿) | — | 파일럿 결정 때 환경별 배포 방식 정함(지금은 main 하나) |

커밋 종류: feat · fix · docs · refactor · test · chore · ci. 검증계(QA·STG) 브랜치·환경은 두지 않는다(가족 규모). 대신 PR 단계 시험 + 두 폰 시험 + 화면 묶음 비상 스위치로 막는다.

## 5. 작업별 파이프라인

### 5.1 server

```mermaid
flowchart LR
  A["코드 받기"] --> B["Python 3.12 · 의존성"] --> C["ruff · format · mypy"] --> D["폰 스키마 = spec?"]
  D --> E["시험 계정(비슈퍼유저 · RLS)"] --> F["pytest PG 16(커버리지 70%)"] --> G["pytest SQLite"] --> H["pip-audit"]
  H --> I{"main · DANA_DEPLOY=on?"}
  I -->|"예"| J["server-deploy"]
  I -->|"아니오"| K["끝(시험만)"]
```
그림 C4. server 작업

### 5.2 server-deploy

| 순서 | 단계 | 실패하면 |
|---|---|---|
| 1 | Azure 로그인(OIDC) | 멈춤, 서비스 그대로 |
| 2 | 러너에서 docker build → ACR push(태그 = 커밋 SHA) | 멈춤 |
| 3 | `infra/domain.sh`: Cloudflare DNS가 준비된 이름만, 처음이면 2단계(이름만 → 인증서) | DNS 아직이면 넣을 값을 작업 요약에 적고 이름 없이 배포 |
| 4 | Bicep 배포(비밀은 러너 임시 매개변수 파일, 끝나면 지움) | 멈춤, Azure가 이전 상태 유지 |
| 5 | /healthz 200 대기(최대 4분) | 실패 표시 → 이전 이미지 태그로 다시 배포 |

### 5.3 web · android

```mermaid
flowchart TB
  W1["서버 주소: 사용자 도메인 → 이번 배포 주소 → 저장소 변수"] --> W2["npm ci · audit · lint · vitest · tsc"]
  W2 --> W3["vite build"] --> W4["axe 15화면"] --> W5{"JS 150KB 이하? 브리지 판 맞나?"}
  W5 -->|"아니오"| X["실패"]
  W5 -->|"예"| W6{"main · 배포 켬 · web 바뀜?"}
  W6 -->|"예"| W7["Ed25519 서명 → /internal/app/web-bundles"]
  A1["화면 빌드 · cap sync"] --> A2["서명 키 풀기(러너 임시)"] --> A3["ktlint · 단위 시험 · APK"]
  A3 --> A4{"앱 내용 열쇠 같음?"}
  A4 -->|"같음"| A5["메일 생략(화면만 바뀐 것은 OTA)"]
  A4 -->|"다름·수동 실행"| A6["드라이브 덮어쓰기 · 배포 메일"]
```
그림 C5. web · android 작업

앱 내용 열쇠 = 안드로이드 코드·브리지 파일 목록 해시 + 서버 주소 + 푸시 설정 + 화면 공개키. APK 파일 이름 `Dana_v0.1.{실행번호}_{날짜}_{커밋7}.apk`, versionCode = 실행 번호.

### 5.4 그 밖의 작업

| 작업 | 언제 | 하는 일 |
|---|---|---|
| tick | 24시간 20분마다(Azure 작업) | /internal/jobs/tick(별첨 I) |
| two-phone | 모바일·서버 바뀐 PR·main | 에뮬레이터 2대 두 폰 시험, 실패 진단 |
| cleanup-old-dana | 손으로, '삭제' 입력 | 쓰지 않는 다나 자원 3개만 확인 뒤 삭제(12/5 승인, 완료) |

## 6. 배포 권한

| 행위 | 누가 | 방법 |
|---|---|---|
| PR 올리기 | 클로이 | 저장소 한정 배포 키 |
| 병합(= 배포) | 희성님 | GitHub |
| Azure 배포 | CI(main만) | OIDC 페더레이션, 비밀번호 없음 |
| 첫 배포·키 만들기 | 희성님 | Cloud Shell `bootstrap.sh`(다시 돌려도 안전) |
| 푸시 키 | 희성님 | Cloud Shell `push_setup.sh` |
| 배포 켜고 끄기 | 희성님 | 저장소 변수 `DANA_DEPLOY` |
| 자원 삭제 | 희성님 승인 | cleanup 작업(입력 확인) |

## 7. 배포 확인과 되돌리기

| 상황 | 확인 | 되돌리기 |
|---|---|---|
| 서버 | /healthz · /readyz · 두 폰 시험 | 이전 커밋 SHA 이미지로 Bicep 재배포(수동 실행) |
| 화면 묶음 | 폰 '판 정보' · device.app_version | `/internal/app/policy` web_mode=BUILTIN(APK 안 화면) 또는 이전 판 재등록 |
| APK | 메일 · 드라이브 | 이전 APK 파일(드라이브 판 기록) |
| 인프라 | az deployment 결과 | 이전 커밋으로 다시 배포(같은 명령) |

## 8. 설정값(이름만)

| 종류 | 이름 |
|---|---|
| Variables | AZURE_CLIENT_ID · AZURE_TENANT_ID · AZURE_SUBSCRIPTION_ID · AZURE_RESOURCE_GROUP · ACR_NAME · ACR_LOGIN_SERVER · DANA_ENV_NAME · DANA_PG_NAME · DANA_STORAGE_NAME · DANA_SERVER_URL · DANA_DEPLOY · DANA_DOMAINS · DANA_WEB_PUBLIC_KEY · DANA_ANDROID_CERT_SHA256 · DANA_FCM_APP_ID · DANA_FCM_PROJECT_ID · DANA_FCM_SENDER_ID · CI_RUNNER · EMU_RUNNER · RELEASE_MAIL_TO · RELEASE_DRIVE_FILE_ID |
| Secrets | DANA_INTERNAL_SECRET · DANA_FCM_SERVICE_ACCOUNT · DANA_WEB_SIGNING_KEY · DANA_ANDROID_KEYSTORE · DANA_ANDROID_KEYSTORE_PASSWORD · DANA_FCM_API_KEY · DRIVE_SA_KEY · RELEASE_MAIL_USER · RELEASE_MAIL_APP_PASSWORD |
| Container App 비밀 | internal-secret · fcm-sa · mail-user · mail-app-password(운영자 메일: 신고 · 답 · 묶음, 받는 사람은 mail-user 하나) |

## 9. 해당 없음

| 참고 문서 | 이유 |
|---|---|
| JIRA 상태 연동(상태 13단계) | 이슈 관리 도구 없음. PR 상태 + 개발계획 진행표 |
| Jenkins 운영 배포 · 트래픽 전환 · 롤백 판단 | 복제본 1개, 블루그린 없음. 이전 이미지 재배포 |
| ArgoCD · Helm | Container Apps가 Bicep으로 직접 |
| Consul KV 버전 관리 | 판은 X-Dana-App · app_policy 표 |
| 개발-운영 소스 동기화(GitLab Geo) | 저장소 하나 |
| 점검 페이지 ALB 규칙 | 비상 스위치 web_mode · 최소 판 정책 |
