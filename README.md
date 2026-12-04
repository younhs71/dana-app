# 다나 (DANA)

Daily Assist, Never Alone — 매일 곁에서, 늘 함께.
치료 중인 환자의 복약·증상 기록을 돕고 가족(보호자)과 함께 지켜보는 안드로이드 앱.

## 구조

```
apps/mobile   안드로이드 앱 (네이티브 껍데기 + React 화면)
apps/server   API 서버 (FastAPI + PostgreSQL)
infra/        Azure 인프라 코드 (Bicep, 리전은 설정값 하나)
docs/         설계 문서와 결정 기록(ADR)
```

## 원칙

- 구앱 `daon_care`는 고치지 않는다. 읽기·참고만 한다.
- 토큰·API 키·비밀번호·계정 정보는 저장소·코드·문서에 두지 않는다.
- 요구사항 ID를 커밋·시험 이름에 붙여 추적한다.
