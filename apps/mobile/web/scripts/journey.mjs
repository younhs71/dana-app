// 통합 시험(화면 · 메모리 저장소): 인트로 시작 길 둘을 처음부터 끝까지 누르고, MVP1·1.5 기능을 한 번씩 쓴다.
// 초대받은 보호자 길(OGL·OG2 → OG8~OG10)은 서버가 있어야 해서 서버 pytest(test_people_sync·test_family_erase)가 맡는다.
// 쓰는 법: npx vite preview --port 4173 & node scripts/journey.mjs
import { chromium } from 'playwright'

const URL = process.env.A11Y_URL ?? 'http://localhost:4173/'
const browser = await chromium.launch()
const results = []
let page
let errors = []

const click = async (name, exact = false) => {
  await page.getByRole('button', { name, exact }).first().click({ timeout: 5000 })
  await page.waitForTimeout(150)
}
// 폰 뒤로 버튼(안드로이드가 부르는 것과 같은 길). 연속 누름 막기(300ms)를 넘겨 누른다
const phoneBack = async () => {
  await page.waitForTimeout(350)
  return page.evaluate(() => window.__danaBack())
}
const see = async (text) => {
  await page.getByText(text).first().waitFor({ timeout: 5000 })
}
async function step(name, fn) {
  try {
    await fn()
    results.push(['통과', name])
  } catch (e) {
    results.push(['실패', `${name} — ${String(e.message ?? e).split('\n')[0]}`])
    await page.screenshot({ path: `/tmp/journey-${results.length}.png` }).catch(() => undefined)
  }
}
async function fresh() {
  page = await browser.newPage({ viewport: { width: 390, height: 844 }, acceptDownloads: true })
  page.on('pageerror', (e) => errors.push(String(e)))
  // 언제 돌려도 같게: 화면 시계를 오늘 오전 9:30으로 맞춘다(아침 약 8:00은 지남, 점심은 아직)
  await page.addInitScript(() => {
    const real = Date
    const t = new real()
    t.setHours(9, 30, 0, 0)
    const shift = t.getTime() - real.now()
    class Fake extends real {
      constructor(...a) {
        if (a.length === 0) super(real.now() + shift)
        else super(...a)
      }
      static now() {
        return real.now() + shift
      }
    }
    globalThis.Date = Fake
  })
  await page.goto(URL)
}

