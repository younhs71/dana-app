# [별첨 F] 백업·복구 정책 v0.6

다나 아키텍처정의서 v0.6 나-10의 별첨 · 작성: 클로이 · 2026-12-05 · 참고: LDC [별첨] 백업 대상 및 정책 · aurora DB 백업/복구 관리(그림 5장)
출처: `infra/main.bicep`(Key Vault 소프트 삭제·제거 보호), 아키텍처 v0.54 나-2.2(PostgreSQL 백업 7일), 보안설계서 v0.51 5·10장, 폰 `sync/Retention.kt`
참고 문서는 콘솔 화면 캡처로 설정을 보였다. 이 판은 **확인 명령과 기대 결과**로 대신하고, 캡처는 1.0 Word 판에서 붙인다.

## 1. 범위

물리적 백업(DB·파일·키·설정)만 다룬다. 접속·기록 이력처럼 앱 기능으로 남는 것은 데이터모델정의서에서 다룬다.

## 2. 백업 대상과 정책

| 구분 | 대상 | 대상 여부 | 방법 | 주기 | 보관 | 설정 위치 | 비고 |
|---|---|---|---|---|---|---|---|
| DB | PostgreSQL 서버(DB dana · daoncare) | O | Azure 자동 백업(전체 + 트랜잭션 로그) | 매일 · 로그 수시 | **7일** | 서버 설정(구앱 생성, 저장소 밖) | 특정 시점 복원(PITR) |
| DB | dana(큰 변경 전) | O | pg_dump(수동, Entra 토큰) | 마이그레이션 전 | 작업 끝날 때까지 | — | 보관 파일은 개인정보 → 작업 PC에 남기지 않음 |
| 파일 | Blob dana-web(화면 묶음) | X | CI가 다시 만듦 | — | — | — | 판 기록은 web_bundle 표(DB 백업에 포함) |
| 파일 | Blob dana-photos | △ | 저장소 LRS 3중 복제만 | — | — | Storage | 폰 사본·다시 찍기로 대체(가족용 허용) |
| 키 | Key Vault dana-kek | O | 소프트 삭제 · 제거 보호 | — | 90일 | main.bicep | **잃으면 암호 열을 읽을 수 없다** |
| 비밀 | GitHub Secrets | O | 다시 만들기(bootstrap · push_setup) | — | — | GitHub | 화면 서명 키·APK 서명 키는 바꾸지 않는다 |
| 설정 | Bicep · 스크립트 · SQL · 워크플로우 | O | Git | 커밋마다 | 영구 | 저장소 | — |
| 이미지 | 서버 이미지 | O | ACR 태그(커밋 SHA) | 배포마다 | 정리 전까지 | Registry | 되돌리기 용 |
| APK | 배포 APK | O | 드라이브 파일 판 기록 | 배포마다 | 드라이브 정책 | Google Drive | — |
| 폰 | 폰 DB | X | 서버 원본에서 다시 받기 | — | 폰 사본 90일 | Retention.kt | allowBackup=false(폰 백업 제외) |
| 로그 | 서버 로그 | X | 저장소 없음 | — | — | — | 나-4 한계 |

## 3. 현재 설정 확인 (명령 → 기대 결과)

| 확인 | 명령(Cloud Shell) | 기대 |
|---|---|---|
| DB 백업 보존 | `az postgres flexible-server show -g <RG> -n <PG> --query backup` | backupRetentionDays 7, geoRedundantBackup Disabled |
| 가장 이른 복원 시각 | 같은 결과의 earliestRestoreDate | 7일 전 근처 |
| Key Vault 보호 | `az keyvault show -n <KV> --query "properties.[enableSoftDelete,softDeleteRetentionInDays,enablePurgeProtection]"` | true · 90 · true |
| 키 판 | `az keyvault key list-versions --vault-name <KV> -n dana-kek -o table` | 서버 설정 DANA_KEYVAULT_KEY_ID의 판이 있음 |
| 이미지 | `az acr repository show-tags -n <ACR> --repository dana-api -o table` | 최근 배포 SHA들 |

(`<RG>` 등은 GitHub Variables의 이름에 해당하는 값.)

## 4. 복구 절차

### 4.1 DB 특정 시점 복원

```mermaid
flowchart TB
  A["① 사고 시각 확인(잘못된 배포·지워진 기록)"] --> B["② 서버 배포 멈춤: DANA_DEPLOY=off"]
  B --> C["③ az postgres flexible-server restore --source-server <PG> --restore-time <시각> -n <새 이름>"]
  C --> D["④ 새 서버에 Entra 관리자 · dana-role.sql(관리 ID 권한)"]
  D --> E["⑤ 저장소 변수 DANA_PG_NAME = 새 이름 → CI 수동 실행(Bicep)"]
  E --> F["⑥ /readyz 200 · 두 폰 pull 확인 · 보호자 화면 확인"]
  F --> G["⑦ DANA_DEPLOY=on · 옛 서버는 일주일 뒤 삭제(구앱 DB도 들어 있음 — 구앱 연결 확인 뒤)"]
```
그림 F1. DB 복구 순서

주의: PostgreSQL 서버는 구앱과 같이 쓰므로 서버 단위 복원은 구앱 DB(daoncare)도 같은 시각으로 되돌린다. 다나만 되돌리려면 복원한 새 서버에서 `pg_dump -d dana` → 원래 서버에 다시 넣기(구앱 영향 없음, 권장).

### 4.2 그 밖의 복구

| 사고 | 절차 | 걸리는 시간 |
|---|---|---|
| 잘못된 서버 배포 | 이전 SHA 이미지로 Bicep 재배포(CI 수동 실행 또는 되돌리는 PR) | 10분 |
| 잘못된 화면 묶음 | `/internal/app/policy` web_mode=BUILTIN → 고친 묶음 등록 → AUTO | 몇 분 |
| Key Vault 키·금고 삭제 | `az keyvault recover` / `az keyvault key recover`(90일 안) | 몇 분 |
| 리소스 그룹 자원 삭제 | Bicep 재배포(새 자원) + DB 복원 + 키 복구 | 1시간 |
| 내부 비밀 노출 | bootstrap 재실행(새 내부 비밀) → 배포 | 10분 |
| FCM 키 노출 | push_setup.sh 재실행(키 교체·이전 키 삭제) | 10분 |
| 폰 분실·교체 | 새 폰 등록 → 초대로 같은 사람 연결 → since=0 받기. 옛 기기는 폐기(revoked_at) | 몇 분 |

## 5. 목표

| 항목 | 가족용 목표 | 파일럿(제안) |
|---|---|---|
| 잃어도 되는 양(RPO) | 몇 분(PITR) · 폰은 outbox에 남음 | 같음 |
| 다시 쓰기까지(RTO) | 1시간 | 30분, 복구 연습 1회 |
| 백업 보관 | 7일 | 14~35일 검토 |
| 지역 중복 백업 | 끔 | 검토 |

## 6. 파기와 백업

탈퇴 → 즉시 비공개 → 30일 뒤 행 삭제 + person_key 삭제. person_key가 없으면 7일 백업 안의 암호 열(E)도 풀 수 없다(암호학적 파기, 보안설계 5장). 백업 기간(7일)이 파기 유예(30일)보다 짧으므로, 삭제된 행이 복원으로 되살아나는 경우는 복원 시각이 삭제 전일 때뿐이고 그때도 키가 없으면 읽을 수 없다.
