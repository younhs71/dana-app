// CI-ADM-01 ④ 관리자 화면 캡처(ADM-CMN-05, 관리자 개발 계획서 v4.0 8장).
// 빌드한 관리자 화면을 1280×900으로 열어 화면 ID마다 찍는다. 시험 데이터 고정: 시각 2026-12-07(월) 12:10 서울,
// 관리자 신원은 시험용 고정 답(운영자 A · 기술운영) — 브라우저 안에서만 /admin/api/me를 가로채 답한다(서버 · 실제 로그인 아님).
// 화면 길은 묶음마다 와이어프레임 v4.2 화면 ID로 더한다. A0: NAV(220×900 부품) · SHELL(틀 전체). A4: N7-1 · F2-1 · N7-2.
//
// 쓰는 법: npx vite build && (npx vite preview --port 4174 &) && node tests/visual/capture.mjs
//   VISUAL_OUT 캡처를 둘 곳(기본 tests/visual/out — 커밋하지 않음), VISUAL_URL 화면 주소(기본 http://localhost:4174/)
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'

const URL = process.env.VISUAL_URL ?? 'http://localhost:4174/'
const OUT = process.env.VISUAL_OUT ?? 'tests/visual/out'
const FIXED_NOW = '2026-12-07T12:10:00+09:00'
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  deviceScaleFactor: Number(process.env.VISUAL_SCALE ?? 1),
  locale: 'ko-KR',
  timezoneId: 'Asia/Seoul',
})
await context.route('**/admin/api/me', (r) =>
  r.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ alias: '운영자 A', role: 'ops', role_word: '기술운영' }),
  }),
)
// A4 문의 · FAQ: 시험 데이터(tests/fixtures/support.json, 가명 · 가짜 값)를 브라우저 안에서만 답한다
const fx = JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures/support.json'), 'utf8'))
const json = (r, body) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
// 사진 자리: 회색 한 장(1×1 PNG를 늘려 보임)
const GRAY = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
)
await context.route('**/admin/api/support/**', (r) => {
  const url = new globalThis.URL(r.request().url())
  if (url.pathname.endsWith('/tickets')) return json(r, fx.tickets)
  if (url.pathname.includes('/photos/')) return r.fulfill({ status: 200, contentType: 'image/png', body: GRAY })
  const id = url.pathname.split('/')[5]
  const row = fx.tickets.items.find((t) => t.id === id)
  return json(r, { ...row, ...fx.detail[id] })
})
await context.route('**/admin/api/faq', (r) => json(r, fx.faq))
const page = await context.newPage()
await page.clock.setFixedTime(new Date(FIXED_NOW))
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))

const shots = []
const shot = async (id, clip) => {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(150)
  await page.screenshot({ path: join(OUT, `${id}.png`), caret: 'hide', animations: 'disabled', clip })
  shots.push(id)
}

await page.goto(URL)
await page.getByText('운영자 A · 기술운영 권한').waitFor({ timeout: 5000 })
await shot('NAV', { x: 0, y: 0, width: 220, height: 900 })
await shot('SHELL')

// A4: N7-1 문의함 + 답 쓰기(Q) · F2-1 오류 신고(R) · N7-2 자주 묻는 질문(초안 고르기)
const open = async (path, ready) => {
  await page.evaluate((p) => {
    window.history.pushState(null, '', p)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, path)
  await page.getByText(ready).first().waitFor({ timeout: 5000 })
}
await open('/support/t-q1211', 'Q-1211-01 · 답 쓰기')
await shot('N7-1')
await open('/support/t-r1207', '연결된 정보')
// 상세(단계 막대부터)가 화면 맨 위에 오게 내림 — 메뉴는 붙어 있음
await page.evaluate(() => {
  const top = document.querySelector('.a-detail').getBoundingClientRect().top
  window.scrollTo(0, top + window.scrollY - 24)
})
await shot('F2-1')
await page.evaluate(() => window.scrollTo(0, 0))
await open('/support/faq', '질문 목록')
await page.getByRole('button', { name: '폰을 바꾸면 기록은 어떻게 되나요?' }).click()
await shot('N7-2')

await browser.close()
console.log(`관리자 캡처 ${shots.length}장: ${shots.join(' ')}`)
if (errors.length) {
  console.error(`화면 오류: ${errors.join(' | ')}`)
  process.exit(1)
}
