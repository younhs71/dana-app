# [별첨 B] 연계 인터페이스 구성 v0.6

다나 아키텍처정의서 v0.6 가-5.1 · 나-7의 별첨 · 작성: 클로이 · 2026-12-05 · 참고: LDC [별첨] 대외/내 연계 및 내부연동 인터페이스 구성(그림 4장)
출처: `apps/server/dana/push.py`, `crypto.py`, `config.py`, `infra/main.bicep`, `infra/push_setup.sh`, `.github/workflows/*.yml`, 안드로이드 `push/`, `ocr/`

## 1. 연계 구성도

가운데 서버 `dana`를 두고 왼쪽에 다나를 부르는 쪽, 오른쪽에 다나가 부르는 쪽을 둔다. 화살표 방향 = 누가 먼저 부르나.

```mermaid
flowchart LR
  subgraph IN["다나를 부르는 쪽"]
    W["화면(WebView·보호자 웹)"]
    K["폰 Kotlin"]
    GA["GitHub Actions(tick·CI)"]
  end
  subgraph CORE["서버 dana"]
    direction TB
    c1["routers/*  ← HTTPS·JSON"]
    c2["push.py"]
    c3["crypto.py"]
    c4["db.py"]
    c5["bundles.py"]
  end
  subgraph OUT["다나가 부르는 쪽"]
    F["FCM HTTP v1"]
    KV["Azure Key Vault"]
    PG[("PostgreSQL")]
    BL[("Blob")]
  end
  subgraph PHONE["폰 안 연계(서버 거치지 않음)"]
    ML["ML Kit 한글(Play 서비스)"]
    GN["Gemini Nano"]
    AM["AlarmManager"]
  end
  W -->|"HTTPS · JSON · Bearer"| c1
  K -->|"HTTPS · JSON · 경로 3개"| c1
  GA -->|"HTTPS · 내부 비밀"| c1
  c2 -->|"HTTPS · 데이터 메시지"| F
  c3 -->|"HTTPS · wrap/unwrap"| KV
  c4 -->|"TLS 5432 · Entra"| PG
  c5 -->|"HTTPS · 관리 ID"| BL
  F -.->|"신호"| K
  K --- ML & GN & AM
  style PHONE fill:#fff4e6
```
그림 B1. 연계 구성도

## 2. 연계 목록

| # | 연계 | 송신 | 수신 | 방향 | 프로토콜 | 형식 | 주기 | 인증 | 망 | 담당 모듈 | 단계 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| B-01 | 화면 API | 화면 | dana | 양방향(요청·응답) | HTTPS | JSON | 실시간 | 기기 토큰 | 인터넷 | routers/* | MVP1 |
| B-02 | 네이티브 API | 폰 Kotlin | dana | 양방향 | HTTPS | JSON | 앱 시작·기록 직후·신호 | 기기 토큰 | 인터넷 | net/NativeHttp.kt · PathGuard.kt | MVP1 |
| B-03 | 소식 신호 | dana | FCM → 폰 | 단방향 | HTTPS(FCM HTTP v1) | 데이터 메시지(내용 없음) | 소식 생길 때 | 서비스 계정 | 인터넷 | push.py · PushService.kt | MVP1 |
| B-04 | 필드 암호화 키 | dana | Key Vault | 양방향 | HTTPS | REST | DEK 풀 때(10분 캐시) | 관리 ID | Azure | crypto.py | MVP1 |
| B-05 | DB | dana | PostgreSQL | 양방향 | PostgreSQL(TLS) | SQL | 요청마다 | Entra 토큰 | Azure | db.py | MVP1 |
| B-06 | 화면 묶음·사진 보관 | dana | Blob | 양방향 | HTTPS | 파일 | 등록·내려받기 | 관리 ID | Azure | bundles.py | MVP1 |
| B-07 | 주기 작업 | GitHub Actions | dana | 단방향 | HTTPS | — | 24시간 20분 | 내부 비밀 | 인터넷 | tick.yml → alerts.py | MVP1 |
| B-08 | 화면 묶음 등록 | CI | dana | 단방향 | HTTPS multipart | 파일 + 서명 | main 병합 | 내부 비밀 | 인터넷 | scripts/web_bundle.py | MVP1 |
| B-09 | 배포 | CI | Azure 관리 API | 단방향 | HTTPS | Bicep | main 병합 | OIDC | 인터넷 | ci.yml | MVP1 |
| B-10 | APK 배포 | CI | Google Drive · 메일 | 단방향 | HTTPS · SMTP | 파일·메일 | 앱 내용 바뀔 때 | 서비스 계정 · 앱 비밀번호 | 인터넷 | upload_release_drive.py · send_release_mail.py | 운영 |
| B-11 | 이름 풀이 | 폰·CI | Cloudflare | — | DNS | — | — | — | 인터넷 | — | MVP1 |
| B-12 | 약봉투 글자 읽기 | 폰 | ML Kit(폰 안) | 폰 안 | — | — | 사진 찍을 때 | — | 없음(밖으로 안 나감) | ocr/EnvelopeReader.kt | MVP1 |
| B-13 | 약 목록 정리 | 폰 | Gemini Nano(폰 안) | 폰 안 | — | — | 같음 | — | 없음 | 화면 | 가족용 |
| B-14 | 의약품 정보 | 포털 | dana | 단방향 | HTTPS | JSON | 하루 1회 적재 | API 키 | 인터넷 | (없음) | 2단계 |

