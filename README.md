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

## 로컬 실행

```
cd apps/server && pip install -r requirements-dev.txt && python -m pytest -q
cd apps/mobile/web && npm ci && npx vitest run && npx vite build
```

## 원칙

- 구앱 `daon_care`는 고치지 않는다. 읽기·참고만 한다.
- 토큰·API 키·비밀번호·계정 정보는 저장소·코드·문서에 두지 않는다.
- 요구사항 ID를 커밋·시험 이름에 붙여 추적한다.
