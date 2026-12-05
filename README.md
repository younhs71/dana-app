# 다나 (DANA)

Daily Assist, Never Alone — 매일 곁에서, 늘 함께.
치료 중인 환자의 복약·증상 기록을 돕고 가족(보호자)과 함께 지켜보는 안드로이드 앱.

## 구조

```
apps/mobile/web       React 화면 (서명된 화면 묶음으로 배포, APK 재설치 없음)
apps/mobile/android   안드로이드 껍데기 (Capacitor + Kotlin: 토큰·판·폰 기능·백그라운드 동기화)
apps/server           API 서버 (Python FastAPI + PostgreSQL)
infra/                Azure 인프라 코드 (Bicep, 리전은 설정값 하나)
scripts/              화면 묶음 서명·등록, 브리지 판·크기 예산 확인
docs/                 설계 문서
```

## 최소 배포 구조

| 바뀐 곳 | CI 작업 | 결과 |
|---|---|---|
| apps/server/** | server | dana-api 새 판 |
| apps/mobile/web/** | web | 서명된 화면 묶음 등록 → 폰이 다음 실행 때 교체 |
| apps/mobile/android/**, 브리지 판 | android | 새 APK (폰 기능이 바뀔 때만) |
| infra/** | infra | Bicep 검증, 배포는 수동 |

- 화면은 WebView 안에서 `fetch`로 dana-api를 바로 부른다. 토큰은 네이티브(Keystore)가 보관하고 화면에는 메모리로만 넘긴다.
- 화면이 새 폰 기능을 쓰기 시작할 때만 브리지 판(`level.ts` · `Bridge.kt`)을 올린다.
- 서버 `/v1`은 하위 호환만. 깨는 변경은 `/v2`.

## 푸시 · 도메인 연결

- **푸시(FCM)**: 구글 Cloud Shell에서 `infra/push_setup.sh`를 한 번 실행한다. Firebase 앱 등록, 앱 설정값(Variables `DANA_FCM_*`, Secret `DANA_FCM_API_KEY`), 서버 발송 키(Secret `DANA_FCM_SERVICE_ACCOUNT`)를 GitHub에 바로 넣고 CI를 돌린다. 값은 화면·저장소에 남지 않는다.
- **도메인**: Cloudflare DNS에 CNAME·`asuid` TXT를 넣으면(프록시 끔) CI 배포가 `infra/domain.sh`로 확인해 이름 등록 → 무료 관리 인증서 발급·연결까지 한다. 넣을 값은 배포 작업 요약에 나온다.
- 서버는 다나 전용 Container Apps 환경 `dana-cae`(WorkloadProfiles 모드)의 `dana`(구앱 환경은 Express라 사용자 도메인이 안 됨). 예전 `dana-api`와 첫 시도 `dana-env`·`dana-server`는 정리 전까지 남아 있다.
- `https://dana-api.yoonmaru.com/healthz`가 살아 있으면 CI가 APK·화면 묶음의 서버 주소를 그쪽으로 바꾼다(아니면 Azure 기본 주소).

## 로컬 실행

```
cd apps/server && pip install -r requirements-dev.txt && python -m pytest -q
cd apps/mobile/web && npm ci && npx vitest run && npx vite build
```

## 원칙

- 구앱 `daon_care`는 고치지 않는다. 읽기·참고만 한다.
- 토큰·API 키·비밀번호·계정 정보는 저장소·코드·문서에 두지 않는다.
- 요구사항 ID를 커밋·시험 이름에 붙여 추적한다.
