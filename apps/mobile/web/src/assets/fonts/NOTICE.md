# 글꼴

- 나눔스퀘어라운드(NanumSquareRound) Regular — Copyright © NAVER Corporation.
  SIL Open Font License 1.1 (https://openfontlicense.org)에 따라 사용·재배포한다.
- 앱 크기를 줄이려고 KS X 1001 한글 2,350자와 영문·숫자·기호만 남겨 woff2로 바꿨다(이름 끝 `-sub`).
  원본: npm `@noonnu/nanum-square-round` 0.1.0.
- 나눔스퀘어라운드 Bold(700) · ExtraBold(800) — Copyright © NAVER Corporation. SIL Open Font License 1.1.
  Regular 줄인 판과 같은 글자만 남기고 힌팅을 빼 woff2로 바꿨다(`-sub`, 각 약 110~120KB). B4 와이어프레임의 굵은 글자와 같게(D-3, 12/12).
  원본: npm `@kfonts/nanum-square-round` 0.2.0(OFL-1.1). 다시 만들기: `scripts/subset_bold_font.sh`.
  600처럼 파일이 없는 굵기는 가까운 판(700)으로 보인다.
- 주아(Jua) Regular — Copyright © Woowa Brothers Corp. SIL Open Font License 1.1.
  아이 폰 화면에만 쓴다. 아이 화면(Kid.tsx · KidSettings.tsx)에 나오는 글자만 남겨 woff2로 바꿨다(이름 끝 `-kid`, 약 40KB).
  없는 글자(아이가 직접 고친 말 등)는 나눔스퀘어라운드로 보인다.
  원본: npm `@expo-google-fonts/jua` 0.4.1. 다시 만들기: `scripts/subset_kid_font.sh`.
