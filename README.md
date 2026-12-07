# qa/toolkit — 다나 시험 세션 도구 (1차 시험 세션 보존본)

시험 세션 전용 도구입니다. 앱 코드에 들어가지 않고, main에 머지하지 않습니다.
사용법은 Projects `claude/테스트/다나_시험세션_인수인계지시서_v0.1.md`에 있습니다.

## 폴더 구성
- `run/cdp_push.sh`: 단계 JSON을 qa/desk-cdp 브랜치로 푸시합니다. 이어서 desk-cdp 워크플로가 끝날 때까지 기다린 뒤 실행 로그를 출력합니다.
- `run/r16/pre.js`: 모든 화면 스크립트 앞에 붙는 공통 함수입니다.
- `run/r16/w.sh`: `w.sh x.js`를 실행하면 `w_x.js`(pre.js와 BX 함수를 감싼 실행본)를 만듭니다.
- `run/r16/mk.py`: 단계 목록 JSON을 만듭니다.
  - `adb5570:<셸명령>`: 에뮬레이터 셸 명령
  - `5570:w_x.js:라벨`: 앱 WebView에서 JS 실행
  - `srv:METHOD:/path:{json}`: 시험 서버 호출
  - `wait:ms`: 대기
- `run/r16/*.js`: R16~R17 회차 화면 스크립트(참고용 예시)
- `build/final.json`: 결과서 v0.29 판정. 783건이 `ID → [코드, 비고]` 형태로 들어 있습니다.
  - 코드: P · P* · F · B · N · N/A
- `build/table_v027.md`: 결과 부록의 행 순서 기준입니다. `table.md`는 최신 부록입니다.
- `build/md2office.py`: md를 docx나 xlsx로 바꿉니다.
  - `to_docx(md, path, landscape)`
  - `to_xlsx(md, path, sheets)`
- `build/gen_*.py`, `ut*.py`, `it*.py`, `reg.py`: 결과서·시나리오·대장 생성과 집계 보조 스크립트입니다.

## 예시
```bash
cd run/r16 && ./w.sh a1.js
python3 mk.py a1.json "adb5570:input keyevent KEYCODE_WAKEUP" 5570:w_a1.js:a1 wait:1500
../cdp_push.sh $PWD/a1.json a1
```
