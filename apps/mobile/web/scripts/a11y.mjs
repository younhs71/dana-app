// 접근성 점검(WCAG 2.2 AA, axe): 빌드한 화면을 브라우저(메모리 저장소)로 열어 주요 화면을 돈다.
// 쓰는 법: npx vite preview --port 4173 & node scripts/a11y.mjs
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { chromium } from 'playwright'

const require = createRequire(import.meta.url)
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')
const URL = process.env.A11Y_URL ?? 'http://localhost:4173/'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
await page.addInitScript(() => {
  window.__danaDemoNotices = true // B6 공지 · 배너 견본(서버 없음)
})
await page.goto(URL)

const click = async (name, exact = false) => {
  await page.getByRole('button', { name, exact }).first().click({ timeout: 5000 })
  await page.waitForTimeout(200)
}
const found = []
const scan = async (screen) => {
  await page.addScriptTag({ content: AXE })
  const v = await page.evaluate(async () =>
    (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] })).violations.map(
      (x) => `${x.id}(${x.nodes.length}): ${x.nodes[0].html.slice(0, 100)}`,
    ),
  )
  for (const x of v) found.push(`${screen} ${x}`)
}

await scan('O00')
await click('시작하기')
await scan('O01')
await click('다음')
await click('머리가 아파요')
await page.getByTestId('O02-chip-3').click()
await scan('O02')
await click('저장하기')
await scan('O02b')
await click('다음')
await scan('O03')
await click('보호자예요')
await click('다음')
await page.getByTestId('OG1-agree').click()
await scan('OG1')
await click('제가 먼저 시작할게요')
await click('동의하고 Google로 가입하기')
await scan('OGN')
await click('아이')
await click('다음')
await page.getByLabel('부르는 이름').fill('하늘이')
await scan('OP1')
await click('다음')
for (let i = 0; i < 3; i++) await click('+1', true)
await scan('OP2')
await page.getByTestId('OP2-chip-female').click() // 성별 필수(12/19)
await click('다음')
await click('법정대리인')
await click('엄마', true)
await scan('OP4')
await click('확인했어요')
await page.getByLabel('병 이름').fill('[병 이름 1]')
await scan('OP7')
await click('1개 골랐어요 · 다음')
await scan('OP8')
await click('다음')
// B3: 새 약 등록 MN(직접 입력 길) + 필요할 때 약 하나
const tid = async (id) => {
  await page.locator(`[data-testid$="${id}"]`).first().click({ timeout: 5000 })
  await page.waitForTimeout(200)
}
await scan('MN1')
await tid('MN1-manual')
await page.getByTestId('MNA1-name').fill('약A')
await tid('MNA1-slot-morning')
await tid('MNA1-next-med')
await page.getByTestId('MNA1-name').fill('약B')
await tid('MNA1-direct')
await scan('MN321a')
await tid('MN321a-kind-prn')
await tid('MN321a-ok')
await scan('MNA1')
await tid('MNA1-done')
await scan('MN31')
await tid('MN31-save')
await scan('MN7')
await click('다음')
await scan('MN34')
await tid('MN34-save')
await scan('MN8')
await tid('MN8-skip')
await page.waitForTimeout(300)
await click('모두 동의해요')
await scan('OP5a')
await click('동의하고 다음')
await page.waitForTimeout(400)
await scan('OP11')
await click('나중에 할게요')
await scan('OF1')
await click('폰이 없어요')
await scan('O10')
await click('시작하기')
// 설계 v4.1 R-03 OGM 보호자 이름(빈 칸 = 꺼진 [다음] + 이유 글) → OG8 한 장(OG9 합침)
await scan('OGM')
await page.getByTestId('OGM-name').fill('서연')
await click('다음')
await page.waitForTimeout(300)
await scan('OG8')
await click('알림 켜러 가기')
await page.waitForTimeout(300)
await scan('OG10')
await click('시작하기')
await page.waitForTimeout(400)
// C7a 처음 안내 팝업은 12/19 희성님 결정으로 뺌
await scan('C7')
// C8 우리 가족 줄은 MVP 목록에서 숨김(설계 v4.0) → 아이 방(F3) 위 톱니로 F5
await page
  .getByRole('button', { name: /하늘이 · 엄마 방/ })
  .first()
  .click()
