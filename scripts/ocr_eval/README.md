# 다나 OCR 검증 도구 (scripts/ocr_eval)

약봉투·처방전 사진 인식의 앱 결과를 참조 결과와 칸별로 비교한다. 지시: `claude/다나_OCR검증_지시문_v0.1.md`.

**사진과 사진별 결과(약 이름이 들어 있음)는 이 저장소에 넣지 않는다.** 희성님 데스크탑의 시험 폴더에만 둔다.
저장소에는 코드만, 보고서에는 `report.md`의 집계 숫자만 옮긴다.

## 폴더(데스크탑, 예)

```
다나OCR시험/
  photos/        표본 사진(하위 폴더 가능, 이름은 겹치지 않게)
  ref/           참조 결과 <사진>.ref.json  (정답표 또는 Claude가 읽은 것)
  run-<판>/lines 에뮬레이터가 읽은 줄 <사진>.lines.json (ML Kit 그대로)
  run-<판>/app   앱 해석 결과 <사진>.app.json (parseEnvelope)
  run-<판>/score report.md · summary.json · diffs.csv(확인 목록, 이름 있음)
```

## 0. 한 번에(WSL, 다나 러너가 있는 PC) — 권장

두 폰 시험과 같은 안드로이드 SDK·Java·Node를 빌려 쓴다. 빌드부터 채점, 에뮬레이터 끄기까지 한 줄:

```
cd ~/dana-app && git pull
bash scripts/ocr_eval/wsl.sh "/mnt/c/Users/<나>/Documents/OCR TEST" v0.1
```

묶음을 골라 돌리려면 판 이름 뒤에 적는다(없으면 `합성 실물`). 합성 묶음 2판(이름만 정답, 사전 맞추기 채점 포함):

```
bash scripts/ocr_eval/wsl.sh "/mnt/c/Users/<나>/Documents/OCR TEST" v0.5 합성2
```

작업 폴더 구조와 결과 위치는 `wsl.sh` 머리말 참고. 아래 1~4는 단계별로 돌릴 때.

## 1. OCR 시험 모드 빌드(ocreval)

배포 APK(debug)와 같은 앱에 '폴더 사진 차례로 읽기' 화면만 더한 빌드다. CI·배포에는 들어가지 않는다.

```
cd apps/mobile/web && npm ci && npx vite build && npx cap sync android
cd ../android && ./gradlew assembleOcreval
adb install -r app/build/outputs/apk/ocreval/app-ocreval.apk
```

에뮬레이터는 **Google Play가 들어 있는 이미지**여야 한다(ML Kit 한글 모델을 Play 서비스가 받음).
처음 한 번은 모델을 받느라 몇 분 걸린다. 화면이 '글자 모델 받는 중'을 보이며 기다린다.

## 2. 읽기(에뮬레이터) → 해석

```
pwsh scripts/ocr_eval/run.ps1 -Photos <photos> -Out <run-판>      # Windows
bash scripts/ocr_eval/run.sh <run-판> <photos> [photos2 …]        # bash
```

사진을 앱 내부 저장소(`files/dana-ocr/in`)에 `adb run-as`로 넣고 화면을 켜서 다 읽으면 가져온다
(안드로이드 11+에서는 adb가 `Android/data`에 넣은 파일을 앱이 못 본다. ocreval은 디버그 빌드라 run-as가 된다).
끝나면 에뮬레이터 안의 사진·결과를 지운다. 중간에 멈추면 다시 돌리면 이어 읽는다.

**해석 규칙(envelope.ts)만 바꿨을 때**는 사진을 다시 읽지 않는다:

```
node --experimental-strip-types scripts/ocr_eval/parse.mts <run-판>/lines <run-판>/app 2026-12-06
```

## 3. 참조 결과

- 합성 시험 묶음(DANA_OCR_Test_Package, 정답 있음):
  `python scripts/ocr_eval/answer_key.py <DANA_OCR_QA.xlsx> <ref>`
- 합성 묶음 2판(DANA_OCR_V2, 이름과 '사전에 있는 이름인가'만 정답): `python scripts/ocr_eval/labels_key.py <labels.json> <ref>`
  (wsl.sh가 처음 돌 때 알아서 만든다)
