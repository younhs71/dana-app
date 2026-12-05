# [별첨 G] 중요정보 암호화 v0.6

다나 아키텍처정의서 v0.6 나-12의 별첨 · 작성: 클로이 · 2026-12-05 · 참고: LDC [별첨] 중요정보 암호화(그림 3장), 도입 솔루션 키보드 보안 그림(보호 구간 표기)
기준: 보안설계서 v0.51 4·5·8장(S1 확정: Key Vault KEK), 코드 `apps/server/dana/crypto.py` · `infra/main.bicep` · 폰 `db/DbKey.kt` · `net/TokenStore.kt`

## 1. 두 가지 '중요정보'

| 구분 | 무엇 | 다나의 방법 |
|---|---|---|
| ① 접속 정보(설정 비밀) | DB 접속, 저장소 키, 외부 서비스 키 | **두지 않는다.** DB·Blob·Key Vault·ACR은 관리 ID(Entra 토큰). 남은 비밀 2개(내부 비밀·FCM 서비스 계정)는 Container App 비밀로, 소스·설정 파일에 없음 |
| ② 개인 건강 정보(데이터) | 이름·약·아픈 곳·메모 등 민감 열 21개(`schema_spec.py` 기준) | 앱 단 필드 암호화(AES-256-GCM, 사람별 DEK, KEK = Key Vault) |

참고 문서는 접속 정보를 Consul KV·Vault에 두고 애플리케이션 설정에 연결 토큰을 적는 방식을 비교했다. 다나는 관리 ID라 연결 토큰 자체가 없다.

## 2. 키 구조

```mermaid
flowchart TB
  subgraph KV["Azure Key Vault (Standard · RBAC · 소프트 삭제 90일 · 제거 보호)"]
    KEK["dana-kek · RSA 3072<br/>wrapKey / unwrapKey만, 밖으로 안 나옴"]
  end
  subgraph DB["PostgreSQL · person_key 표"]
    W1["wrapped_dek (사람마다)"]
    W2["hmac_key_wrapped (사람마다)"]
    KVV["kek_version"]
  end
  subgraph MEM["서버 메모리 (10분)"]
    DEK["DEK 256비트"]
    HK["인덱스 키"]
  end
  KEK -->|"감싸기"| W1 & W2
  W1 -->|"풀기(관리 ID)"| DEK
  W2 -->|"풀기"| HK
  DEK --> E["E 열 = 판 1B | nonce 12B | AES-256-GCM 암호문 | 태그 16B<br/>AAD = '표.열:행 id'"]
  HK --> B["B 열 = HMAC-SHA256(인덱스 키, 정규화 값)"]
```
그림 G1. 키 구조

## 3. 보호 구간

```mermaid
flowchart LR
  P1["폰 화면(평문, 메모리)"]
  P2[("폰 SQLCipher DB<br/>파일 전체 AES-256, 키 = Keystore로 감싼 난수")]
  T["전송: HTTPS TLS 1.2+"]
  S["서버 메모리(평문, 처리 중만)"]
  D[("PostgreSQL<br/>E 열 = 필드 암호문 + Azure 저장 암호화")]
  F["FCM: 신호만(건강 내용 없음)"]
  P1 --> P2
  P1 -->|"①"| T --> S
  S -->|"② 암호화"| D
  D -->|"③ 복호화"| S --> T --> P1
  S -.-> F
  style P2 fill:#ffe0b2
  style D fill:#ffe0b2
  style T fill:#bbdefb
  style F fill:#eeeeee
  L["범례: 주황 = 저장 암호화 · 파랑 = 전송 암호화 · 회색 = 내용 없음"]
```
그림 G2. 보호 구간

## 4. 무엇을 어떻게

| 보호 코드 | 뜻 | 예 | 저장 |
|---|---|---|---|
| E | 앱 단 필드 암호화 | 부르는 이름, 약 이름·병원·약국, 아픈 곳, 몸 기록 메모, 말풍선, 진료 메모, FCM 토큰 | bytea 암호문 |
| B | E 열 같은값 찾기 | 약 이름·약 등록번호 찾기(medication.name_idx · registry_idx) | HMAC |
| H | 원문 없이 해시 | 기기 토큰, 초대 링크·코드, 지표 기기 해시 | SHA-256 |
| T | 저장소 암호화만 | 관계, 태어난 해, 시간 | 평문(Azure 저장 암호화 · 폰 SQLCipher) |
| - | 개인정보 아님 | 버전, 시각, 설정 | 평문 |

열마다 보호 코드는 `schema_spec.py`(열 튜플 7번째)에 있고, 테이블정의서·마이그레이션·폰 스키마가 여기서 나온다. 새 열이 개인정보면 PR 확인 목록에서 보호 코드를 정한다.

## 5. 운영

| 항목 | 정함 |
|---|---|
| 위치 | 서버 `crypto.py` 한 곳, ORM 형식이 감싸 다른 코드는 평문만 봄 |
| 캐시 | 푼 DEK 프로세스 메모리 10분, 디스크·로그에 없음 |
| 키 교체 | KEK 1년마다 새 판, DEK만 다시 감쌈(데이터 재암호화 없음). 설정 DANA_KEYVAULT_KEY_ID는 판까지 고정 |
| 파기 | 탈퇴 30일 뒤 person_key 삭제 = 암호학적 파기 |
| 로컬·시험 | 같은 인터페이스의 로컬 키(LocalKeyProvider) |
| 시험 | 암호문 왕복, AAD 바꾸면 실패, 키 없으면 실패, 로그·푸시에 평문 없음(pytest) |
| 폰 토큰 | Keystore AES-GCM(TokenStore.kt), 화면에는 메모리로만 |
| 화면 묶음 | Ed25519 서명(무결성), 비밀 아님 |

## 6. 해당 없음

| 참고 문서 | 다나 |
|---|---|
| DB 암호화 제품(에이전트·키 관리 서버) | 앱 단 필드 암호화 + Key Vault |
| Consul KV · Vault로 접속 정보 관리 | 관리 ID라 접속 비밀 없음 |
| 키보드 보안 · 가상 키패드(입력값 보호) | 비밀번호·카드 입력 없음, 폰 시스템 잠금 |
