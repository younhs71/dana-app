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
await click('3', true)
await click('저장하기')
await scan('O02')
await click('다음')
await scan('O03')
await click('보호자예요')
await click('다음')
await scan('OG1')
await click('다음')
await scan('OGN')
await click('아이')
await click('다음')
await page.getByLabel('부르는 이름').fill('하늘이')
await scan('OP1')
await click('다음')
for (let i = 0; i < 5; i++) await click('+10', true)
for (let i = 0; i < 7; i++) await click('−1', true)
await scan('OP2')
await click('다음')
await click('법정대리인')
await click('엄마', true)
await scan('OP4')
await click('확인했어요')
await scan('OP5')
await click('다음')
await page.getByLabel('병 이름').fill('[병 이름 1]')
await click('더하기', true)
await scan('OP7')
await click('1개 골랐어요 · 다음')
await scan('OP8')
await click('다음')
await scan('OP9')
await click('약 등록하러 가기')
await scan('OM1')
await click('직접 적기')
await page.getByLabel('약 더 넣기').fill('약A')
await click('약 더 넣기', true)
await scan('OM3')
await click('약 1개 · 다음')
await scan('OM4')
await click('좋아요 · 다음')
await scan('O08')
await click('알림 켜러 가기')
await scan('O09')
await click('나중에 할게요')
await click('모두 동의해요')
await scan('OP5a')
await click('동의하고 다음')
await page.getByLabel('부르는 말').fill('엄마')
await click('다음')
await page.waitForTimeout(400)
await scan('OP11')
await click('나중에 할게요')
await scan('OF1')
await click('폰이 없어요')
await scan('O10')
await click('시작하기')
await page.waitForTimeout(400)
// C7a 처음 한 번 안내는 아래 시트(D-044)
await scan('C7a')
await click('알았어요')
await scan('C7')
await click('우리 가족')
await scan('C8')
await click('폰 설정')
await scan('F5')
await click('응원 문구')
await scan('F6')
await click('다 됐어요')
await click('뒤로')
await click('뒤로')
for (const [tab, screen] of [
  ['홈', 'H1'],
  ['내 약', 'M6'],
  ['더보기', 'X1'],
]) {
  await click(tab, true)
  await scan(screen)
}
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
await click('진료')
await scan('X2')
await click('+ 진료 일정 더하기')
await scan('X8')

await browser.close()
if (errors.length) console.error('화면 오류:', errors)
if (found.length) {
  console.error('접근성 위반:\n' + found.join('\n'))
  process.exit(1)
}
console.log('접근성 위반 0건(WCAG 2.2 AA, axe) · 화면 오류', errors.length)
process.exit(errors.length ? 1 : 0)