## 3. 연계별 구성 방안

### B-03 소식 신호(FCM)

```mermaid
sequenceDiagram
  participant S as dana(push.py)
  participant F as FCM
  participant P as 보호자 폰(PushService)
  S->>S: 받을 기기 FCM 토큰 풀기(사람 키)
  S->>F: data {t: 종류} (이름·약·아픈 곳 없음)
  F-->>P: 데이터 메시지
  P->>P: SyncEngine.runOnce() → 받아 온 기록으로 문구 만들기
  P->>P: 알림(VISIBILITY_PRIVATE)
```

| 항목 | 정함 |
|---|---|
| 프로젝트 | Firebase 프로젝트(구앱과 공유)에 앱 `com.yoonmaru.dana` 등록 |
| 보내는 계정 | 서비스 계정 dana-fcm-sender, 역할 Firebase Cloud Messaging API 관리자만 |
| 키 보관 | `push_setup.sh`(Cloud Shell 1회) → GitHub Secret → 배포 때 Container App 비밀 `fcm-sa`. 다시 돌리면 키 교체·이전 키 삭제 |
| 폰 설정 | 빌드 때 GitHub Variables로 주입(google-services.json은 저장소에 없음) |
| 토큰 | 폰이 /v1/devices/push로 보냄, 서버는 사람 키로 암호화해 저장 |
| 내용 | 신호만. 문구는 폰이 받아 온 기록으로 만든다(R22) |

### B-04 Key Vault
감싸기·풀기만 하고 키는 밖으로 나오지 않는다. 키 id는 판까지 고정(`DANA_KEYVAULT_KEY_ID`), 키를 바꾸면 새 판 id만 바꾸고 이전 판은 person_key.kek_version으로 푼다. 로컬·시험은 같은 인터페이스의 로컬 키(별첨 G).

### B-07 주기 작업(tick)
(12/08부터 Azure 예약 작업 dana-job-tick, 12/20부터 `*/20 * * * *` 24시간 하루 72회. 아래는 수동 실행 tick.yml 경로) 사용자 도메인이 살아 있으면 그쪽, 아니면 저장소 변수 주소. 실패하면 2번 다시. 5분마다 부르면 서버가 늘 깨어 있어 무료 분량을 넘으므로 20분(별첨 I).

### B-12·13 폰 안 인식
사진은 폰 밖으로 보내지 않는다. 한글 모델은 APK에 넣지 않고 Play 서비스가 받아 둔다(앱 약 10MB 줄임). 설치 때 미리 받기, 없으면 처음 쓸 때.

## 4. 장애 처리

| 연계 | 장애 | 감지 | 다나 동작 | 사용자 영향 | 복구 |
|---|---|---|---|---|---|
| B-01·02 | 서버 잠듦·끊김 | 응답 없음·5xx | 폰 DB로 계속, outbox에 쌓음 | 없음(보호자 쪽 반영만 늦음) | 다음 기회에 자동 |
| B-01 | 401 | DEV0001·0002 | 한 번 다시 등록 | 없음 | 자동 |
| B-01 | 426 | APP0001 | 업데이트 안내 | 업데이트 필요 | 드라이브에서 APK |
| B-03 | FCM 실패·설정 없음 | push.py 결과 | 보내지 않고 넘어감 | 소식이 앱 열 때 보임 | '알림 시험 보내기'로 단계 확인 |
| B-04 | Key Vault 못 닿음 | 예외 | 캐시(10분) 안이면 계속, 넘으면 503 | 잠시 뒤 다시 | 자동 |
| B-05 | DB 못 닿음 | /readyz | 503 COM0001 | 보내기·받기 지연 | 자동, 길면 나-10 |
| B-06 | Blob 실패 | 예외 | 화면 묶음 안 바뀜(폰은 지금 판 유지) | 없음 | CI 다시 |
| B-07 | 실행 실패·지연 | Actions 기록·메일 | 다음 회차에 같이 처리 | '기록 없음' 소식 늦음 | 자동 |
| B-09 | 배포 실패 | CI 실패 | 이전 버전 그대로 | 없음 | 고쳐서 다시 |
| B-11 | DNS 문제 | CI healthz | CI는 기본 주소로 대체, 이미 붙은 이름은 떼지 않음 | 앱이 못 닿을 수 있음 | Cloudflare 확인 |
| B-12 | 모델 없음 | 예외 | 직접 적기 | 손으로 적음 | 다음에 자동 받음 |

## 5. 해당 없음

| 참고 문서 연계 | 다나 |
|---|---|
| 기간계(EAI 7종) · 대내 전용선 6종 | 없음 |
| 본인인증·간편인증·결제(대외 10종) | 없음(실명·결제 없음) |
| 생체 인증 기관 전용선(FIDO) | 없음(폰 시스템 잠금) |
| 제휴 기관 | 없음 |
| 앱 스토어 배포 | 지금은 드라이브 배포(가족용). 스토어는 파일럿 결정 때 |
