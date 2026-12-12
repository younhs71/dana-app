# CLAUDE.md — 다나(DANA) 저장소 안내

다나: 투병·투약 중인 아이·어르신과 보호자를 잇는 건강관리 보조 앱(안드로이드 APK + FastAPI 서버, 화면은 서명된 OTA 묶음).

**작업 전에 반드시 참고**: `docs/architecture.md`, `docs/ui-guide.md`, `docs/test-policy.md`
- [미확정] `docs/ui-guide.md` · `docs/test-policy.md`는 아직 저장소에 없다(12/12 기준). 생기기 전에는
  화면은 `docs/다나_개발표준정의서_v0.51.md` 5장, 시험은 `docs/다나_테스트계획서_v0.61.md`를 본다.
- 결정은 `docs/decisions.md`, 남은 일은 `docs/backlog.md`. 규칙 원본은 `docs/다나_개발표준정의서_v0.51.md`.

## 디렉터리

```
apps/server/dana/       FastAPI 앱 — routers/<도메인>.py, 규칙 모듈, schema_spec.py(테이블 원본), errors.py(오류 코드 원본)
apps/server/alembic/    마이그레이션(versions/NNNN_<요약>.py)
apps/server/tests/      pytest
apps/mobile/web/        React 19 · TS · Vite 화면 묶음(src/api/client.ts가 서버 호출 한 곳, scripts/journey·a11y)
apps/mobile/android/    Capacitor 8 + Kotlin(com/yoonmaru/dana/…: db, sync, dose, push, ocr, update, net, bridge)
infra/                  Bicep · 배포·도메인 스크립트 · DB 권한 SQL
scripts/                CI 보조(화면 묶음 서명·크기 예산·브리지 판) — scripts/two_phone는 손대지 않음
docs/  docs/arch/       설계 문서 · 아키텍처 별첨
.github/workflows/      CI/CD — 손대지 않음(바꿔야 하면 팀장 확인)
```

## 명령

```
# 서버 (apps/server)
pip install -r requirements-dev.txt
ruff check . && ruff format --check . && mypy          # 린트·정렬·타입
service postgresql start
DANA_TEST_DATABASE_URL=postgresql+psycopg://dana:dana-ci@localhost:5432/dana python -m pytest -q
alembic upgrade head && uvicorn dana.main:app --port 8000   # 로컬 실행(start.sh와 같음)

# 화면 (apps/mobile/web)
npm ci
npm run lint            # eslint + prettier --check   (정리: npm run format)
npx tsc --noEmit -p .   # 타입
npx vitest run          # 단위·화면 시험
npm run build           # tsc -b && vite build
npm run dev             # 개발 서버
npx vite preview --port 4173 &  node scripts/journey.mjs && node scripts/a11y.mjs   # 흐름·접근성

# 안드로이드 (apps/mobile/android, Android SDK 필요)
./gradlew ktlintCheck testDebugUnitTest assembleDebug   # 정리: ./gradlew ktlintFormat
```

## 코딩 컨벤션(요약 — 원본은 개발표준정의서 3장)

- 형식은 도구가 정한다: Python ruff(4칸·120자), TS prettier(2칸·120자·세미콜론 없음·작은따옴표), Kotlin ktlint. 손으로 맞추지 않는다.
- 네이밍: Python snake_case, TS 컴포넌트 PascalCase·그 외 camelCase, 상수 UPPER_SNAKE.
  함수는 [동사][목적어](`read_`·`list_`·`create_`·`update_`·`delete_`·`is_`). 단어를 줄이지 않음(`id`·`url`·`db`·`api`만 허용).
  화면 코드·testid는 B5 화면 번호(`C1`, `MA2`, 예 `C1-answer-bar`), 요구사항 ID는 주석에(`FR-MED-004`).
- 에러: 서버 응답 `{code, message}`, code = 영역 3자 + 4자리(COM·DEV·APP·FAM·SYN…). 새 코드는 `errors.py`에 먼저, 한 번 쓴 뜻은 안 바꿈.
  사용자 문구는 화면이 code로 고른다(해요체). 422는 칸 이름만, 입력 값은 돌려주지 않음.
- 트랜잭션: 요청 하나 = 커밋 한 번. 외부 호출(FCM·Blob)은 커밋 뒤.
- 로깅: 형식 `영역.동작 key=value`. **건강정보(약·증상·메모·사진)·토큰·실명·전화번호·요청 본문은 로그에 쓰지 않는다**(UUID·숫자만). 화면은 console.log 금지.
- 주석: 한국어. 파일 머리에 맡은 일 1~3줄 + 근거 문서. '무엇'보다 '왜·조건'. 지운 코드를 주석으로 남기지 않음. `TODO(담당, 조건)`.
- 테이블은 `schema_spec.py` 한 곳에서. 화면·흐름 변경은 OTA, APK는 브리지·알람·인식·폰 DB가 바뀔 때만.
- 시험 데이터·문서에 실명·실제 병명·실제 약 이름을 쓰지 않는다(이름 haneul·엄마·Dad·Mina·Son, 약 Mefa·Meca·Mexa·Meda·Mezz).

## 브랜치 · 커밋 · 병합

- `main`은 늘 배포 가능. 작업은 `feat/…` · `fix/…` · `docs/…` · `ops/…` 브랜치 → PR. main에 바로 올리지 않는다.
- 커밋: `종류: 한국어 요약` 또는 `종류(범위): 요약` (feat · fix · docs · refactor · test · chore · ci · style · ops). 본문에 이유와 요구사항·결함 ID(D-nnn, I-nnn).
- PR은 `.github/pull_request_template.md`의 배포 영향(서버 하위 호환·브리지 판·DB 판)을 채운다. **CI가 모두 초록일 때만 병합.**
- 판 표기: 앱 `0.1.{CI 실행번호} · {커밋7}`, 화면 `web {커밋7}`, 화면만 바뀌면 앱 칸 `변경 없음(OTA)`.

## 보안 · 비밀값

- 토큰·API 키·커넥터 URL·비밀번호·실명번호·계좌번호는 코드·문서·커밋·로그 어디에도 쓰지 않는다(이름만).
- GitHub 인증은 저장소 한정 배포 키만. PAT 쓰지 않음.
