# [별첨 D] S/W 스택 v0.6

다나 아키텍처정의서 v0.6 가-6.1의 별첨 · 작성: 클로이 · 2026-12-05 · 참고: LDC [별첨] S/W Stack(그림 1장)
출처(실제 확정 버전): `apps/mobile/web/package.json`·`package-lock.json`, `apps/mobile/android/build.gradle`·`app/build.gradle`·`variables.gradle`, `apps/server/requirements*.txt`·`pyproject.toml`·`Dockerfile`, `infra/main.bicep`, `.github/workflows/ci.yml` (main `b07f63a`)

## 1. 배치

```mermaid
flowchart LR
  subgraph PH["폰 (Android 14+)"]
    direction TB
    p1["다나 APK com.yoonmaru.dana"]
    p2["Capacitor 8.6.2 · WebView"]
    p3["SQLCipher 4.6.1"]
    p4["Play 서비스: ML Kit 한글 · FCM"]
    p1 --- p2 --- p3 --- p4
  end
  subgraph AZ["Azure dana-cae"]
    direction TB
    a1["dana 컨테이너"]
    a2["uvicorn 0.55 · FastAPI 0.165"]
    a3["Python 3.12 (python:3.12-slim)"]
    a4["Debian slim · 사용자 dana(10001)"]
    a1 --- a2 --- a3 --- a4
  end
  subgraph SH["공유 자원"]
    s1[("PostgreSQL 16 Flexible B1MS")]
    s2[("Storage Standard LRS")]
    s3["Registry Standard"]
  end
  subgraph CIR["CI 러너"]
    c1["Node 22 · Python 3.12 · Temurin JDK 21"]
    c2["PostgreSQL 16 서비스 · Docker"]
  end
  PH -->|"HTTPS"| AZ --> SH
  CIR -.-> AZ
```
그림 D1. SW 배치

## 2. 버전 — 화면 (`apps/mobile/web`)

| 구분 | 패키지 | 선언 | 잠금(실제) |
|---|---|---|---|
| UI | react · react-dom | ^19.2.0 | 19.3.1 |
| 앱 껍데기 | @capacitor/core · android · cli | 8.6.2 | 8.6.2 |
| 언어 | typescript | ~5.9.3 | 5.9.3 |
| 빌드 | vite · @vitejs/plugin-react | ^8.0.0 · ^6.0.0 | 8.4.1 |
| 시험 | vitest | ^5.1.1 | 5.1.2 |
| 접근성 | playwright · axe-core | ^1.63.0 · ^4.14.1 | 1.63.0 · 4.14.1 |
| 검사 | eslint · typescript-eslint · prettier | ^9.39.5 · ^8.74.0 · ^3.10.2 | 9.39.5 · — · 3.10.2 |
| 런타임(CI) | Node | 22 | — |

## 3. 버전 — 안드로이드 (`apps/mobile/android`)

| 구분 | 항목 | 버전 |
|---|---|---|
| SDK | minSdk · targetSdk · compileSdk | 34 · 35 · 36 |
| 빌드 | Android Gradle Plugin · Kotlin | 8.13.0 · 2.2.21 |
| JVM | jvmTarget · CI JDK | 21 · Temurin 21 |
| 폰 DB | net.zetetic:sqlcipher-android · androidx.sqlite | 4.6.1 · 2.4.0 |
| 비동기 | kotlinx-coroutines-android | 1.10.2 |
| 글자 인식 | play-services-mlkit-text-recognition-korean | 16.0.2 |
| 푸시 | firebase-messaging · google-services 플러그인 | 24.1.2 · 4.4.4 |
| AndroidX | appcompat · core · webkit · activity · coordinatorlayout · splashscreen | 1.7.1 · 1.17.0 · 1.14.0 · 1.11.0 · 1.3.0 · 1.2.0 |
| 검사 | ktlint(gradle 12.1.2) | 1.5.0 |
| 시험 | junit · androidx.test.ext:junit · espresso | 4.13.2 · 1.3.0 · 3.7.0 |
| 쓰지 않음 | Room · Hilt · WorkManager · Biometric 라이브러리 | v0.54 표기 정정 |

## 4. 버전 — 서버 (`apps/server`)

| 구분 | 패키지 | 버전 |
|---|---|---|
| 언어 · 이미지 | Python · python:3.12-slim | 3.12 |
| 웹 | fastapi · uvicorn[standard] · python-multipart | 0.165.1 · 0.55.0 · 0.0.34 |
| DB | sqlalchemy · psycopg[binary] · alembic | 2.0.40 · 3.2.6 · 1.15.2 |
| 설정 | pydantic-settings | 2.9.1 |
| Azure | azure-identity · azure-storage-blob · azure-keyvault-keys | 1.27.1 · 12.31.1 · 4.12.0 |
| 암호 | cryptography | 50.0.1 |
| 원격측정 API | opentelemetry-api | 1.45.2 |
| 시험 | pytest · pytest-cov(70% 이상) · httpx | 8.3.5 · 6.1.1 · 0.28.1 |
| 검사 | ruff(E·W·F·I·B·UP·N·S·SIM, 120자) · mypy | 0.11.13 · 1.15.0 |
| 취약점 | pip-audit | CI 최신 |

## 5. 버전 — 인프라

| 구분 | 항목 | 판 |
|---|---|---|
| DB | Azure Database for PostgreSQL Flexible | 16 (B1MS · 32GB) |
| 컨테이너 | Container Apps 환경(API 판) · 앱 | 2026-07-01 · 2024-03-01 |
| 인증서 | managedCertificates | 2024-03-01 |
| 키 | Key Vault · 키 | 2023-07-01 (RSA 3072) |
| 저장소 | Storage · Blob 컨테이너 | 2023-05-01 |
| 권한 | roleAssignments | 2022-04-01 |
| IaC | Bicep(az bicep) | CI 최신 |
| CI | actions/checkout · setup-python · setup-node · setup-java · azure/login · paths-filter | v4(two-phone은 v5) · v5 · v4 · v4 · v2 · v3 |

## 6. 개발 환경

| 층 | 언어 | 빌드 | 설정 형식 | 시험 | IDE |
|---|---|---|---|---|---|
| 화면 | TypeScript | npm · Vite | tsconfig · eslint.config | Vitest · Playwright+axe | VS Code |
| 안드로이드 | Kotlin | Gradle | gradle · AndroidManifest | JUnit | Android Studio |
| 서버 | Python | pip · Docker | pyproject.toml · 환경변수(DANA_*) | pytest | VS Code |
| 인프라 | Bicep · bash | az CLI | main.bicep · 매개변수 | az bicep build | Cloud Shell |

## 7. 판 올리기 규칙

| 대상 | 규칙 |
|---|---|
| 화면 의존성 | package-lock 고정, `npm audit --omit=dev --audit-level=high` 통과 |
| 서버 의존성 | requirements.txt 정확한 판(==), pip-audit 통과 |
| 안드로이드 | build.gradle 고정 판, 올릴 때 두 폰 시험 |
| 베이스 이미지 | python:3.12-slim(부 판 고정), 이미지 태그 = 커밋 SHA |
| 네트워크 대역 | 해당 없음(비공개 네트워크 없음) |
