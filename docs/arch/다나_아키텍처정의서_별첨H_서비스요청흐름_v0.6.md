# [별첨 H] 서비스 요청 흐름 v0.6

다나 아키텍처정의서 v0.6 가-6.3의 별첨 · 작성: 클로이 · 2026-12-05 · 참고: LDC [별첨] 서비스 요청 흐름(그림 1장), 6.3 Page Request Sequence, 7.3 EAI 송수신(alt 분기)
출처: `routers/*.py` · `sync.py` · `alerts.py` · `people.py` · 폰 `SyncEngine.kt` · `WebUpdater.kt`

| # | 흐름 | 언제 |
|---|---|---|
| ① | 기기 등록 | 처음 설치 |
| ② | 앱 켜기(판 확인·화면 묶음) | 앱이 켜질 때마다 |
| ③ | 복용 기록 보내기 | 기록 직후 |
| ④ | 보호자 받기(신호) | 다른 폰에서 기록이 생길 때 |
| ⑤ | 기록 없음 점검(tick) | 7~24시 20분마다 |
| ⑥ | 초대·수락 | 가족을 이을 때 |

## ① 기기 등록

```mermaid
sequenceDiagram
  autonumber
  participant K as 폰 Kotlin
  participant S as 서버
  participant D as DB
  K->>S: POST /v1/devices (X-Dana-App: n.w.b)
  S->>D: device(token_hash, app_version)
  S-->>K: 201 {device_id, token} — 토큰은 이때만
  K->>K: TokenStore(Keystore AES-GCM)
  K->>S: GET /v1/me (Bearer)
  S-->>K: {device_id, person_id: null}
  Note over K: 첫 화면 OGN → POST /v1/me/person
```

## ② 앱 켜기 — 판 확인·화면 묶음

```mermaid
sequenceDiagram
  autonumber
  participant K as 폰 WebUpdater
  participant S as 서버
  participant B as Blob dana-web
  participant W as WebView
  K->>S: GET /v1/app/version (X-Dana-App)
  S-->>K: {web: 판·sha256·signature·min_bridge, policy: min_native·web_mode, update_native}
  alt web_mode = BUILTIN
    K->>W: APK 안 기본 화면
  else 새 판 있음 · min_bridge ≤ 내 브리지
    K->>S: GET /v1/app/web-bundles/{판}
    S->>B: 읽기
    S-->>K: 묶음
    K->>K: sha256 · Ed25519 확인(APK 안 공개키)
    alt 확인 성공
      K->>W: 다음 실행부터 새 판
    else 실패
      K->>W: 지금 판 유지
    end
  else 변화 없음
    K->>W: 폰 안 파일 그대로(서버 안 기다림)
  end
```

## ③ 복용 기록 보내기

```mermaid
sequenceDiagram
  autonumber
  participant W as 화면
  participant K as 폰 DB·SyncEngine
  participant S as 서버
  participant D as DB
  W->>K: '다 먹었어' → dose_occurrence + outbox
  W-->>W: 0.1초 안 화면 반영
  K->>S: POST /v1/sync/push (줄 200개씩)
  S->>S: 권한(view/manage) · RLS 세션 값
  loop 줄마다 SAVEPOINT
    alt 새 줄 · 같은 회차 없음
      S->>D: insert · seq
    else 같은 회차 있음(다른 폰이 먼저)
      S-->>S: conflict + 서버 줄
    else 고침 · base_version 일치
      S->>D: update · version+1
    end
  end
  S-->>K: 줄마다 결과
  K->>K: ok 지움 · conflict는 서버 줄로 덮음
  S-)S: 보호자 소식 필요하면 FCM(④)
```

## ④ 보호자 받기(신호)

```mermaid
sequenceDiagram
  autonumber
  participant S as 서버
  participant F as FCM
  participant P as 보호자 폰
  S->>F: data {t} — 내용 없음
  F-->>P: PushService
  P->>S: GET /v1/sync/pull?since=n
  S-->>P: seq 순 바뀐 줄
  P->>P: 이름 앞 문구로 알림(약·아픈 곳 이름 없음)
  Note over P: 신호가 없어도 앱 열 때 같은 pull
```

## ⑤ 기록 없음 점검(tick)

```mermaid
sequenceDiagram
  autonumber
  participant G as GitHub Actions
  participant S as 서버(alerts.py)
  participant D as DB
  participant F as FCM
  G->>S: POST /internal/jobs/tick (X-Dana-Internal)
  S->>D: 보호자 알림 설정(alert_pref)
  S->>S: plan.py로 오늘 회차 계산
  loop 회차마다
    alt 예정+간격 지남 · 결과 없음 · 아직 안 알림
      S->>D: 그 사람 여남이 방에 '기록이 아직 없어요' 말풍선
      S->>F: 보호자 폰들에 신호
    else 기록 생김
      S-->>S: 만들지 않음(알림 취소)
    end
  end
  S-->>G: {처리 수}
```

## ⑥ 초대·수락

```mermaid
sequenceDiagram
  autonumber
  participant A as 보호자 폰
  participant S as 서버
  participant B as 아이 폰
  A->>S: POST /v1/invites {person_id, 역할, 권한}
  S-->>A: 링크 토큰(7일·1회) · 코드(10분) — 이때만
  A-->>B: 링크 https://dana.yoonmaru.com/i/{토큰} 또는 코드
  B->>S: POST /v1/devices (처음이면)
  B->>S: POST /v1/invites/accept {토큰 또는 코드}
  alt 정상
    S->>S: 기기 ↔ 사람 연결 · care_link · 알림 설정 자동
    S-->>B: {person_id}
    B->>S: GET /v1/sync/pull?person_id=…&since=0
  else 기한 지남 · 이미 씀 · 너무 많이 틀림
    S-->>B: 410 FAM0004 · 404 FAM0003 · 429 FAM0005
  end
```
