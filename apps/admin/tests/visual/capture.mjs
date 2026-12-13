// CI-ADM-01 ④ 관리자 화면 캡처(ADM-CMN-05, 관리자 개발 계획서 v4.0 8장).
// 빌드한 관리자 화면을 1280×900으로 열어 화면 ID마다 찍는다. 시험 데이터 고정: 시각 2026-12-07(월) 12:10 서울,
// 관리자 신원은 시험용 고정 답(운영자 A · 기술운영) — 브라우저 안에서만 /admin/api/me를 가로채 답한다(서버 · 실제 로그인 아님).
// 화면 길은 묶음마다 와이어프레임 v4.2 화면 ID로 더한다. A0: NAV(220×900 부품) · SHELL(틀 전체).
// A1: A0 상태판 · F1-2 사건 · F1-3 조치 · HISTORY(실행 이력 목록, 희성님 12/13 개선 ①). 데이터는 fixtures.mjs(가명).
// SHELL은 상태판 데이터가 오기 전(틀과 제목만)으로 찍는다 — A0 기준 그림과 같은 모양을 지킨다.
//
// 쓰는 법: npx vite build && (npx vite preview --port 4174 &) && node tests/visual/capture.mjs
//   VISUAL_OUT 캡처를 둘 곳(기본 tests/visual/out — 커밋하지 않음), VISUAL_URL 화면 주소(기본 http://localhost:4174/)
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import * as fx from './fixtures.mjs'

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
let holdStatus = true // SHELL: 상태판 데이터를 붙잡아 둔다(틀만)
const answer = (r, body) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
await context.route('**/admin/api/status', (r) => (holdStatus ? undefined : answer(r, fx.status)))
await context.route('**/admin/api/history', (r) => answer(r, fx.history))
await context.route('**/admin/api/events/**', (r) => answer(r, fx.event))
await context.route('**/admin/api/devices/**', (r) => answer(r, fx.device))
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

holdStatus = false
const base = URL.replace(/\/$/, '')
await page.goto(URL)
await page.getByText('지금 볼 것').waitFor({ timeout: 5000 })
await shot('A0')
await page.goto(`${base}/history`)
await page.getByText('작업 실행 · 최근 20').waitFor({ timeout: 5000 })
await shot('HISTORY')
await page.goto(`${base}/history/events/${encodeURIComponent(fx.EVENT)}?from=status`)
await page.getByText('판단').waitFor({ timeout: 5000 })
await shot('F1-2')
await page.goto(`${base}/audit/devices/${fx.DEVICE}?event=${encodeURIComponent(fx.EVENT)}`)
await page.getByText('감사 이력 · 이 기기').waitFor({ timeout: 5000 })
await page.getByText('‹ 사건 dose:O-5521').waitFor({ timeout: 5000 })
await shot('F1-3')

await browser.close()
console.log(`관리자 캡처 ${shots.length}장: ${shots.join(' ')}`)
if (errors.length) {
  console.error(`화면 오류: ${errors.join(' | ')}`)
  process.exit(1)
}