// ── 길 1: 환자 본인(O03 환자예요) ─────────────────────────────
await fresh()
await step('BACK 인트로: 화면에 ‹가 없어도 폰 뒤로 버튼은 한 단계 · 첫 화면에서만 앱 밖으로', async () => {
  await click('시작하기')
  if ((await phoneBack()) !== true) throw new Error('O01에서 앱 밖으로 나감')
  await see('약은 꼬박꼬박')
  if ((await phoneBack()) !== false) throw new Error('첫 화면은 폰 기본 동작이어야 함')
})
await step('환자 본인 인트로 O00→O10→C7', async () => {
  await click('시작하기')
  await click('다음')
  await click('다음')
  await click('환자예요')
  await click('다음')
  await page.getByLabel('부르는 이름').fill('민지')
  await click('다음')
  await page.getByTestId('OP2-chip-female').click() // 성별 필수(12/19)
  await click('다음') // OP2(기본 해) → OP7(명세 v4.21 OP5 삭제)
  await click('아직 몰라요') // B2: 바로 OM1(OP9 없음)
  // B3: 새 약 등록 MN(직접 입력)
  await page.getByTestId('MN1-manual').click()
  await page.getByTestId('MNA1-name').fill('약A')
  await page.getByTestId('MNA1-slot-morning').click()
  await page.getByTestId('MNA1-done').click()
  await page.getByTestId('MN31-save').click()
  await click('다음')
  await page.getByTestId('MN34-save').click()
  await page.getByTestId('MN8-skip').click()
  // 명세 v4.21: OP5 삭제 — OP5a 회원 가입에서 가입 없이 혼자 쓸게요
  await page.getByTestId('OP5a-alone').click()
  await see('준비')
  await click('시작하기')
  await page.waitForTimeout(400)
  await click('알았어요').catch(() => undefined) // C7a
  await see('대화')
})
await step('대화방: 약 물음 답하기(C1→C2)', async () => {
  await page
    .getByRole('button', { name: /여남이/ })
    .first()
    .click()
  await page.waitForTimeout(300)
  await click('먹었어요')
  // 새벽에 돌리면 아침 약이 아직 시간 전이라 한 번 더 묻는다
  await page
    .getByRole('button', { name: '적을게요', exact: true })
    .click({ timeout: 800 })
    .catch(() => undefined)
  await see('기록됨')
})
await step('C5 ＋ 판 · S4 몸 상태', async () => {
  await click('더 하기')
  await click('몸 상태')
  await click('그저 그래요')
  await see('오늘 몸 · 그저 그래요')
})
await step('C5 물 기록(같은 날 더하기)', async () => {
  await click('더 하기')
  await click('물 · 잠 기록')
  await click('2잔')
  await click('더 하기')
  await click('물 · 잠 기록')
  await click('1잔')
  await see('물 3잔')
})
await step('C6 메모', async () => {
  await click('더 하기')
  await click('메모 쓰기')
  await page.getByLabel('메모', { exact: true }).fill('점심 늦게 먹음')
  await click('남기기')
  await see('점심 늦게 먹음')
})
await step('S1 아픈 곳 기록', async () => {
  // B4: 답한 뒤 열린 할 일이 있으면 아래 줄이 [＋ | 메시지 적기]라서 ＋ 판의 '아픈 곳'으로 간다
  await click('더 하기')
  await click('아픈 곳', true)
  await page.locator('.tiles button').first().click()
  await page.locator('.scale button').nth(2).click()
  // 2차 G7: S1은 대화방 위 시트 — 뒤 화면의 '아픈 곳 기록하기'와 헷갈리지 않게 정확히
  await click('기록하기', true)
  await page.waitForTimeout(300)
})
await step('B3 MN 새 약 등록: M6 ＋ 새 약 추가 → 직접 입력 → 저장 → MN9 → 내 약', async () => {
  await click('뒤로').catch(() => undefined)
  await click('내 약', true)
  await page.getByTestId('M6-add').click()
  await page.getByTestId('MN1-manual').click()
  await page.getByTestId('MNA1-name').fill('약B')
  await page.getByTestId('MNA1-slot-dinner').click()
  await page.getByTestId('MNA1-done').click()
  await page.getByTestId('MN31-save').click()
  await page.getByTestId('MN34-save').click()
  await see('넣었어요')
  await page.getByTestId('MN9-meds').click()
  await see('약B')
})
await step('M6 내 약 · M10 알림 쉬기 · 그만 쉬기', async () => {
  await click('뒤로').catch(() => undefined)
  await click('내 약', true)
  await click('알림 쉬기')
  await click('외출·여행')
  await click('쉬기 시작')
  await see('쉬는 중')
  await click('그만 쉬기')
  await page.waitForTimeout(300)
  if (await page.getByText('쉬는 중').count()) throw new Error('그만 쉬기가 안 됨')
})
await step('R1 지난 기록에 몸·물·잠·메모', async () => {
  await click('더보기', true)
  await click('지난 기록')
  await see('몸 · 물 · 잠')
  await see('물 3잔')
  await see('점심 늦게 먹음')
  await click('뒤로')
})
await step('X7 내 기록 내보내기(CSV 파일)', async () => {
  await page.getByTestId('X1-profile').click()
  await page.getByTestId('X7p-export').click()
  const dl = page.waitForEvent('download', { timeout: 5000 })
  await click('표(CSV)')
  const file = await dl
  if (!/dana_records_\d{8}\.csv/.test(file.suggestedFilename())) throw new Error(file.suggestedFilename())
  await click('뒤로')
  await click('뒤로')
})
await step('X5a 울리는 방식 · 간격 · X7a 가족 번호(이 폰에만)', async () => {
  await click('알림')
  await click('울리는 방식')
  await page.getByTestId('X5a-ring-v').click()
  await page.getByTestId('X5a-pre-15').click()
  await see('15분 전에 미리 알려요')
  await click('뒤로')
  await see('진동만')
  await click('뒤로')
  await page.getByTestId('X1-profile').click()
  await page.getByTestId('X7p-phones').click()
  await page.getByTestId('X7a-add').click()
  await page.getByTestId('X7a-name').fill('아빠')
  await page.getByTestId('X7a-tel').fill('01000000002')
  await page.getByTestId('X7a-save').click()
  await see('010-0000-0002')
  await click('뒤로')
  await click('뒤로')
})
await step('X14 앱 정보 · 업데이트 확인 · X14b 라이선스 · X15 앱 추천', async () => {
  await click('앱 정보')
  await page.getByTestId('X14-check').click()
  await see('최신이에요')
  await click('오픈소스 라이선스')
  await see('SQLCipher')
  await click('뒤로')
  await click('뒤로')
  await click('앱 추천하기')
  await see('이름 · 병 · 기록은 들어가지 않아요')
  await click('뒤로')
})
await step('X10~X13a 도움·문의: 자주 묻는 질문 · 새로 묻기 · 오류 신고', async () => {
  await click('도움·문의')
  await click('자주 묻는 질문')
  await click('약 알림이 안 울려요')
  await click('도움이 됐어요')
  await click('설정해도 안 울려요')
  await page.getByTestId('X13-body').fill('아침 알림이 안 울렸어요')
  await click('신고 보내기')
  await see('접수 번호')
  await click('보낸 신고 보기')
  await see('약 알림 신고')
  // 묻고 답하기 → 질문 보기 → 자주 묻는 질문 → 도움·문의 → 더보기
  for (let i = 0; i < 4; i++) await click('뒤로')
  await see('아픈 곳 목록')
})
await step('S9·S10 아플 때 카드 적기 → 기록하면 카드', async () => {
  await click('아픈 곳 목록')
  await page.getByRole('button', { name: '카드', exact: true }).first().click()
  await page.getByLabel(/병원에서 알려 준 안내/).fill('열이 38도 넘으면 소아과로')
  await click('저장')
  await click('뒤로')
  await click('대화', true)
  await page
    .getByRole('button', { name: /여남이/ })
    .first()
    .click()
  await click('더 하기')
  await click('아픈 곳', true)
  await page.locator('.tiles button').first().click()
  await page.locator('.scale button').nth(3).click()
  await click('기록하기', true)
  await see('열이 38도 넘으면 소아과로')
  await click('닫기')
})