- 실제 사진: Claude가 대화 안에서 읽어 같은 모양의 JSON을 만든다(아래). 읽기 어려운 칸은 `null`과 `reasons`.

```json
{
  "file": "사진이름.jpg",
  "kind": "약봉투",
  "meds": [
    {
      "name": "약A정 10mg",
      "dose_amount": 1,
      "dose_unit": "정",
      "times_per_day": 3,
      "days": 5
    }
  ],
  "received": "2026-12-04",
  "hospital_kind": "약국",
  "device": "기종",
  "condition": "정상",
  "reasons": { "meds[0].days": "구김으로 가림" },
  "source": "claude"
}
```

## 4. 채점

```
node --experimental-strip-types scripts/ocr_eval/score.mts <ref> <run-판>/app <run-판>/score
```

- 약 짝짓기: 이름 자모 편집거리 유사도 0.6 이상 중 가장 가까운 것끼리
- 이름 일치(공백·괄호·㎎/밀리그램 표기 통일 뒤 함량까지 같음), 이름 근사(유사도 0.85 이상)
- 1회 양·단위·하루 횟수·일수·조제일 정확도(분모는 정답 칸 전체, 못 찾은 약의 칸은 틀림)
- 사진 전부 맞음 비율, 사진당 고칠 칸 수, 사진당 가짜 후보 수
- 종류·개발/홀드아웃·사진 상태·기종별로 나눠 보기, 틀린 유형 집계

Node 22.6 이상(24 권장). 시험: `node --experimental-strip-types --test scripts/ocr_eval/score.test.mts`

## 실제 폰 + Gemini Nano

USB로 연결한 실제 폰에서 읽는다(윈도우 adb.exe 사용). Gemini Nano(AICore)가 되는 폰(Galaxy S25·S26 등)이면
ML Kit 줄 결과와 사진을 기기 안 Nano에 주고 약 표(JSON)를 받아, 지금 해석 규칙과 나란히 채점한다(`nano-dict`).

```
PHONE=1 bash scripts/ocr_eval/wsl.sh "/mnt/c/Users/<나>/Documents/OCR TEST" v0.7 실물 실물추가
```

- 시험 앱은 `com.yoonmaru.dana.ocreval` 패키지라 폰의 다나 앱·데이터를 건드리지 않는다.
- 넣은 사진과 결과는 끝나면 폰에서 지운다. 처리는 모두 기기 안(클라우드 아님).
- 해석만 다시: `parse.mts <lines> <app> [오늘] --nano --dict dict.json`

## 노트북에서(WSL·git·node 없이)

데스크탑에서 만든 꾸러미 `OCR TEST\다나OCR검증\노트북시험\`(run-laptop.cmd · laptop.ps1 · run.ps1 · app-ocreval.apk)를
'OCR TEST' 폴더째 노트북에 복사하고, 폰을 USB로 연결한 뒤 `run-laptop.cmd`를 두 번 누른다. adb는 Windows용
Platform-Tools를 `C:\platform-tools`에 풀어 둔다. 결과 `다나OCR검증\run-v0.7-*\lines`를 데스크탑으로 옮겨 채점한다.

- 사진은 폰에 영문 번호 이름(`p0001.jpg`…)으로 넣고, 결과를 받을 때 원래 이름으로 되돌린다(한글 이름이 cmd를 거치며 깨짐).
- 약봉투·처방전 폴더의 합성 2판(`DANA_*`)은 넣지 않는다(`run.ps1 -Skip '^DANA_'`, 에뮬레이터에서 이미 잼).
- 읽는 중 USB가 끊기면 최대 10분 다시 연결되기를 기다린다. 멈췄으면 `이어읽기.cmd`(`-Resume`): 끝난 묶음은 건너뛰고,
  폰에 남은 사진이 이름·크기까지 그대로면 이어 읽는다(아니면 그 묶음을 처음부터).
- 조합 채점: `parse.mts <lines> <app> [오늘] --passes 1,2 --mix --dict dict.json` — 약 목록은 Nano, 칸 값은 지금 규칙.
