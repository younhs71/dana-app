# 다나 테스트 정책

기준: main 5c1be27(2026-12-12). 근거 문서: [테스트계획서 v0.61](다나_테스트계획서_v0.61.md) 7·8장, [개발표준정의서 v0.51](다나_개발표준정의서_v0.51.md) 11장, `.github/workflows/ci.yml`, `scripts/two_phone/README.md`, `scripts/ocr_eval/README.md`.
시험 기록(결과서·결함대장·시나리오)은 저장소 밖 프로젝트 문서 `claude/테스트/`에 있다. 이 문서는 규칙만 둔다.

## 1. 테스트 종류별 기준

| 종류 | 무엇을 보나 | 도구 | 어디 |
|---|---|---|---|
| 단위 · 서버 | 규칙 모듈·라우터·권한(RLS)·동기화 | pytest + pytest-cov | `apps/server/tests/` |
| 단위 · 화면 | 함수·데이터 규칙, 화면 컴포넌트 | vitest + Testing Library(jsdom) | `apps/mobile/web/src/**/*.test.ts(x)` |
| 단위 · 폰 | Kotlin 순수 로직(변환·복용 계획) | JUnit(`testDebugUnitTest`) | `apps/mobile/android/app/src/test/` |
| 통합 · 화면 흐름 | 인트로 시작 길 둘을 끝까지 + MVP1·1.5 기능 한 번씩(메모리 저장소) | Playwright `journey.mjs` | `apps/mobile/web/scripts/` |
| 통합 · 접근성 | 주요 화면 WCAG 2.2 AA | axe + Playwright `a11y.mjs` | `apps/mobile/web/scripts/` |
| 통합 · 서버 | 초대받은 보호자 길 등 서버가 있어야 하는 흐름 | pytest(`test_people_sync`·`test_family_erase` 등) | `apps/server/tests/` |
| E2E · 두 폰 | 연결 · 먹었어요 · 많이 아파요 · 응원 4흐름 | 에뮬레이터 2대 + 시험 서버 `e2e.mjs` | `scripts/two_phone/`, `two-phone.yml` |
| E2E · 수동 회차 | 단위·통합 시나리오(UT/IT/US/CC) 화면 수행 | 에뮬레이터 2대 + CDP 스크립트 | 브랜치 `qa/toolkit`·`qa/desk-cdp`·`qa/desk-refresh` |
| OCR 검증 | 약봉투·처방전 인식 결과를 참조 결과와 칸별 비교 | `scripts/ocr_eval`(ocreval 빌드) | 데스크탑 시험 폴더 |
| 실기기 | 알람·잠금·카메라·푸시 등 에뮬레이터로 못 보는 것(약 45건) | 실제 폰(USB) | 묶음목록 `claude/테스트/다나_실기기시험_묶음목록_v0.1` |

시험 제목 연결: vitest의 describe·it 제목에 시나리오 ID(예: `UT-MN7-01`)를 적고, 서버 pytest는 함수 위에 `@pytest.mark.scenario("UT-SV-03")`를 붙인다(conftest가 junit xml에 남김). 시나리오와 내용이 분명히 같을 때만 잇고, 시험에는 있는데 시나리오에 없으면 시나리오 행을 먼저 더한다. `python3 scripts/test_results_to_scenarios.py`(머리글 사용법)가 vitest JSON·pytest junit xml(`--pytest`)로 시나리오 csv의 결과·수행일·앱 판 칸을 채운다. csv에는 사람이 읽을 '화면 이름'·'한 줄 제목'·'연결된 시험' 칸이 ID 옆에 있다.

시나리오 ID 규칙: UT(단위) · IT(통합) · US(사용성) · CC(화면 공통 점검). 결함·개선은 반드시 시나리오 ID를 단다. 시나리오 밖에서 찾으면 시나리오를 먼저 더한다.

## 2. 실행 명령어

