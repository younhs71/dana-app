# 두 폰 자동 시험

두 폰이 꼭 필요한 흐름만 봅니다(12/6 정비). 나머지 화면은 클라우드의 화면 단위 시험(vitest)이 봅니다.

1. 연결: 엄마 폰 가입(하늘이 · 약A · 지금+5분) → 아이 폰 초대 코드 → 하늘이 폰 잇기
2. 하늘이 폰 '먹었어요' → 엄마 폰 대화 목록 '오늘 약' 수
3. 하늘이 폰 아파요 › 첫 곳 › 많이 → 엄마 폰 하늘이 대화방에 '많이 아파요'
4. 엄마 폰 응원 보내기(힘내자) → 하늘이 폰 K8

## 언제 돌리나

- **CI(PR·main 병합)에서는 돌지 않습니다.** 병합 조건이 아닙니다(병합 = 클라우드 CI 모두 초록).
- 시험 세션이 **앱·동기화·서버가 바뀐 main 커밋**마다 수동으로 돌립니다(desk-refresh 다음 단계). 화면만 바뀐 커밋은 건너뛰어도 됩니다.
  `gh workflow run two-phone.yml --ref main` 또는 Actions › two-phone › Run workflow.
- 실기기 배포 전에는 통과가 필수입니다. 실패는 결함대장으로.

## 빠르게 돌게 한 것

| 단계 | 하는 일 | 시간(12/6 측정) |
|---|---|---|
| 시험 서버 `server.sh` | 파이썬 환경은 캐시(`~/.cache/dana-two-phone/venv-*`) | 약 10초 |
| 시험 APK `build.sh` | 앱(android) 쪽이 그대로면 gradle 없이 직전 APK에 화면 묶음(assets/public)만 바꿔 다시 서명. 바뀌었으면 gradle | 약 3초(gradle이면 약 45초) |
| 에뮬레이터 `run.sh` | 자동용 2대를 켜 둔 채 씀(없을 때만 켬). 시험마다 앱만 새로(설치 + pm clear) | 0초 + 설치 약 3초(처음 켤 때 약 45초) |
| 시나리오 `e2e.mjs` | 화면 ID 표(data-testid)대로 걷기 | 약 50초 |

시간 제한: 작업 전체 4분 · 에뮬레이터 준비 90초 · 시나리오 150초. 넘으면 바로 실패하고 멈춘 곳(`doing`)과 두 폰 화면 글, logcat 앞부분을 남깁니다.
`DANA_FULL_BUILD=1`이면 언제나 gradle로 새로 만듭니다.

## 에뮬레이터(포트·이름이 겹치지 않게)

| 쓰임 | 포트 | 가상 폰 이름 | 시험 서버 |
|---|---|---|---|
| 자동(이 시험) | 5554 · 5556 | dana_auto_kid · dana_auto_mom | 8000 |
| 화면 보며(WSL `desk.sh`) | 5558 · 5560 | desk_kid · desk_mom | 8100 |
| 화면 보며(윈도 `win-emulator.ps1`) | 5570 · 5572 | dana_kid_w · dana_mom_w | 8100 |

- PC를 켠 뒤 처음 한 번: `bash scripts/two_phone/run.sh warm`(자동용을 시간 제한 없이 켜 둠).
- 데스크탑 메모리가 4대를 못 버티면 수동 시험 동안 `bash scripts/two_phone/run.sh stop`으로 자동용을 끄고, 끝난 뒤 `warm`.
- 시험 서버는 러너 안에서만 돕니다(SQLite, 그때그때 만든 키). 실제 서버·데이터와 무관합니다.
- 시험 APK만 에뮬레이터 호스트(10.0.2.2) 평문 http를 허용합니다. 저장소 파일과 배포 APK는 바뀌지 않습니다.
- 결과: 실행 요약의 `::notice::`/`::error::` 줄, 산출물 `two-phone-N`(화면 사진·서버 로그·logcat).

## 화면 보며 시험(데스크탑)

WSL 우분투에서 `bash scripts/two_phone/desk.sh` → 창이 보이는 에뮬레이터 2대(5558 하늘이 · 5560 엄마)에 시험 앱이 뜹니다.
윈도 에뮬레이터로 볼 때는 `bash scripts/two_phone/desk.sh win` 뒤 `scripts/win-emulator.ps1 -Run`. 끝낼 때 `bash scripts/two_phone/desk.sh stop`.
