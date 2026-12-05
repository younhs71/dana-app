// 두 폰 시나리오: 엄마 폰 가입 → 하늘이 폰 초대 → 하늘이 폰 잇기 → 아파요 › 배 › 아주 많이 → 엄마 폰 대화방에 소식
// 화면은 WebView 개발자 도구(CDP)로 누른다. 결과는 ::notice::/::error:: 줄과 build/two-phone/*.png 로 남는다.
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'

const [KID, MOM, PKG, OUT] = process.argv.slice(2)
const adb = (d, ...a) => execFileSync('adb', ['-s', d, ...a], { encoding: 'utf8' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const step = (s) => console.log(`::notice::${s}`)

async function open(dev, port) {
  adb(dev, 'shell', 'am', 'force-stop', PKG)
  adb(dev, 'shell', 'monkey', '-p', PKG, '-c', 'android.intent.category.LAUNCHER', '1')
  let sock = ''
  for (let i = 0; i < 60 && !sock; i++) {
    await sleep(1000)
    const pid = adb(dev, 'shell', 'pidof', PKG).trim()
    if (pid) sock = adb(dev, 'shell', 'cat', '/proc/net/unix').match(new RegExp(`webview_devtools_remote_${pid}\\b`))?.[0] ?? ''
  }
  if (!sock) throw new Error(`${dev} WebView 개발자 도구를 못 찾음`)
  try { adb(dev, 'forward', '--remove', `tcp:${port}`) } catch {}
  adb(dev, 'forward', `tcp:${port}`, `localabstract:${sock}`)
  let browser
  for (let i = 0; i < 20 && !browser; i++) {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null)
    if (!browser) await sleep(1000)
  }
  if (!browser) throw new Error(`${dev} CDP 연결 실패`)
  let page
  for (let i = 0; i < 20 && !page; i++) {
    page = browser.contexts()[0]?.pages().find((p) => p.url().startsWith('https://localhost'))
    if (!page) await sleep(500)
  }
  if (!page) throw new Error(`${dev} 앱 화면을 못 찾음`)
  page.setDefaultTimeout(20000)
  return { browser, page }
}
const click = (page, name, exact = false) => page.getByRole('button', { name, exact }).first().click()
const shot = (page, n) => page.screenshot({ path: `${OUT}/${n}.png` }).catch(() => undefined)

let mom, kid
try {
  // 1) 엄마 폰: 보호자로 가입하고 하늘이를 만든다
  mom = await open(MOM, 9223)
  const m = mom.page
  await click(m, '시작하기')
  await click(m, '보호자예요')
  await click(m, '다음')
  await click(m, '아이')
  await click(m, '다음')
  await m.getByLabel('부르는 이름').fill('하늘이')
  await click(m, '다음')
  await click(m, '다음') // 태어난 해: 아이 기본값
  await click(m, '법정대리인')
  await click(m, '엄마', true)
  await click(m, '확인했어요')
  await click(m, '모두 동의해요')
  await click(m, '동의하고 다음')
  await m.getByLabel('부르는 말').fill('엄마')
  await click(m, '시작하기')
  await m.getByRole('button', { name: '더보기' }).first().waitFor()
  step('엄마 폰 가입 완료')

  // 2) 엄마 폰: 하늘이 폰 초대 코드
  await click(m, '더보기', true)
  await click(m, '가족')
  await click(m, '가족 초대')
  await click(m, '하늘이 폰')
  await click(m, '초대 만들기')
  const code = (await m.getByLabel('초대 코드').innerText()).replace(/\D/g, '')
  if (code.length !== 6) throw new Error(`초대 코드가 이상함: ${code.length}자리`)
  await shot(m, '1-mom-invite')
  step('초대 코드 만듦')

  // 3) 하늘이 폰: 코드로 잇기
  kid = await open(KID, 9222)
  const k = kid.page
  await click(k, '시작하기')
  await click(k, '초대를 받았어요')
  await click(k, '다음')
  await k.getByLabel('초대 코드').fill(code)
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
    await mom.page.getByRole('button', { name: /하늘이/ }).first().click().catch(() => undefined)
    seen = await mom.page.getByText("'아주 많이 아파요'").first().waitFor({ timeout: 8000 }).then(() => true, () => false)
    if (!seen) await mom.browser.close().catch(() => undefined)
  }
  await shot(mom.page, '4-mom-news')
  if (!seen) throw new Error('엄마 폰 대화방에 소식이 안 보임')
  step('✅ 두 폰 시험 통과: 하늘이 아파요 → 엄마 폰 소식')
} catch (e) {
  console.log(`::error::두 폰 시험 실패 — ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`)
  for (const s of [mom, kid]) if (s) await shot(s.page, `fail-${s === mom ? 'mom' : 'kid'}`)
  process.exitCode = 1
} finally {
  for (const s of [mom, kid]) await s?.browser.close().catch(() => undefined)
}
