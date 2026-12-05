// 두 폰 시나리오: 엄마 폰 가입 → 하늘이 폰 초대 → 하늘이 폰 잇기 → 아파요 › 배 › 아주 많이 → 엄마 폰 대화방에 소식
// 화면은 WebView 개발자 도구(CDP)로 누른다. 결과는 ::notice::/::error:: 줄과 build/two-phone/*.png 로 남는다.
import { _android as android } from 'playwright-core'

const [KID, MOM, PKG, OUT] = process.argv.slice(2)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let doing = '시작'
const step = (s) => console.log(`::notice::${s}`)

// Playwright의 안드로이드 연결(adb)로 앱 WebView 화면을 잡는다. port는 쓰지 않음(예전 이름 유지)
let devices
const PHONE = Symbol('phone')
async function attach(ph) {
  // 첫 실행 때 앱이 화면(WebView)을 한두 번 새로 만들 수 있다: 3초 동안 닫히지 않는 화면을 잡을 때까지(최대 6번)
  for (let i = 0; i < 6; i++) {
    const wv = await ph.dev.webView({ pkg: PKG }, { timeout: 60000 })
    const page = await wv.page()
    await page.waitForLoadState('domcontentloaded').catch(() => undefined)
    await page.getByRole('button').first().waitFor({ timeout: 90000 }).catch(() => undefined)
    await sleep(3000)
    if (!page.isClosed()) {
      ph.page = page
      page.setDefaultTimeout(20000)
      return
    }
  }
  throw new Error(`${ph.name} 앱 화면을 잡지 못함(계속 닫힘)`)
}
async function open(dev, _port) {
  devices ??= await android.devices()
  const d = devices.find((x) => x.serial() === dev)
  if (!d) throw new Error(`${dev} 기기를 못 찾음`)
  await d.shell(`am force-stop ${PKG}`)
  await d.shell(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`)
  const ph = { name: dev === MOM ? '엄마 폰' : '하늘이 폰', dev: d, page: null, browser: { close: async () => undefined } }
  await attach(ph)
  return ph
}
// 화면 연결이 잠깐 끊기면(WebView 다시 그림 등) 다시 붙어 그 단계를 한 번 더 한다
const live = (ph) =>
  new Proxy({}, { get: (_, k) => (k === PHONE ? ph : typeof ph.page[k] === 'function' ? ph.page[k].bind(ph.page) : ph.page[k]) })
async function retry(page, fn) {
  try {
    return await fn()
  } catch (e) {
    const ph = page[PHONE]
    if (!ph || !/closed|detached/i.test(String(e?.message))) throw e
    for (let n = 1; ; n++) {
      console.log(`::warning::${ph.name} 화면 연결이 끊겨 다시 붙음(${doing}, ${n}번째)`)
      await attach(ph)
      try {
        return await fn()
      } catch (e2) {
        if (n >= 3 || !/closed|detached/i.test(String(e2?.message))) throw e2
      }
    }
  }
}
const click = (page, name, exact = false) => {
  doing = `'${name}' 누르기`
  return retry(page, () => page.getByRole('button', { name, exact }).first().click())
}
const fill = (page, label, value) => {
  doing = `'${label}' 적기`
  return retry(page, () => page.getByLabel(label).fill(value))
}
// O01 '다나가 하는 일'이 있으면 새 인트로
const hasIntro = (page) =>
  page.getByRole('button', { name: '건너뛰기' }).first().waitFor({ timeout: 5000 }).then(() => true, () => false)
// O01 → O02 직접 해보기(머리 · 3 · 저장) → O03
async function practice(page) {
  await click(page, '다음')
  await click(page, '머리가 아파요')
  await click(page, '3', true)
  await click(page, '저장하기')
  await click(page, '다음')
}
async function readCode(page) {
  doing = '초대 코드 읽기'
  const code = (await page.getByLabel('초대 코드').first().innerText()).replace(/\D/g, '')
  if (code.length !== 6) throw new Error(`초대 코드가 이상함: ${code.length}자리`)
  return code
}
// 보이는 버튼을 정한 순서로 눌러 대화 목록(더보기 탭)까지 간다. 아이 폰 초대 화면이 나오면 코드를 읽는다
const WALK = [
  '카카오톡으로 보내기 · QR 보여 주기', '보내고 다음', '알았어요', '나중에 할게요', '알림 없이 계속',
  '약은 나중에 등록할게요', '나중에 등록할게요',
  '모두 동의해요', '동의하고 다음', '동의하고 시작하기', '아직 몰라요', '직접 적기', '약 1개 · 다음', '좋아요 · 다음',
  '알림 켜러 가기', '엄마', '시작하기', '다음', '약 등록하러 가기',
]
const ONCE = new Set(['모두 동의해요', '아직 몰라요', '약 등록하러 가기', '알림 켜러 가기', '엄마'])
async function walkToShell(page) {
  let code = ''
  const done = new Set()
  let stuck = 0 // '저장 중…'처럼 버튼이 잠깐 잠긴 화면은 조금 기다렸다 다시 본다
  for (let i = 0; i < 60; i++) {
    await sleep(700)
    if (await page.getByRole('button', { name: '더보기', exact: true }).first().isVisible().catch(() => false)) return code
    const typed = async (label, value) => {
      const box = page.getByLabel(label, { exact: true }).first()
      if (!(await box.isVisible().catch(() => false)) || (await box.inputValue().catch(() => 'x')) !== '') return false
      await fill(page, label, value)
      return true
    }
    if (await typed('부르는 말', '엄마')) continue
    if (!done.has('약A') && (await typed('약 더 넣기', '약A'))) {
      done.add('약A')
      await click(page, '약 더 넣기', true)
      continue
    }
    const names = await retry(page, () => page.evaluate(() =>
      [...document.querySelectorAll('button')]
        .filter((b) => !b.disabled && b.offsetParent !== null)
        .map((b) => (b.getAttribute('aria-label') || b.innerText || '').replace(/\s+/g, ' ').trim())))
    // '엄마'(부르는 말 칩)는 이름이 딱 맞을 때만
    const hit = (w) => names.some((n) => n === w || (w !== '엄마' && n.startsWith(w)))
    const pick = WALK.find((w) => !(ONCE.has(w) && done.has(w)) && hit(w))
    if (!pick) {
      // 저장·불러오기 중이면 버튼이 잠겨 있다. 최대 약 15초(10번) 기다린 뒤에야 모른다고 끝낸다
      if (++stuck <= 10) {
        await sleep(800)
        continue
      }
      throw new Error(`다음에 누를 버튼을 모름: ${names.slice(0, 8).join(' | ')}`)
    }
    stuck = 0
    done.add(pick)
    if (pick === '엄마') {
      doing = "'엄마' 칩 누르기"
      await retry(page, () => page.getByRole('button', { name: '엄마', exact: true }).first().click())
      continue
    }
    console.log(`  · [${names.slice(0, 6).join(' | ')}] → ${pick}`)
    await click(page, pick)
    if (pick.startsWith('카카오톡으로 보내기')) {
      code = await readCode(page)
      await shot(page, '1-mom-invite')
    }
  }
  throw new Error('대화 목록까지 못 감(60단계)')
}
const shot = (page, n) => page.screenshot({ path: `${OUT}/${n}.png` }).catch(() => undefined)

let mom, kid
try {
  // 1) 엄마 폰: 보호자로 가입하고 하늘이를 만든다
  //    새 인트로(B5 v1.0): O00 → O01 → O02(직접 해보기) → O03 → OG* → OP* → OF1(아이 폰 초대) → O10 → C7
  //    옛 인트로(인트로 화면이 없는 판)도 그대로 지나가게 둔다
  mom = await open(MOM, 9223)
  const m = live(mom)
  await click(m, '시작하기') // O00
  const newIntro = await hasIntro(m)
  if (newIntro) await practice(m) // O01 → O02 → O03
  await click(m, '보호자예요')
  await click(m, '다음')
  if (newIntro) await click(m, '다음') // OG1 → OGN
  await click(m, '아이')
  await click(m, '다음')
  await fill(m, '부르는 이름', '하늘이')
  await click(m, '다음')
  await click(m, '다음') // 태어난 해: 아이 기본값(10살 → 14세 미만)
  await click(m, '법정대리인')
  await click(m, '엄마', true)
  await click(m, '확인했어요')
  // 그 뒤 화면은 판마다 다르다(병 이름·약·알림·동의·가족 초대·아이 폰): 보이는 버튼을 보고 끝(대화 목록)까지 간다
  let code = await walkToShell(m)
  await m.getByRole('button', { name: '더보기' }).first().waitFor()
  step(`엄마 폰 가입 완료(${newIntro ? '새 인트로 O00~O10' : '옛 인트로'})`)

  // 2) 옛 인트로: 더보기 › 가족에서 하늘이 폰 초대 코드
  if (!code) {
    await click(m, '더보기', true)
    await click(m, '가족')
    await click(m, '가족 초대')
    await click(m, '하늘이 폰')
    await click(m, '초대 만들기')
    code = await readCode(m)
    await shot(m, '1-mom-invite')
  }
  step('초대 코드 만듦')

  // 3) 하늘이 폰: 코드로 잇기
  kid = await open(KID, 9222)
  const k = live(kid)
  await click(k, '시작하기') // O00
  if (await hasIntro(k)) await practice(k) // O01 → O02 → O03
  await click(k, '초대를 받았어요')
  await click(k, '다음')
  // 새 인트로: OG1 '어떻게 시작할까요?'에서 6자리 코드를 고르고 다음 → OGC 코드 칸
  const og1 = await k.getByRole('button', { name: '6자리 코드로 이을게요' }).first().waitFor({ timeout: 5000 }).then(() => true, () => false)
  if (og1) {
    await click(k, '6자리 코드로 이을게요')
    await click(k, '다음')
  }
  await fill(k, '초대 코드', code)
  await click(k, '연결하기')
  await click(k, '좋아요, 같이 해요')
  await k.getByRole('button', { name: '아파요', exact: true }).waitFor()
  await shot(k, '2-kid-home')
  step('하늘이 폰 연결 완료')

  // 4) 하늘이 폰: 아파요 › 배 › 아주 많이
  await click(k, '아파요', true)
  await click(k, '배', true)
  await click(k, '아주 많이', true)
  await sleep(3000) // 기록이 서버로 올라갈 시간
  await shot(k, '3-kid-sent')
  step('하늘이 폰 기록 보냄')

  // 5) 엄마 폰: 앱을 다시 열면(시험 APK엔 푸시 없음) 받아 와서 대화방에 소식이 보여야 한다
  await mom.browser.close().catch(() => undefined)
  let seen = false
  for (let i = 0; i < 3 && !seen; i++) {
    mom = await open(MOM, 9223)
    await sleep(3000)
    await click(mom.page, '대화', true).catch(() => undefined)
    // 소식이 하늘이 방 또는 우리 가족 방에 온다(판마다 다름): 두 방을 차례로 본다
    for (const room of [/하늘이/, /우리 가족/]) {
      await click(mom.page, '대화', true).catch(() => undefined)
      await mom.page.getByRole('button', { name: room }).first().click().catch(() => undefined)
      seen = await mom.page.getByText(/아주 많이/).first().waitFor({ timeout: 6000 }).then(() => true, () => false)
      if (seen) break
      await mom.page.goBack().catch(() => undefined)
    }
    if (!seen) {
      const list = await mom.page.evaluate(() => document.body.innerText).catch(() => '')
      console.log(`  · 엄마 폰 ${i + 1}번째: ${String(list).replace(/\s+/g, ' ').slice(0, 160)}`)
      await mom.browser.close().catch(() => undefined)
    }
  }
  await shot(mom.page, '4-mom-news')
  if (!seen) throw new Error('엄마 폰 대화방에 소식이 안 보임')
  step('✅ 두 폰 시험 통과: 하늘이 아파요 → 엄마 폰 소식')
} catch (e) {
  console.log(`::error::두 폰 시험 실패(${doing}) — ${String(e?.message ?? e).split('\n')[0].slice(0, 200)}`)
  for (const s of [mom, kid]) {
    if (!s) continue
    const who = s === mom ? '엄마 폰' : '하늘이 폰'
    await shot(s.page, `fail-${s === mom ? 'mom' : 'kid'}`)
    // 그때 화면에 보이던 글(이름·약 이름 없음: 시험 데이터 '하늘이'만)
    const text = await s.page.evaluate(() => document.body.innerText).catch(() => '(못 읽음)')
    console.log(`::error::${who} 화면: ${String(text).replace(/\s+/g, ' ').slice(0, 300)}`)
  }
  process.exitCode = 1
} finally {
  for (const d of devices ?? []) await d.close().catch(() => undefined)
}
