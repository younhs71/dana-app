# [별첨 J] 화면 묶음 캐시·배포 v0.6

다나 아키텍처정의서 v0.6 가-6.2 · 나-8의 별첨 · 작성: 클로이 · 2026-12-05 · 참고: LDC [별첨] Web Resource Cache 적용 방안(그림 7장), 본문 8장 CDN(그림 2장)
출처: `apps/server/dana/routers/app_version.py` · `bundles.py` · `appver.py`, 폰 `update/WebUpdater.kt` · `BundleVerifier.kt`, `scripts/web_bundle.py` · `check_bundle_size.py` · `check_bridge_level.py`, `ci.yml` web 작업

## 1. 왜 CDN이 없나

참고 문서는 정적 파일을 CDN에 두고 동적 요청만 서버로 보냈다. 다나 화면은 **폰 안 파일**이라 매번 내려받지 않는다. 판이 바뀔 때만 한 번 받고, 그 뒤로는 서버를 기다리지 않는다. 그래서 CDN 대신 '서명된 화면 묶음 + 판 확인'으로 같은 효과(빠른 첫 화면 · 서버 부담 없음)를 얻는다.

## 2. 경로

```mermaid
flowchart LR
  subgraph CI["CI web 작업"]
    B["vite build"] --> Z["크기 예산 150KB"] --> V["브리지 판 확인"] --> S["Ed25519 서명<br/>(판 · sha256 · min_bridge)"]
  end
  subgraph SV["서버 dana"]
    R["/internal/app/web-bundles"] --> BL[("Blob dana-web")]
    T[("web_bundle 표")]
    VER["/v1/app/version"]
    DL["/v1/app/web-bundles/{판}"]
  end
  subgraph PH["폰"]
    U["WebUpdater"] --> C["BundleVerifier(APK 안 공개키)"] --> F[("앱 저장소의 판 폴더")]
    F --> WV["WebView"]
    AP["APK 안 기본 화면"] -.-> WV
  end
  S -->|"① 등록(내부 비밀)"| R
  R --> T
  U -->|"② 앱 켤 때"| VER
  U -->|"③ 새 판만"| DL
  DL --> BL
  L["범례: 실선 = 배포 경로 · 점선 = 비상 시 기본 화면"]
```
그림 J1. 화면 묶음 경로

## 3. 캐시 규칙

| 대상 | 캐시 | 바뀌는 때 |
|---|---|---|
| 폰 안 화면 묶음 | 폰 저장소에 영구(판 폴더) | 새 판 확인·서명 성공 뒤 다음 실행 |
| APK 안 기본 화면 | APK와 함께 | APK 새로 깔 때 |
| `/v1/app/version` | 캐시 없음(매번 확인, 응답 작음) | — |
| `/v1/app/web-bundles/{판}` | 판 번호가 고정이라 내용 불변 | 판이 새로 생길 때만 |
| CORS 사전 확인 | 하루(Access-Control-Max-Age 86400) | — |
| 글꼴 | 묶음과 따로(124KB · 33KB) | 글꼴이 바뀔 때 |
| API 응답 | 캐시 안 함 · gzip(1KB 이상) | — |

## 4. 안전장치

| 장치 | 내용 |
|---|---|
| 서명 | CI가 Ed25519로 서명, 폰은 APK 안 공개키로 확인 → 서버를 믿지 않아도 된다 |
| 크기 | 10MB 넘으면 서버가 거부(413 APP0003), JS 150KB(gzip) 넘으면 CI 실패 |
| 브리지 판 | 묶음이 요구하는 min_bridge가 폰보다 높으면 주지 않음(그 폰은 APK가 먼저) |
| 판 중복 | 같은 판 등록은 409 APP0006 |
| 실패 | 확인 실패하면 지금 판 유지 |
| 비상 스위치 | `/internal/app/policy` web_mode=BUILTIN → 모든 폰이 APK 안 화면 |
| 최소 판 | min_native보다 낮은 APK는 /v1 업무 요청에 426 → 업데이트 안내 |

## 5. 확인 방법

| 확인 | 방법 | 기대 |
|---|---|---|
| 지금 판 | 서버 device.app_version(폰이 보내는 X-Dana-App n.w.b) | w = 최신 판 |
| 서버 응답 시간 | 응답 머리글 Server-Timing | app;dur 수 ms |
| 등록 | CI web 작업 마지막 단계 로그 | 201 |
| 비상 스위치 | /v1/app/version 응답 web=null, web_mode=BUILTIN | 기본 화면 |

## 6. 보호자 웹

같은 React 묶음을 서버가 정적 파일로 `dana.yoonmaru.com`에 싣는 것이 계획이다(아직 서버에 올리지 않음). 실을 때는 판 폴더 경로로 내용 불변 캐시, 첫 문서만 캐시 없음으로 한다.