await page.waitForTimeout(300)
await click('하늘이 폰 설정')
await scan('F5')
await click('응원 문구')
await scan('F6')
await click('다 됐어요')
await click('뒤로')
await click('뒤로')
for (const [tab, screen] of [
  ['홈', 'H1'],
  ['약', 'M6'],
  ['더보기', 'X1'],
]) {
  await click(tab, true)
  await scan(screen)
}
// B3 M8 · M8c 필요할 때 약
await click('약', true)
await page.getByTestId('M6-prn').getByRole('button', { name: '고치기 ›' }).click()
await scan('M8')
for (let i = 0; i < 3; i++) await tid('M8-take')
await scan('M8c')
await tid('M8c-no')
await click('뒤로')
await click('더보기', true)
// 도움·문의(v0.82)
await click('도움·문의')
await scan('X10')
await click('자주 묻는 질문')
await scan('X11')
await click('약 알림이 안 울려요')
await scan('X11a')
await click('그래도 모르겠어요')
await scan('X12a')
await click('뒤로')
await click('설정해도 안 울려요')
await scan('X13')
await click('뒤로')
await click('뒤로')
await click('뒤로')
await click('뒤로')
// 구앱 설정 반영(B4 v0.83): X5 · X5a · X6 · X7 · X7a
// GM7 · GM4(보호자 여러 명 · 챙기는 사람)는 MVP에서 숨김(설계 v4.1 R-02)
await click('알림')
await scan('X5')
await click('울리는 방식')
await scan('X5a')
await click('뒤로')
await click('뒤로')
await click('화면')
await scan('X6')
await click('뒤로')
// 명세 v4.24: 더보기 › 프로필(X7p) › 기본 정보(X7) · 급할 때 걸 번호(X7a) · 연결 관리(X7L) · 이 폰(X7d) › 새 폰으로 옮기기(X7t)
await tid('X1-profile')
await scan('X7p')
await tid('X7p-basic')
await scan('X7')
await click('뒤로')
// 명세 v4.57: 프로필 항목마다 따로 화면
for (const [row, id] of [
  ['cond', 'X7h'],
  ['consent', 'X7s'],
  ['export', 'X7x'],
  ['erase', 'X7e'],
]) {
  if (!(await page.locator(`[data-testid$="X7p-${row}"]`).count())) continue // 보호자 폰엔 병 줄 없음
  await tid(`X7p-${row}`)
  await scan(id)
  if (id === 'X7e') {
    await click('다음')
    await scan('X7e2')
    await click('그대로 둘게요')
  }
  await click('뒤로')
}
await tid('X7p-phones')
await scan('X7a')
await click('뒤로')
await tid('X7p-phone')
await scan('X7d')
await tid('X7d-move')
await scan('X7t')
await click('뒤로')
await click('뒤로')
await click('뒤로')
await click('앱 정보')
await scan('X14')
await click('개인정보 처리방침')
await scan('X14b')
await click('뒤로')
await click('뒤로')
// 연결 관리는 더보기 '가족 · 연결 관리'에서(B4 v4.72)
await tid('X1-family')
await scan('X7L')
await click('뒤로')
await click('앱 추천하기')
await scan('X15')
await click('뒤로')
// B6 공지 · 다나 소식 방 · 바뀐 약관 다시 동의
await tid('X1-notices')
await scan('X17')
await tid('X17-demo-maint')
await scan('X17a')
await tid('X17a-news')
await scan('C12')
await tid('C12-list')
await tid('X17-demo-policy')
await scan('X14c')
await click('나중에 할게요')
for (let i = 0; i < 4; i++) await click('뒤로') // 공지 목록 → 소식 방 → 공지 보기 → 공지 목록 → 더보기
await click('진료')
await scan('X2')
await click('+ 진료 일정 더하기')
await scan('X8')

// B2: 새 폰 옮겨오기 · 6자리 코드(처음부터 다시)
await page.goto(URL)
await click('시작하기')
await click('다음')
await click('다음')
await click('기존 사용자이신가요?')
await click('다음')
await scan('O03g')
await click('이전 폰에서 옮기기')
await click('다음')
await scan('O03a')
await click('이전 폰이 없어요')
await scan('O03b')
await click('처음부터 시작하기')
await click('초대를 받았어요')
await scan('OG2')

await browser.close()
if (errors.length) console.error('화면 오류:', errors)
if (found.length) {
  console.error('접근성 위반:\n' + found.join('\n'))
  process.exit(1)
}
console.log('접근성 위반 0건(WCAG 2.2 AA, axe) · 화면 오류', errors.length)
process.exit(errors.length ? 1 : 0)
