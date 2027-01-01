// CI-ADM-01 ④ 관리자 화면 캡처(ADM-CMN-05, 관리자 개발 계획서 v4.0 8장).
// 빌드한 관리자 화면을 1280×900으로 열어 화면 ID마다 찍는다. 시험 데이터 고정: 시각 2026-12-07(월) 12:10 서울,
// 관리자 신원은 시험용 고정 답(운영자 A · 기술운영) — 브라우저 안에서만 /admin/api/me를 가로채 답한다(서버 · 실제 로그인 아님).
// 화면 길은 묶음마다 와이어프레임 v4.2 화면 ID로 더한다. A0: NAV(220×900 부품) · SHELL(틀 전체).
// A1: A0 상태판 · F1-2 사건 · F1-3 조치 · HISTORY(실행 이력 목록, 희성님 12/13 개선 ①). 데이터는 fixtures.mjs(가명).
// SHELL은 상태판 데이터가 오기 전(틀과 제목만)으로 찍는다 — A0 기준 그림과 같은 모양을 지킨다.
// A4: N7-1 문의함 + 답 쓰기 · F2-1 오류 신고 상세 · N7-2 자주 묻는 질문. 데이터는 ../fixtures/support.json(가명).
// A2: S1 · S2 · S3 · S4 · F1-4. 데이터는 ../fixtures/studio.json(가명 · 시험 가구 T-01).
// A3: F1-1 가구 연결 상태 · FAMILY(가구 목록, 와이어프레임에 없는 시작 화면) · N6 수동 옮기기 1단계 · N6b 2단계 대기.
// A5: F2-2 약 찾기 시험(가짜 사전 · '[약 이름]정50mg' 넣어 맞춰 봄) · F2-3 교정표 v3 초안 · F2-4 배포(시험 판 v3).
//     데이터는 ../fixtures/drugs.json(가짜 약 이름 · 가명).
//
// 쓰는 법: npx vite build && (npx vite preview --port 4174 &) && node tests/visual/capture.mjs
//   VISUAL_OUT 캡처를 둘 곳(기본 tests/visual/out — 커밋하지 않음), VISUAL_URL 화면 주소(기본 http://localhost:4174/)
import { mkdirSync, readFileSync } from 'node:fs'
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
// A4 문의 · FAQ: 시험 데이터(tests/fixtures/support.json, 가명 · 가짜 값)를 브라우저 안에서만 답한다
const sup = JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures/support.json'), 'utf8'))
// 사진 자리: 회색 한 장(1×1 PNG를 늘려 보임)
const GRAY = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
)
await context.route('**/admin/api/support/**', (r) => {
  const url = new globalThis.URL(r.request().url())
  if (url.pathname.endsWith('/tickets')) return answer(r, sup.tickets)
  if (url.pathname.includes('/photos/')) return r.fulfill({ status: 200, contentType: 'image/png', body: GRAY })
  const id = url.pathname.split('/')[5]
  const row = sup.tickets.items.find((t) => t.id === id)
  return answer(r, { ...row, ...sup.detail[id] })
})
await context.route('**/admin/api/faq', (r) => answer(r, sup.faq))
// A2 대화 스튜디오: 시험 데이터(tests/fixtures/studio.json, 가명 · 시험 가구 T-01)
const st = JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures/studio.json'), 'utf8'))
await context.route('**/admin/api/studio/**', (r) => {
  const p = new globalThis.URL(r.request().url()).pathname.replace('/admin/api/studio', '')
  if (p === '/scenarios') return answer(r, st.scenarios)
  if (p.startsWith('/scenarios/') && p.endsWith('/test-run'))
    return answer(r, { ...st.retest, event_id: 'studio:SC03:H-7KQ:a1b2c3' })
  if (p.startsWith('/scenarios/')) return answer(r, st.sheet)
  if (p === '/households') return answer(r, st.households)
  if (p === '/day') return answer(r, st.day)
  if (p === '/campaigns') return answer(r, st.campaigns)
  if (p === '/retest/sc10') return answer(r, st.retest)
  return r.fulfill({ status: 404, body: '{}' })
})
// ①-4 재시험 사건(위 A1 사건 길보다 나중에 걸어 이쪽이 먼저 답함)
await context.route(`**/admin/api/events/${encodeURIComponent(st.event.event_id)}*`, (r) => answer(r, st.event))
let pendingTransfer = false
await context.route('**/admin/api/households**', (r) => {
  const path = new globalThis.URL(r.request().url()).pathname
  if (path.endsWith('/transfers/check')) return answer(r, fx.ticketCheck)
  if (path.endsWith('/transfers')) return answer(r, pendingTransfer ? fx.transfersPending : fx.transfers)
  if (path.endsWith('/households')) return answer(r, fx.households)
  return answer(r, fx.household)
})
// A5 약 · OCR · 배포: 교정표 상태는 화면마다 다르게(F2-3 초안 · F2-4 시험 판)
const dr = JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures/drugs.json'), 'utf8'))
let fixMode = 'draft'
await context.route('**/admin/api/drugs/**', (r) => {
  const p = new globalThis.URL(r.request().url()).pathname
  if (p.endsWith('/dict')) return answer(r, dr.dict)
  return answer(r, dr.overview)
})
await context.route('**/admin/api/ocr-fix', (r) => answer(r, fixMode === 'draft' ? dr.fixDraft : dr.fixTest))
await context.route('**/admin/api/deploy**', (r) => {
  const p = new globalThis.URL(r.request().url()).pathname
  return answer(r, p.endsWith('/preview') ? dr.preview : p.endsWith('/releases') ? dr.releases : dr.deploy)
})

