# 다나 아키텍처 요약

기준: 아키텍처정의서 v0.6(2026-12-05, PR #71) + **v4.0 개정(2026-12-12, 확정 와이어프레임 B4 v4.2 기준)**. 4.0 개정분(원칙 변경 P-1~P-5·새 API·새 표·디자인 CI·OTA 기준)은 드라이브 20_설계/공통에, 데이터 사전 최신(v4.39 — v4.39는 같은 병 모임 계획 표(아직 없음) · v4.38은 어르신 화면 0067 · v4.36은 진료 한 장 표 2개 0066 · v4.35는 시간 묶음 쉬기 0065 · v4.33은 새 앱 안내 설정 1개 · v4.32는 앱/프로필 초기화 0063 · v4.31은 폰 기종 0062 · v4.25는 IDN-4 Google 주소 초대 0058 · v4.24는 아픈 곳 사진 · 동영상 설정 2개 · v4.23은 IDN-1 마이그레이션 0057 · 설정 2개 · 오류 IDN0001~0007 · v4.22는 Google 인증 account · account_identity · account_person · v4.21은 처방 약 읽기 용법 drug_usage 0056 · v4.20, 공통 4열 · 실제 DB 대조 · 알림 방식 0050 · 초대 구분 0052 · 오류 신고 자동 처리 0053 · 코드 · 설정값 메타 0055)은 [model/다나_데이터사전_v4.37.md](model/다나_데이터사전_v4.37.md)와 드라이브 20_설계/공통에 있고, 다르면 4.0이 앞선다. 상세는 [다나_아키텍처정의서_v0.6.md](다나_아키텍처정의서_v0.6.md)와 [arch/](arch/) 별첨 A~J.
코드로 알 수 있는 세부는 적지 않고 경로만 둔다. 비밀값은 이름만, 값은 쓰지 않는다.

## 1. 시스템 구성

| 구성 | 정함 | 경로 |
|---|---|---|
| 앱 | 안드로이드 APK 하나(`com.yoonmaru.dana`) = Capacitor 껍데기 + Kotlin 폰 기능 + React 화면 묶음(WebView). 모드(표준·크게 보기·아이 폰)는 설정으로 바뀜 | `apps/mobile/android`, `apps/mobile/web` |
| 서버 | FastAPI 서버 1개 `dana`, 도메인별 라우터. Azure Container Apps 전용 환경 `dana-cae`(WorkloadProfiles·Consumption), 0~1개 | `apps/server/dana`, `infra/main.bicep` |
| DB | PostgreSQL 16(구앱 서버 공유, DB `dana`만 분리). 폰은 SQLCipher 암호화 사본 + outbox | `apps/server/dana/schema_spec.py`, `infra/sql/` |
| 저장소 | Blob `dana-web`(서명 화면 묶음) · `dana-photos` | `infra/main.bicep` |
| 키 | Key Vault `dana-kek`(필드 암호화 KEK) | `apps/server/dana/crypto.py` |
| 외부 | FCM(신호만) · Cloudflare DNS(프록시 끔) · GitHub Actions(CI/CD·tick 20분) · Google Drive(APK 배포) · 폰 안 ML Kit 한글 | `apps/server/dana/push.py`, `infra/domain.sh`, `.github/workflows/` |
| 주소 | `dana-api.yoonmaru.com`(API) · `dana.yoonmaru.com`(초대 링크·앱 링크 확인). 관리 인증서 | 별첨 E |

흐름 요약: 폰이 먼저 쓰고(로컬 우선) outbox로 보낸다 → 서버가 원본 → 다른 폰은 FCM 신호를 받고 pull. 서버가 없어도 알람·복용 기록은 폰에서 계속된다.

## 2. 모듈 구조와 디렉터리 규칙

```
apps/server/dana/        FastAPI 앱 (main.py, deps.py, config.py, errors.py)
  routers/<도메인>.py     도메인당 라우터 하나 — 경로·권한은 여기
  <도메인>.py             규칙 모듈(sync, access, crypto, alerts, people, bundles …)
  schema_spec.py          테이블 정의 원본(서버·폰·테이블정의서가 여기서 나옴)
apps/server/alembic/      마이그레이션
apps/mobile/web/          React 화면 묶음(앱 WebView·보호자 웹 공용)
apps/mobile/android/      Capacitor 껍데기 + Kotlin(com/yoonmaru/dana/…: db, sync, dose, push, ocr, update, net, bridge)
infra/                    Bicep · 첫 배포·도메인·푸시 설정 스크립트 · DB 권한 SQL
scripts/                  CI 보조(화면 묶음 서명·크기 예산·브리지 판·배포 메일)
docs/  docs/arch/         설계 문서 · 아키텍처 별첨
```

규칙
- 도메인 경계 = 라우터 파일 + 테이블 묶음. 다른 도메인 테이블은 그 도메인 모듈 함수로만 쓴다.
- 화면(React)이 판단·서버 호출, Kotlin은 폰 기능·토큰·백그라운드만. 네이티브가 부르는 서버 경로는 `net/PathGuard.kt`에 고정.
- 화면·흐름 변경은 서명 묶음(OTA)으로, APK는 브리지·알람·인식·폰 DB가 바뀔 때만.
- 테이블은 `schema_spec.py` 한 곳에서 고친다(CI가 폰 스키마와 같은지 검사).

## 3. 기술 스택

버전은 파일이 원본: `apps/mobile/web/package.json`, `apps/mobile/android/variables.gradle`·`app/build.gradle`, `apps/server/requirements*.txt`, `apps/server/Dockerfile`, 정리본은 별첨 D.

| 층 | 주 기술 | 선택 이유(한 줄) |
|---|---|---|
| 화면 | React 19 · TypeScript · Vite | 앱과 보호자 웹이 같은 코드, APK 없이 화면 교체 |
| 앱 껍데기 | Capacitor 8 · Kotlin | 화면은 웹, 알람·암호 DB·인식은 네이티브로 |
| 폰 DB | SQLCipher + androidx.sqlite | 인터넷 없이 기록, 파일 전체 암호화 (Room·Hilt·WorkManager 안 씀) |
| 서버 | Python 3.12 · FastAPI · SQLAlchemy 2 · Alembic | 구앱 자산 재사용, 혼자 운영하기 쉬움(12/5 유지 결정) |
| DB | PostgreSQL 16 Flexible B1MS | 무료 범위, 행 수준 보안(RLS) |
| 인프라 | Azure Container Apps · Bicep | 0까지 줄어 월 0원, 다시 만들 수 있게 코드로 |
| 인증 연결 | Azure 관리 ID · Entra DB 인증 · GitHub OIDC | 비밀번호·연결 문자열을 두지 않음 |
| 신호 | FCM | 폰을 깨우는 유일한 무료 경로, 내용은 안 실음 |
| 서명 | Ed25519 | 화면 묶음 위변조 방지, 공개키는 APK 안 |
| 글자 인식 | ML Kit 한글(Play 서비스) | 사진을 폰 밖으로 안 보냄, APK 작게 |

## 4. 데이터 모델 핵심

원본: `apps/server/dana/schema_spec.py`, 설명: [다나_데이터모델정의서_v0.53.md](다나_데이터모델정의서_v0.53.md).

| 묶음 | 핵심 엔티티 | 관계 |
|---|---|---|
| A 사람·챙김 | person, care_link, invite, consent, device | 기기 → 사람 1. 보호자 ─care_link(view/manage)→ 환자 N |
| B 약 | med_bundle, medication, dose_schedule, schedule_item | 사람 → 약 묶음 → 약 → 일정 |
| C 복용 | dose_occurrence, dose_exception, prn_dose | 일정 × 날 → 회차(id = uuid5(일정+날)) |
| D 몸 | symptom_place, symptom_record | 사람 → 기록 |
| E 대화 | chat_room, chat_message | 사람마다 여남이 방, 소식 말풍선 |
| F 알림 | alert_pref, device_setting | 보호자 → 환자별 알림 간격 |
| G 진료 | visit, visit_sheet | 사람 → 진료 |
| 시스템 | person_key, web_bundle, app_policy, metric_event | 사람별 암호 키 · 화면 판 · 정책 |

공통 열: `id`(UUID, 폰 생성) · `person_id` · `version` · `seq` · `updated_by/device` · `deleted_at`. 권한·RLS·암호 키가 모두 사람 단위.
동기화: push(줄마다 결과, base_version 다르면 conflict + 서버 줄) / pull(seq > since). 규칙은 `apps/server/dana/sync.py`.

## 5. API 설계 원칙

| 항목 | 원칙 |
|---|---|
| 경로 | `/v1/<도메인 명사>` 복수형·소문자, 업무 데이터는 `/v1/sync/push`·`pull` 한 길. CI 전용은 `/internal/*` |
| 판 | `/v1`은 하위 호환만, 깨는 변경은 `/v2` 추가. 폰은 `X-Dana-App: n.w.b`, 최소 판 미달 426 |
| 인증 | 기기 토큰(Bearer, 서버는 SHA-256만) → 허용 사람 = 내 사람 ∪ care_link → DB 세션 값(RLS). `/internal/*`는 내부 비밀 머리글, 비밀 없으면 404. (P-7) Google 계정은 사람을 다시 찾는 열쇠로만 회원 `account` · `account_identity`에 붙어 `account_person`으로 사람을 가리키고 평소 세션은 기기 토큰 그대로 |
| 오류 형식 | `{code, message}`, code = 도메인 3자 + 4자리(COM·DEV·APP·FAM·SYN·SUP). 한 번 쓴 코드 뜻은 바꾸지 않음. 목록은 `apps/server/dana/errors.py` |
| 응답 | gzip(1KB+), `Server-Timing`, 본문·로그에 이름·약·아픈 곳 없음 |
| CORS | `https://localhost`(앱) · `https://dana.yoonmaru.com`만 |

## 6. 배포·운영 (요약)

- PR → CI(바뀐 폴더 작업만) → CI 초록이면 main 병합(병합 때는 시험만, 배포 없음) → **짝수 정시(00·02·…·22시 KST) 예약 실행**이 마지막 성공 배포 이후 바뀐 곳만 한 번에 배포(서버·OTA·바뀐 때만 APK, `DANA_DEPLOY=on`일 때. 마이그레이션은 서버 배포 때 순서대로). 야간(20~09시 KST)에는 병합마다 바로 배포. 기준은 태그 `deployed`(마지막 배포 완료 커밋). GitHub 예약이 안 돌아(12/20) 낮 정시는 Claude 예약 작업이 변경이 있을 때만 수동 실행으로 부른다(수동 실행은 태그 이후 증분, 전체는 `full`). 상 결함 긴급도 수동 실행으로 바로 배포. `.github/workflows/ci.yml`, 별첨 C.
- 병합 방법(12/20): main은 병합 대기열(merge queue)을 쓴다. 스레드는 CI가 초록이면 `gh pr merge <번호> --squash --auto`(또는 `gh api repos/{owner}/{repo}/pulls/{n}/ccr/auto_merge -X PUT -f merge_method=squash`)로 대기열에 넣는다 — 대기열이 최신 main 위에서 다시 시험(merge_group 실행, 배포 없음)한 뒤 한 줄로 하나씩 병합하므로 소스가 겹치지 않는다. 대기열에서 빠지면(시험 실패·충돌) 브랜치를 고쳐 다시 넣는다.
- 환경: 로컬 · CI · 가족용(Azure 일본 동부). 파일럿 환경은 [미확정](Q-27).
- 백업: PostgreSQL 자동 7일, Key Vault 소프트 삭제 90일. 별첨 F.
- 로그: Azure 시스템 로그(재시작 · 점검 실패 이유)만 보관소 `dana-logs`에 30일, 하루 0.1GB 한도(12/26 결정, 월 무료 5GB 안). 앱이 찍는 글은 보관하지 않는다. 확인은 `/healthz`·`/readyz`·Server-Timing, `scripts/diag.py server`(서버 지켜보기)·`azure`(지표 · 재시작 이유).

## 7. v4.0에서 바뀐 것 (요약)

- v0.6 이후 추가된 라우터(admin, drugs, legal, metrics, support, test_faults)와 워크플로우(batch-status, drug-sample, cleanup, two-phone)를 4.0 3.1절에 넣었다.
- 원칙(희성님 승인 대상): P-1 화면은 서버를 기다리지 않음(F-01) · P-2 값은 코드 기본값 → 서비스 설정 → 가족 값 세 층 · P-3 버튼은 동작 이름으로(F-02) · P-4 디자인 CI 4검사 · P-5 이름은 데이터 사전. P-6 운영 정책 값은 코드에 박지 않는다 — 유효 기간 · 횟수 · 한도 · 알림 시점 · 선택지 목록은 설정 키(admin_setting, 키마다 기본 · 최소 · 최대는 서버 레지스트리)에 두고 앱은 `GET /v1/app/version`의 `settings`로 받으며 문구 속 숫자는 자리표시자로 채운다(기술 상수 · 보안 가드 · 알림 채널 ID는 예외, 키 목록 · 범위는 데이터 사전 v4.20; 희성님 승인 12/20).
- 새 API(안): 공지·다나 소식 방, 홈 배너, 새 폰 옮기기(QR·6자리 번호 24시간·한 번, 5번 틀리면 10분 잠금), 다시 동의(7일 한 번 미룸), 해제 기기 DEV0003. 초대 링크 24시간·한 번(F-08).
- 새 표(안): notice·notice_read·banner·transfer·policy_doc·admin_audit·job_run·push_log·event_trace, P1 app_config·config_release·scenario_rule·scenario_rev.
- 보관: 문의 본문·사진 1년(purge_at), 읽은 값 공유분은 문의 종료 즉시 삭제, 약관은 policy_doc 판으로.
- (희성님 확정 12/25) P-7 계정 · 세션: 평소 세션은 기기 토큰(인증 화면 0회), Google 계정은 선택 연결하는 복구 열쇠(Google sub 키 해시만 서버), 가족 연결은 자기 기록을 관리하는 환자 · 보호자만 계정 필수(아이 폰 · 가상 환자 제외), 자동 병합 금지, 기록 불러오기는 서버에 올라간 기록까지. 휴대폰 본인확인 · CI · DI 보류. 상세 [다나_Google인증_가족연결_설계_v4.1.md](다나_Google인증_가족연결_설계_v4.1.md).
