# [별첨 A] 도메인 API 설계 v0.6

다나 아키텍처정의서 v0.6 가-3의 별첨 · 작성: 클로이 · 2026-12-05 · 참고: LDC [별첨] 도메인기반 마이크로서비스 설계(그림 4장)
출처: `apps/server/dana/main.py`, `routers/*.py`, `errors.py`, `schema_spec.py`(main `b07f63a`)

## 1. 설계 원칙

다나는 도메인 주도 설계의 두 원칙(도메인 안은 높은 응집, 도메인 사이는 느슨한 결합)을 **서버 하나 안에서** 지킨다.

| 원칙 | 다나에서 |
|---|---|
| 명확한 경계 | 도메인 = 라우터 파일 하나 + 테이블 묶음 하나. 다른 도메인의 테이블은 그 도메인 모듈 함수로만 쓴다 |
| 독립 배포 | 지금은 서버 이미지 하나(가족 규모·0원). 화면은 화면 묶음으로 따로 배포(별첨 J) |
| 기술 다양성 | 쓰지 않음. 서버 Python 하나, 화면 TypeScript 하나, 폰 Kotlin 하나 |
| 나눌 수 있게 | 동기화·알림이 커지면 같은 경계로 서버를 나눌 수 있도록 공용 상태는 DB에만 |

## 2. 도메인 분류

```mermaid
flowchart TB
  subgraph CORE["핵심 도메인 — 약 먹는 일"]
    M["약<br/>med_bundle · medication · dose_schedule · schedule_item · prn_rule · med_change"]
    D["복용 기록<br/>dose_occurrence · dose_exception · prn_dose"]
    B["몸 기록<br/>symptom_place · symptom_record · no_symptom_day"]
    C["대화방(여남이)<br/>chat_room · chat_message · scenario_def · scenario_state · phrase"]
    V["진료<br/>visit · visit_sheet"]
  end
  subgraph SUP["받침 도메인"]
    P["가족<br/>person · care_link · invite · consent · life_time · busy_window"]
    DV["기기<br/>device"]
    N["알림<br/>alert_pref · device_setting · person_setting"]
    AV["앱 판<br/>web_bundle · app_policy"]
    SYS["시스템<br/>person_key · metric_event"]
  end
  P --- M & D & B & C & V
  N -.-> D
  L["범례: 실선 = 사람(person_id)으로 묶임 · 점선 = 알림이 기록을 읽음"]
```
그림 A1. 다나 도메인 지도

## 3. 라우터와 데이터 소유

```mermaid
flowchart LR
  subgraph R["서버 dana — 라우터"]
    r1["health"]
    r2["devices"]
    r3["people"]
    r4["sync"]
    r5["jobs"]
    r6["app_version"]
    r7["links"]
  end
  subgraph T["DB dana"]
    t1[("device")]
    t2[("A 사람·챙김")]
    t3[("B~G 업무 표")]
    t4[("alert_pref 등 F 알림")]
    t5[("web_bundle · app_policy")]
    t6[("person_key")]
  end
  r2 --> t1
  r3 --> t2
  r4 --> t3
  r4 --> t2
  r5 --> t4
  r5 --> t3
  r6 --> t5
  r3 & r4 --> t6
  BL[("Blob dana-web")]
  r6 --> BL
```
그림 A2. 라우터 7개와 테이블 묶음

| 라우터 | 모듈(규칙) | 소유 테이블 | 읽는 테이블 |
|---|---|---|---|
| health | — | — | DB 연결만 |
| devices | deps.py | device | — |
| people | people.py · access.py | person · care_link · invite · consent | device |
| sync | sync.py · rows.py · access.py | B 약 · C 복용 · D 몸 · E 대화 · F 설정 · G 진료 · life_time · busy_window | person · care_link |
| jobs | alerts.py · plan.py · push.py | (소식 말풍선은 chat_message에 씀) | dose_* · alert_pref · device |
| app_version | appver.py · bundles.py | web_bundle · app_policy | — |
| links | — | — | — |

## 4. API 목록

