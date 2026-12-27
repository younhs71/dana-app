// 관리자 화면 접근성(WCAG 2.2 AA, axe) — 앱 web scripts/a11y.mjs와 같은 기준. 위반이 있으면 실패.
// 쓰는 법: npx vite build && (npx vite preview --port 4174 &) && node tests/visual/a11y.mjs
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { chromium } from 'playwright'

const URL = process.env.VISUAL_URL ?? 'http://localhost:4174/'
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR' })
await context.route('**/admin/api/me', (r) =>
  r.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ alias: '운영자 A', role: 'ops', role_word: '기술운영' }),
  }),
)
const page = await context.newPage()
let bad = 0
for (const path of ['/', '/notices', '/community', '/community/guard', '/community/codes/c1']) {
  await page.goto(new globalThis.URL(path, URL).href)
  await page.getByText('운영자 A · 기술운영 권한').waitFor({ timeout: 5000 })
  await page.addScriptTag({ content: axe })
  const res = await page.evaluate(() =>
    globalThis.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }),
  )
  for (const v of res.violations) {
    bad++
    console.error(`${path} ${v.id}: ${v.help} (${v.nodes.length}곳)`)
  }
}
await browser.close()
console.log(`접근성: 위반 ${bad}`)
process.exit(bad ? 1 : 0)