// A6 감사 · 공지 · 설정 · 배너: 시험 데이터(tests/fixtures/ops.json, 가명 · 지어낸 글)
const ops = JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures/ops.json'), 'utf8'))
await context.route('**/admin/api/policy-docs', (r) => answer(r, ops.docs))
await context.route(
  (u) => u.pathname === '/admin/api/audit',
  (r) => answer(r, ops.audit),
)
await context.route('**/admin/api/config', (r) => answer(r, ops.config))
await context.route('**/admin/api/messages', (r) => answer(r, ops.messages))
await context.route('**/admin/api/notices', (r) => answer(r, ops.notices))
await context.route('**/admin/api/banners', (r) => answer(r, ops.banners))
// COM-1 모임: 병 목록(CMA3) · 금칙어와 설정값(CMA8). 병 이름은 모두 자리 표시
const read = (name) => JSON.parse(readFileSync(join(import.meta.dirname, `../fixtures/${name}.json`), 'utf8'))
const [com, comOps] = [read('community'), read('community_ops')]
await context.route('**/admin/api/community/**', (r) => answer(r, fx.communityAnswer(r.request().url(), com, comOps)))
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
await page.getByText('‹ 사건 약 물음(dose) O-5521').waitFor({ timeout: 5000 })
await shot('F1-3')