서버(`apps/server`)
```bash
pip install -r requirements-dev.txt
ruff check . && ruff format --check . && mypy
PYTHONPATH=. python scripts/gen_phone_schema.py --check     # 폰 스키마 = schema_spec
python -m pytest -q                                           # 기본 SQLite, 커버리지 70% 미만이면 실패
DANA_TEST_DATABASE_URL=postgresql+psycopg://<계정>@localhost:5432/dana python -m pytest -q   # PostgreSQL(슈퍼유저 아닌 계정, RLS 확인)
pip-audit -r requirements.txt
```

화면(`apps/mobile/web`)
```bash
npm ci && npm audit --omit=dev --audit-level=high
npm run lint && npx vitest run && npx tsc -b && npx vite build
npx vite preview --port 4173 &   # 아래 둘의 전제
node scripts/a11y.mjs
node scripts/journey.mjs
```

저장소 루트
```bash
python3 scripts/check_bundle_size.py apps/mobile/web/dist   # JS gzip 150KB 이하
python3 scripts/check_bridge_level.py                       # 웹·네이티브 브리지 판 같음
```

폰(`apps/mobile/android`, 먼저 `apps/mobile/web`에서 `npx vite build && npx cap sync android`)
```bash
./gradlew --no-daemon ktlintCheck testDebugUnitTest assembleDebug
```

