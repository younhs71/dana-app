// 아이폰 본체 시험: 빈 폰에서 가입 → 약 넣기 → 먹었어요 → 껐다 켜도 그대로인지, 서버에도 갔는지.
// 시뮬레이터의 진짜 앱(APP_START가 있으면 driver.mjs) 또는 맥 없이(desk.mjs). 시험 서버에만 쓴다. 사람은 하늘이, 약은 A약.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const phone = !!process.env.APP_START
const { page, relaunch, close } = await import(phone ? './driver.mjs' : './desk.mjs')
const OUT = process.env.VISUAL_OUT ?? '/tmp/body'
mkdirSync(OUT, { recursive: true })
const wait = (ms) => page.waitForTimeout(ms)
const shot = (id) => page.screenshot({ path: join(OUT, `${id}.png`) })
const errors = []
page.on('pageerror', (e) => errors.push(String(e.message ?? e)))

let failed = 0
const check = (what, ok, more = '') => {
  if (!ok) failed++
  console.log(`${ok ? '통과' : '실패'} · ${what}${more === '' ? '' : ` · ${more}`}`)
}
const words = () => page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '))
const at = () => page.evaluate(() => document.querySelector('[data-testid^="screen-"]')?.dataset.testid.slice(7) ?? '')
const until = async (f, ms = 15_000) => {
  for (const end = Date.now() + ms; ; await wait(250)) {
    const got = await f()
    if (got || Date.now() > end) return got
  }
}
/** 다리로 바로 부르기(화면이 쓰는 것과 같은 자리) */
const core = (name, args = {}, plugin = 'DanaCore') =>
  page.evaluate(
    ([p, n, a]) =>
      window.Capacitor.nativePromise(p, n, a).then(
        (out) => ({ out }),
        (e) => ({ fail: String(e?.message ?? e) }),
      ),
    [plugin, name, args],
  )
const rows = async (table) => (await core('dbSelect', { table })).out?.rows ?? []

const tap = (id) => page.getByTestId(id).first().click()
const button = (name) => page.getByRole('button', { name }).first().click()
const JOIN = {
  O00: () => tap('O00-next'),
  O01: () => tap('O01-next'),
  O02: () => tap('O02-next'),
  O03: async () => {
    await tap('O03-patient')
    await tap('O03-next')
  },
  OP1s: async () => {
    await page.getByTestId('OP1s-name').first().fill('하늘이')
    await tap('OP1s-next')
  },
  OP2: async () => {
    await tap('OP2-chip-female')
    await tap('OP2-next')
  },
  OP7: () => tap('OP7-unknown'),
  OP5a: () => tap('OP5a-alone'),
  MN1: () => tap('MN1-manual'),
}
/** 화면마다 할 일을 하며 간다. 모르는 화면이면 멈추고 그 화면을 적는다 */
async function walk(table, end) {
  for (let i = 0; i < 40; i++) {
    const now = await until(at)
    if (end(now)) return now
    if (!table[now]) {
      if (await until(async () => (await at()) !== now, 3000)) continue
      await shot(`stop-${now}`)
      const ids = await page.evaluate(() => [...document.querySelectorAll('[data-testid]')].map((e) => e.dataset.testid).join(' '))
      throw new Error(`모르는 화면 ${now}: ${ids}\n${(await words()).slice(0, 400)}`)
    }
    await table[now]()
    await until(async () => (await at()) !== now, 6000)
  }
  throw new Error('40화면 안에 못 끝냄')
}

try {
  await relaunch()
  const info = (await core('appInfo')).out
  check('다리가 답함', info?.bridge === 5 && info.native >= 1, JSON.stringify(info))
  check('폰 화면으로 앎', (await page.evaluate(() => window.Capacitor.getPlatform())) === 'ios')
  await walk(JOIN, (s) => s === 'H1')
} catch (e) {
  check('끝까지 감', false, e.message)
  await shot('fail').catch(() => undefined)
}
if (errors.length) console.log('화면 오류:', [...new Set(errors)].join(' / '))
await close()
process.exit(failed ? 1 : 0)
