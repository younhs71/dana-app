// FR-PLT-006 라이선스 목록 만들기: 화면 묶음 의존성(package.json dependencies의 설치된 판 · 라이선스) +
// 폰(APK) 라이브러리 · 글꼴(아래 고정 목록, android/app/build.gradle · assets와 맞춘다) → src/data/licenses.json
// 쓰는 법: node scripts/licenses.mjs (의존성이나 글꼴을 바꾸면 다시 돌려 커밋)
import { readFileSync, writeFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const web = Object.keys(pkg.dependencies).map((name) => {
  const p = JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8'))
  return { name, version: p.version, license: p.license ?? '알 수 없음', where: '화면' }
})
const fixed = [
  ['AndroidX AppCompat · Core · SQLite · Coordinator Layout', 'Apache-2.0'],
  ['Kotlin Coroutines', 'Apache-2.0'],
  ['SQLCipher for Android', 'BSD-3-Clause'],
  ['Google Play services · Firebase Cloud Messaging · ML Kit 글자 인식 · 코드 스캐너', 'Android SDK License(Google)'],
  ['Capacitor Android', 'MIT'],
].map(([name, license]) => ({ name, version: '', license, where: '폰' }))
const fonts = [
  ['나눔스퀘어라운드(NanumSquareRound) · NAVER', 'SIL Open Font License 1.1'],
  ['주아(Jua) · Woowa Brothers', 'SIL Open Font License 1.1'],
].map(([name, license]) => ({ name, version: '', license, where: '글꼴' }))
const all = [...web, ...fixed, ...fonts]
writeFileSync('src/data/licenses.json', JSON.stringify(all, null, 2) + '\n')
console.log(`라이선스 ${all.length}개`)