// ── 길 2: 보호자가 아이를 새로(OG1 → OGN 아이 → … → OF1) ────────
await page.close()
await fresh()
await step('보호자 먼저 인트로 OG1→OGN→OP*→OF1→O10→C7', async () => {
  await click('시작하기')
  await click('다음')
  await click('머리가 아파요')
  await page.getByTestId('O02-chip-3').click()
  await click('저장하기')
  await click('다음')
  await click('보호자예요')
  await click('다음')
  await page.getByTestId('OG1-agree').click()
  await click('제가 먼저 시작할게요')
  await click('동의하고 Google로 가입하기')
  await click('아이')
  await click('다음')
  await page.getByLabel('부르는 이름').fill('하늘이')
  await click('다음')
  for (let i = 0; i < 5; i++) await click('+10', true)
  for (let i = 0; i < 7; i++) await click('−1', true)
  await click('다음')
  await click('법정대리인')
  await click('엄마', true)
  await click('확인했어요') // → OP7(명세 v4.21 OP5 삭제)
  await click('아직 몰라요') // B2: 바로 OM1(OP9 없음)
  await page.getByTestId('MN1-manual').click()
  await page.getByTestId('MNA1-name').fill('약A')
  await page.getByTestId('MNA1-slot-morning').click()
  await page.getByTestId('MNA1-done').click()
  await page.getByTestId('MN31-save').click()
  await click('다음')
  await page.getByTestId('MN34-save').click()
  await page.getByTestId('MN8-skip').click()
  await click('모두 동의해요')
  await click('동의하고 다음')
  await page.getByLabel('부르는 말').fill('엄마')
  await click('다음')
  await page.waitForTimeout(400)
  await click('나중에 할게요')
  await click('폰이 없어요')
  await click('시작하기')
  // 보호자 길은 시작 뒤에 알림 미리보기(2/2)가 한 번 더 있다: 허락 창 없이 계속
  await click('알림 없이 계속')
  await see('준비 완료')
  await click('시작하기') // 준비 완료 화면
  await page.waitForTimeout(400)
  await click('알았어요').catch(() => undefined)
  await see('대화')
})
// B5: 아이 방(하늘이 · 엄마 방)은 KidRoom이라 '남은 준비'가 없다. C11은 내 방(나의 약과 몸)의 '할 일' 줄에서 연다
await step('C11 남은 준비: 병 이름 적기 안내', async () => {
  await page
    .getByRole('button', { name: /나의 약과 몸/ })
    .first()
    .click()
  await click('펼치기')
  await see('병 이름 적기')
  await click('뒤로')
})
await step('GM1 홈 · 전체 탭(2명)', async () => {
  await click('홈', true)
  await page.getByRole('tab', { name: '전체' }).click()
  await see('우리 가족')
  await page.locator('.everyone').first().waitFor()
  if ((await page.locator('.everyone').count()) < 2) throw new Error('사람 카드가 2장이 아님')
  await page.locator('.everyone').first().click()
  await see('홈')
})
await step('GM6 내 약 · 전체 탭', async () => {
  await click('내 약', true)
  await page.getByRole('tab', { name: '전체' }).click()
  await see('내 약 · 전체')
})
await step('W5 다른 사람 제목: 진료 · 하늘이', async () => {
  await page.getByRole('tab', { name: '하늘이' }).first().click()
  await click('더보기', true)
  await click('진료')
  await see('진료 · 하늘이')
})

await browser.close()
for (const [r, n] of results) console.log(`${r === '통과' ? '✓' : '✗'} ${n}`)
const failed = results.filter(([r]) => r !== '통과').length
console.log(`통합 시험 ${results.length - failed}/${results.length} 통과 · 화면 오류 ${errors.length}`)
if (errors.length) console.error(errors.slice(0, 5))
process.exit(failed || errors.length ? 1 : 0)