| # | 메서드 | 경로 | 도메인 | 권한 | 하는 일 | 주요 오류 |
|---|---|---|---|---|---|---|
| 1 | GET | /healthz | 상태 | 없음 | 살아 있음 | — |
| 2 | GET | /readyz | 상태 | 없음 | DB 연결 확인 | 503 COM0001 |
| 3 | GET | /v1/version | 상태 | 없음 | 서버 빌드 | — |
| 4 | POST | /v1/devices | 기기 | 없음(X-Dana-App) | 기기 토큰 발급(한 번만 보임) | — |
| 5 | GET | /v1/me | 기기 | 기기 토큰 | 이 폰의 사람·기기 id | 401 DEV0001·DEV0002 |
| 6 | POST | /v1/me/person | 가족 | 기기 토큰 | 이 폰의 첫 사람(본인) | 409 FAM0002 |
| 7 | POST | /v1/people | 가족 | 기기 토큰 | 챙길 사람 추가(폰 없어도) | 409 FAM0001 |
| 8 | POST | /v1/invites | 가족 | manage | 역할 담은 초대(링크 7일·1회, 코드 10분) | 403 COM0002 |
| 9 | POST | /v1/invites/accept | 가족 | 기기 토큰 | 초대 받기 | 404 FAM0003 · 410 FAM0004 · 429 FAM0005 · 422 FAM0006 |
| 10 | POST | /v1/sync/push | 동기화 | 기기 토큰 + 줄마다 view/manage | 줄 보내기(최대 500) | 413 SYN0001, 줄마다 conflict·forbidden·invalid |
| 11 | GET | /v1/sync/pull | 동기화 | 기기 토큰 | seq > since 줄 받기(person_id 주면 그 사람 처음부터) | 403 COM0002 |
| 12 | POST | /v1/devices/push | 알림 | 기기 토큰 | FCM 토큰 저장(사람 키로 암호화) | — |
| 13 | POST | /v1/devices/push/test | 알림 | 기기 토큰 | 이 폰으로 시험 신호, 막힌 단계 돌려줌 | — |
| 14 | POST | /internal/jobs/tick | 알림 | 내부 비밀 | 기록 없음 점검·소식·신호 | 404 · 403 |
| 15 | GET | /v1/app/version | 앱 판 | 없음(X-Dana-App) | 받을 화면 묶음·정책 | — |
| 16 | GET | /v1/app/web-bundles/{판} | 앱 판 | 없음 | 서명 묶음 내려받기 | 404 APP0002 |
| 17 | POST | /internal/app/web-bundles | 앱 판 | 내부 비밀 | CI가 서명 묶음 등록 | 413 APP0003 · 400 APP0004·0005 · 409 APP0006 |
| 18 | POST | /internal/app/policy | 앱 판 | 내부 비밀 | 최소 판·web_mode 바꾸기 | 400 APP0007 |
| 19 | GET | /.well-known/assetlinks.json | 링크 | 없음 | 앱 링크 확인(APK 인증서 SHA-256) | — |
| 20 | GET | /i/{토큰} | 링크 | 없음 | 초대 링크 안내 쪽(토큰은 앱이 읽음) | — |

공통: 모든 `/v1/*` 업무 요청은 `X-Dana-App: n.w.b` 머리글이 정책보다 낮으면 426 APP0001(머리글 없는 보호자 웹·운영 도구는 통과). 응답은 1KB 이상 gzip, `Server-Timing` 머리글. 오류 본문은 `{code, message}` 형식(개발표준). 문서 자동 화면(/docs)은 끈다.

## 5. 오류 코드 체계

| 앞자리 | 도메인 | 코드 |
|---|---|---|
| COM | 공통 | 0001 DB 연결 안 됨(503) · 0002 권한 없음(403) · 0003 없는 주소(404) · 0004 요청 형식(422) |
| DEV | 기기 | 0001 토큰 없음 · 0002 모르는·폐기된 기기(401) |
| APP | 앱 판 | 0001 업데이트 필요(426) · 0002~0007 화면 묶음·정책 |
| FAM | 가족 | 0001~0006 사람·초대 |
| SYN | 동기화 | 0001 한 번에 500줄 초과(413) |

## 6. 데이터 분리 기준

| 기준 | 정함 |
|---|---|
| 사람 단위 | 업무 행은 모두 person_id를 가진다(전역 표 device·scenario_def·device_setting 제외). 권한·RLS·암호 키가 모두 사람 단위 |
| 앱 단위 | 앱마다 DB 하나(dana · daoncare). 같은 서버, 권한은 DB 안에서 |
| 폰 사본 | 폰에 두는 표(Y) · 읽기 전용 사본(R: scenario_def) · 서버만(N: device · invite · person_key · metric_event · web_bundle · app_policy) |
| 테이블 정의 원본 | `apps/server/dana/schema_spec.py` 하나 → 테이블정의서(엑셀) · 마이그레이션 · 폰 스키마(CI가 같은지 검사) |
| 새 기록 항목 | 일반 저장 영역(JSON 행)으로 넣어 APK 없이(아키텍처 나-8) |