// A4: N7-1 문의함 + 답 쓰기(Q) · F2-1 오류 신고(R) · N7-2 자주 묻는 질문(초안 고르기)
const open = async (path, ready) => {
  await page.goto(`${base}${path}`)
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

// A2: S1 대화 지도 · S2 시나리오 한 장(SC03) · S3 시뮬레이터 · S4 캠페인 · F1-4 SC10 양쪽 화면 재시험(물음 연 뒤)
await open('/studio', '아침 약 물음')
await shot('S1')
await open('/studio/scenarios/SC03', '④ 턴 T1')
await shot('S2')
await open('/studio/sim', '처리 기록 · 오늘 전체')
await page.getByText('대리 기록 뒤 정상 종료 1').waitFor({ timeout: 5000 })
await shot('S3')
await open('/studio/campaigns', '받는 사람별 미리보기')
await shot('S4')
await open('/studio/retest', '한눈에')
await page.getByRole('button', { name: '대신 적어서 닫힘(SC10) 양쪽 화면 재시험' }).click()
await page.getByRole('button', { name: '1 환자 폰에 시험 물음 열기' }).click()
await page.getByText('통과(서버 단계)').waitFor({ timeout: 5000 })
await shot('F1-4')
// A3: F1-1 · FAMILY · N6(1단계를 채운 모습 = 와이어프레임) · N6b(2단계 기다림)
await open(`/family/${fx.HOUSEHOLD}`, '사람과 권한')
await shot('F1-1')
await open('/family', '열기 ›')
await shot('FAMILY')
await open(`/family/${fx.HOUSEHOLD}/transfers`, '수동 옮기기 · 예전 폰이 없을 때')
await page.getByLabel('문의 번호 (보호자 폰 X12a').fill('Q-1207-02')
await page.getByRole('button', { name: '예전 폰 분실 · 보호자 확인 · 문의 답으로 알림' }).click()
await page.getByText('P-41B가 보냄').waitFor({ timeout: 5000 })
await shot('N6')
pendingTransfer = true
await open(`/family/${fx.HOUSEHOLD}/transfers`, '수동 옮기기 · 2단계 확인')
await shot('N6b')
// WDR-2: 모든 가구의 방법별 결과(N6 아래쪽). 앞의 N6 · N6b는 이 칸 없이 찍어 기준 그림을 지킨다
await context.route('**/admin/api/transfers/summary', (r) => answer(r, fx.transferSummary))
await open(`/family/${fx.HOUSEHOLD}/transfers`, '방법별')
await page.getByLabel('끝까지 가지 못한 옮기기').scrollIntoViewIfNeeded()
await shot('N6c')

// A5: F2-2(맞춰 본 모습 = 와이어프레임) · F2-3 · F2-4
await open('/drugs', '읽은 글 넣어 보기')
await page.getByText('사전 6개').waitFor({ timeout: 5000 })
await page.getByLabel('읽은 글 넣어 보기').fill('[약 이름]정50mg')
await page.getByRole('button', { name: '맞춰 보기' }).click()
await page.getByText('같은 이름의 함량 형제 품목').waitFor({ timeout: 5000 })
await shot('F2-2')
await open('/drugs/fix', '같은 시험 자료로 전후 비교')
await shot('F2-3')
fixMode = 'test'
await open('/deploy', '이번 배포 · 함께 나가는 두 가지')
await page.getByText('문의 R-1207-03 ›').waitFor({ timeout: 5000 })
await shot('F2-4')

// A6: ⑩ 문서 판 · 감사 이력 · ⑪ · ⑫ · ⑬(새 공지 채움) · ⑭(첫 배너 고치기)
await open('/audit', '문서 판 (조회)')
await shot('N10')
await open('/audit/log', '관리자 조치 · 4건')
await shot('AUDIT')
await open('/config', '설정값 (지금 값)')
await shot('N11')
await open('/messages', '메시지 사전 (최근 7일 건수)')
await shot('N12')
await open('/notices', '공지 목록')
await page.getByLabel('제목').fill('12월 20일 새벽 2시~4시 점검이 있어요')
await page.getByLabel('본문 (글과 링크만)').fill('점검 중에도 약 알람은 폰에서 그대로 울려요 …')
await page.getByLabel('시작 날').fill('2026-12-12')
await page.getByLabel('끝 날').fill('2026-12-21')
await page.getByLabel('상단 고정').check()
await page.getByLabel('중요(한 줄에서 먼저 + 알림)').check()
await shot('N13')
await open('/banners', '1 · 고치기')
await shot('N14')
await open('/community', '병 고르기 묶음')
await page.getByRole('button', { name: '[병 이름 2]' }).click()
await shot('CMA3')
await open('/community/codes/c1', '이어진 코드')
await shot('CMAC')
await open('/community/guard', '시험해 보기')
await page.getByText('[낱말 1]').waitFor({ timeout: 5000 })
await shot('CMA8')
// COM-5 운영 화면 7장(희성님 12/28 07:46 승인)
for (const [id, path, ready, press] of [
  ['CMAH', 'today', '오늘 볼 것'],
  ['CMA5', 'groups', '모임 열기 요청', '[큰 묶음 1] 환우 가족 모임'],
  ['CMA2', 'watch', '살펴볼 사람', '[큰 묶음 1] 환우 가족 모임 · 1'],
  ['CMA1', 'cases/k1', '들어온 지'],
  ['CMA4', 'notices', '오늘의 질문', '약 먹는 시간, 다들 이렇게 챙겨요'],
  ['CMA6', 'picked', '도움이 된 글', '입원 서류 정리하는 법'],
  ['CMA7', 'stickers', '찾는 말로 잇기'],
]) {
  await open(`/community/${path}`, ready)
  if (press) await page.getByRole('button', { name: press, exact: true }).click()
  await shot(id)
}

await browser.close()
console.log(`관리자 캡처 ${shots.length}장: ${shots.join(' ')}`)
if (errors.length) {
  console.error(`화면 오류: ${errors.join(' | ')}`)
  process.exit(1)
}