에뮬레이터(데스크탑 러너 `dana-emu`가 켜져 있을 때)
```bash
gh workflow run two-phone.yml --ref main                    # 두 폰 자동 시험
# 수동 회차: qa/desk-refresh에 빈 커밋 push → 두 에뮬레이터 재설치·서버 재기동(DB 새로 만듦 → 폰 pm clear 후 재가입)
#           qa/desk-cdp에 scripts/qa/cdp.json push → 단계 실행. 도구 사용법은 qa/toolkit 브랜치 README
```
qa/* 브랜치는 일반 fetch로 갱신되지 않은 적이 있다. `git fetch origin +refs/heads/<브랜치>:refs/remotes/origin/<브랜치>`로 받는다.

## CI에서 언제 무엇을 도는가 (2026-12-27, 희성님 승인)

| 때 | 서버 | 화면 | 그 밖 |
|---|---|---|---|
| PR(병합 전) | 전체(PostgreSQL, 4개씩 나란히) · 린트 · 타입 · 취약점 | 전체: 린트 · 단위 · **흐름 시험(journey)** · 접근성 · 화면 비교 390×844 · 360×780 · 344×700 · 크기 예산 (세 작업으로 나눔) | 바뀐 곳의 관리자 · 안드로이드 |
| 배포 전(짝수 정시 · 야간 병합 · 긴급 수동) | **핵심만** `apps/server/tests/core.txt` | 단위 · 타입 · 흐름 시험(journey) · 크기 예산 · 브리지 판 | 앱 코드가 바뀌면 APK 단위 시험 |
| 밤 전체(03:37 KST, 수동은 `full_test`) | 전체 + SQLite | PR과 같음 | 관리자 · 안드로이드까지. 배포 안 함, 실패하면 메일 |
| 낮 main 병합(배포 없음) | 돌지 않음(PR에서 확인) | 돌지 않음 | 온톨로지 · 인프라 검사만 |

- 핵심 시험: 약 기록 · 동기화 · 가족에게 보임 · 가입 · 초대 · 진료 한 장 · 초기화 · 권한(RLS). 새 시험 파일이 이 흐름이면 `core.txt`에 더한다.
- DB 마이그레이션은 모든 서버 시험이 빈 DB에 처음부터 올리며 확인한다.
- 알람이 실제로 울리는지는 자동 점검에 없다(실기기).
- 로컬에서 `-n`으로 PostgreSQL 시험을 나눠 돌리려면 `dana_gw0`…`dana_gw3` DB를 먼저 만든다.

## 3. "작업 완료"로 인정하는 기준

PR(코드 변경) — 모두 만족해야 병합한다. 병합은 팀장, CI가 모두 초록일 때만.
- 린트·정렬 위반 0(ruff · eslint · prettier · ktlint), 타입 오류 0(mypy · tsc)
- 시험 전부 통과: pytest(PostgreSQL. SQLite는 밤 전체 점검) · vitest · journey · JUnit
- **서버 커버리지 70% 이상**(`--cov-fail-under=70`). 화면·Kotlin 커버리지 목표는 [미확정](개발표준 11.1 "화면 개발이 시작되면 정한다")
- 접근성(axe) 통과, 화면 크기 예산·브리지 판 확인 통과, 폰 스키마 검사 통과
- 디자인 4검사(B0 · CI-01, UT-ALL-DSN01): ① tsx 색 직접 값 0 · `style={{ }}` 84 이하 ② CSS 단계 ③ 중복 선택자 — `src/ui/design.test.ts`(vitest) ④ 390×844 화면 비교 차이 0.5% 이하 — `node tests/visual/capture.mjs && node tests/visual/compare.mjs`(빌드·preview 뒤). 기준 그림 `tests/visual/baseline/{화면ID}.png`은 희성님 승인분만, 바꾸는 PR 본문에 승인 날짜. CI가 캡처를 산출물(visual-실행번호)로 올린다
- 알려진 취약점 없음: pip-audit, npm audit(high 이상)
- journey.mjs는 CI가 돈다(2026-12-27부터, PR과 배포 전).

앱·동기화·서버가 바뀐 main 커밋
- 두 폰 자동 시험 통과(CI 병합 조건은 아님). 실기기 배포 전에는 필수.

결함 조치
- 개발: PR이 main에 병합되고 배포 판(앱 `0.1.{실행번호} · 커밋7` / 화면 `web 커밋7`)을 결함대장에 적으면 "수정완료".
- 시험: 같은 커밋으로 재시험 + 주변 회귀 통과 시 "종결". **재시험·종결은 시험 세션 한 곳에서만** 한다.
- 설계 대조(모양) 결함은 폰 확인 + 다음 갭분석 '같음'이 둘 다 있어야 종결.

단계 종료(테스트계획서 7장)
- T4 시스템: '상' 100%, '중' 90% 이상 통과, 치명·높음 결함 0
- T6 인수: MVP 요구사항 '확인', 치명·높음 결함 0, 보통 결함은 처리 계획
- T7 파일럿 진입: Q-27·Q-29 결정 필요 — [미확정]

## 4. 클라우드 vs 로컬

| 클라우드에서 가능(클라우드 세션 · GitHub 러너) | 로컬 필요 |
|---|---|
| pytest(SQLite), CI에서는 PostgreSQL 16 서비스 컨테이너 | PostgreSQL 대상 pytest를 세션에서 돌릴 때 로컬 PostgreSQL |
| vitest · tsc · eslint · vite build | 두 폰 자동 시험(데스크탑 러너 `dana-emu`, 에뮬레이터 5554·5556, 서버 8000) |
| a11y.mjs · journey.mjs(Playwright 크로미움) | 수동 회차(에뮬레이터 5570·5572, WSL 시험 서버 8100) |
| ruff · mypy · pip-audit · npm audit | OCR 검증(ocreval 빌드 + 에뮬레이터 또는 노트북 연결 폰, 사진은 데스크탑에만) |
| Gradle ktlint · JUnit · assembleDebug(GitHub 러너) | 실기기 약 45건(USB 폰, **보류 중** — 희성님 결정 2026-12-07) |

- CI 작업은 저장소 변수 `CI_RUNNER`가 있으면 데스크탑 러너에서, 없으면 ubuntu-latest에서 돈다.
- 클라우드 세션은 GitHub 워크플로로 데스크탑 러너를 부를 수 있다(qa/* 브랜치 push). 러너 PC가 꺼져 있으면 작업이 대기한다 → 희성님께 PC를 켜 달라고 요청.
- 클라우드 세션의 PC 연결 셸은 USB 폰에 닿지 않는다(2026-12-07 확인). 실기기는 폰이 연결된 PC의 로컬 세션에서 한다.
- 에뮬레이터에는 푸시(FCM)가 없다. 푸시 관련은 실기기·서버 시험으로 본다.

## 5. 테스트 데이터 규칙(개인정보·건강정보)

- **실제 사람의 이름·병명·약 이름·사진을 시험·문서·커밋·로그 어디에도 쓰지 않는다.** 가명·집계만 쓴다.
  - 시험 사람: haneul · 엄마 · Dad · Mina · Son
  - 시험 약: Mefa · Meca · Mexa · Meda · Mezz. 시험 서버 시드의 가짜 약 이름에는 "(시험)"을 붙인다.
- 시험은 **시험 서버(SQLite)에서만** 한다. 실제(가족용) 서버·DB의 데이터로 시험하지 않는다. 시험 APK에는 실제 서버 주소가 없다.
- 시험 훅은 시험 빌드·시험 서버에만 있다.
  - 화면: `window.__danaFailWrite(대상, n)`, `window.__danaNow(시각)`(`VITE_TEST_CLOCK=1` 빌드만)
  - 서버: `POST /test/faults`, `POST /test/faults/seed`(`DANA_TEST_FAULTS=1` + SQLite일 때만, DEC-012)
- OCR 사진과 사진별 결과(약 이름 포함)는 저장소에 넣지 않는다. 데스크탑 시험 폴더에만 둔다. 문서에는 집계만.
- 초대 토큰·코드는 가린다. 토큰·API 키·비밀 URL·비밀번호는 시험 코드·문서·로그에 쓰지 않는다. CI 전용 값(`ci-only` 등)만 예외.
- 시험 세션은 `/internal/app/policy`를 호출하지 않고 관리자 자격 증명을 다루지 않는다.
- 서버 응답·로그·오류에 이름·약·아픈 곳이 나오지 않는지 리뷰에서 본다(개발표준 11.2).

## 6. 결함 등급과 기록

- 등급: 치명(건강·안전·개인정보 즉시 영향) · 높음(핵심 흐름 막힘) · 보통/중간(우회 가능) · 낮음(보기). 처리 시한은 테스트계획서 8장.
- 결함대장 `claude/테스트/다나_결함대장.md`(열린 건만) · 종결분 `…_종결분.md` · 개선요청대장. 다음 결함 ID는 D-122.
- 대장은 저장 직전에 다시 읽고, 자기 칸(시험/개발)만, 바뀐 줄만 고친다.

## CI 경로 분리(2026-12-13, 희성님 승인)

- 변경 경로별 실행: apps/server → server, apps/admin → admin, apps/mobile/web → web, apps/mobile/android·브리지 → android(APK). 문서만 바뀐 PR은 건너뜀(기존). 수동 실행은 모두 돈다.
- 서버 배포(server-deploy)는 서버·DB 시험(pytest, 마이그레이션 포함)만 통과하면 열린다. 관리자·앱 시험 실패는 막지 않는다. main 푸시에서 관리자·인프라가 바뀌어 이미지가 바뀌면 서버 시험도 같이 돌아 필수 검사를 지킨다. 관리자 화면은 배포 때 tsc·빌드가 통과해야 이미지에 실린다.
- APK 업로드·배포 메일은 앱 코드(android·브리지) 변경 푸시, 또는 수동 실행에서 입력 send_apk_mail을 켰을 때만. ci.yml·화면 변경으로는 나가지 않는다.
- ci-gate: 항상 도는 단일 확인 작업(실패·취소만 실패). 브랜치 보호의 필수 검사는 이것 하나로 건다(현재 main은 보호 규칙 없음 — 켤 때 ci-gate만 지정).
- 시간 의존 시험: 서버 시험 conftest가 시계 구역을 Asia/Seoul로 고정(서울 자정 근처 날짜 어긋남 방지).
