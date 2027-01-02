// 아이폰 본체 시험: 빈 폰에서 가입 → 약 넣기 → 먹었어요 → 껐다 켜도 그대로인지, 서버에도 갔는지. 이어서 가족 연결(family.mjs) · 모임(club.mjs).
// 시뮬레이터의 진짜 앱(APP_START가 있으면 driver.mjs) 또는 맥 없이(desk.mjs). 시험 서버에만 쓴다. 사람은 하늘이, 약은 A약.
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { club } from './club.mjs'
import { family } from './family.mjs'

const phone = !!process.env.APP_START
const { page, relaunch, openLink, close, touch } = await import(phone ? './driver.mjs' : './desk.mjs')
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
const ask = (name, args, plugin) =>
  page.evaluate(
    ([p, n, a]) =>
      window.Capacitor.nativePromise(p, n, a).then(
        (out) => ({ out }),
        (e) => ({ fail: String(e?.message ?? e) }),
      ),
    [plugin, name, args],
  )
const core = async (name, args = {}, plugin = 'DanaCore') =>
  (await ask(name, args, plugin)) ??
  // 묻는 사이 앱이 화면을 새로 열면(초기화 뒤) 답이 없다. 새 화면이 뜬 뒤 다시 묻는다
  (await until(() => ask(name, args, plugin)))
const rows = async (table) => (await core('dbSelect', { table })).out?.rows ?? []

const tap = (id) => page.getByTestId(id).first().click({ timeout: 8000 })
const button = (name) => page.getByRole('button', { name }).first().click({ timeout: 8000 })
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
const MED = {
  MNA1: () => wait(500),
  MN31: () => tap('MN31-save'),
  MN34: () => tap('MN34-save'),
  MN7: () => tap('MN7-next'),
  // 진짜 아이폰은 여기서 알림 · 알람 허락 창을 차례로 띄운다
  MN8: async () => {
    await tap('MN8-agree')
    if (!phone) return
    await wait(1500)
    await shot('ask-notice')
    await touch('press', { text: '허용|Allow' })
    await wait(1500)
    await shot('ask-alarm')
    await touch('press', { text: '허용|Allow' })
  },
  OP5a: () => tap('OP5a-alone'),
  MN9: () => tap('MN9-home'),
  O10: () => tap('O10-next'),
}
/** 화면마다 할 일을 하며 간다. 모르는 화면이면 멈추고 그 화면을 적는다 */
async function walk(table, end) {
  for (let i = 0; i < 40; i++) {
    const now = await until(at)
    if (end(now)) return now
    if (!table[now]) {
      if (await until(async () => (await at()) !== now, 3000)) continue
      await shot(`stop-${now}`)
      const ids = await page.evaluate(() =>
        [...document.querySelectorAll('[data-testid]')].map((e) => e.dataset.testid).join(' '),
      )
      throw new Error(`모르는 화면 ${now}: ${ids}\n${(await words()).slice(0, 400)}`)
    }
    try {
      await table[now]()
    } catch (e) {
      // 앞에서 누른 것이 늦게 먹혀 그사이 다음 화면으로 갔으면 이어 간다. 그대로 머물러 있으면 실패
      if (!(await until(async () => ![now, ''].includes(await at()), 3000))) throw e
    }
    await until(async () => (await at()) !== now, 6000)
  }
  throw new Error('40화면 안에 못 끝냄')
}

let finger
if (phone) {
  // 허락 창과 알람의 단추를 누를 손가락(ios/touch)
  const run = (what, how) => spawn('bash', [fileURLToPath(new URL('../ci/finger.sh', import.meta.url)), what], how)
  await new Promise((ok) => run('build', { stdio: 'inherit' }).on('exit', ok))
  finger = run('run', { stdio: 'ignore' })
}

try {
  await relaunch()
  const info = (await core('appInfo')).out
  check('다리가 답함', info?.bridge === 5 && info.native >= 1, JSON.stringify(info))
  check('폰 화면으로 앎', (await page.evaluate(() => window.Capacitor.getPlatform())) === 'ios')
  await walk(JOIN, (s) => s === 'MNA1')
  await page.getByTestId('MNA1-name').first().fill('A약')
  // 1시간 안쪽의 약이어야 바로 답할 수 있다: 지금부터 20~25분 뒤, 매일(밤 11시 40분 뒤에는 내일이 되어 이 시험이 안 맞는다)
  const soon = await page.evaluate(() => {
    const t = new Date(Math.ceil((Date.now() + 20 * 60_000) / 300_000) * 300_000)
    return {
      half: t.getHours() < 12 ? 'am' : 'pm',
      h: t.getHours() % 12 || 12,
      m: t.getMinutes(),
    }
  })
  await tap('MNA1-direct')
  await tap('MN321a-add-time')
  for (const id of [`TP1-오전 오후-${soon.half}`, `TP1-시-${soon.h}`, `TP1-분-${soon.m}`]) {
    await page.evaluate((x) => document.querySelector(`[data-testid="${x}"]`).click(), id)
    await wait(900) // 돌림판이 멈출 때까지
  }
  await shot('time')
  await tap('TP1-ok')
  await tap('MNA1-MN321a-ok')
  await tap('MNA1-done')
  await walk(MED, (s) => s === 'H1')
  await until(async () => (await words()).includes('오늘 약 0/1'))
  await shot('home')
  const doses = async () => (await core('doses')).out.doses
  const [dose] = await doses()
  const inMin = (Date.parse(dose?.plannedAt) - Date.now()) / 60_000
  check(
    '가입 뒤 홈에 오늘 약 하나',
    (await doses()).length === 1 && inMin > 10 && inMin < 30,
    `${Math.round(inMin)}분 뒤`,
  )
  const allowed = (await core('alarmStatus')).out
  check('알림과 알람을 허락받음', allowed?.notifications && allowed.exactAlarm, JSON.stringify(allowed))
  const first = (await core('nextAlarm')).out
  check('첫 약 알람이 걸림', first?.scheduled && first.at === dose.plannedAt, JSON.stringify(first))
  const sync = async () => (await core('syncNow')).out
  check('동의 전 기록은 폰에만', (await sync())?.held > 0)

  await button('동의하면 서버에')
  await tap('X7s-agree')
  await tap('X7-agree')
  const sent = await until(async () => {
    const r = await sync()
    return r?.ok && !r.held && r
  })
  check('동의하면 모두 서버로', !!sent, JSON.stringify(sent))

  for (let i = 0; i < 4 && (await at()) !== 'H1'; i++) {
    await tap(`${await at()}-back`)
    await wait(700)
  }
  await button('대화로 보기')
  await wait(1500)
  await shot('room')
  await button('먹었어요')
  await wait(600)
  if ((await words()).includes('아직 시간 전이에요')) await button('적을게요')
  await until(async () => (await doses())[0]?.status)
  await wait(1000)
  await shot('took')
  check('먹었어요가 적힘', (await doses())[0]?.status === 'taken')
  const then = (await core('nextAlarm')).out
  check('답하면 다음 약 알람으로', then?.scheduled && then.at > first.at, JSON.stringify(then))
  await sync()

  const before = {
    med: await rows('medication'),
    taken: (await rows('dose_occurrence')).find((r) => r.status === 'taken')?.taken_at,
  }
  // 진짜 앱처럼 켠 뒤 새 화면 묶음을 받아 두었다가(ci/bundle.py) 다음에 그 화면으로 켜진다
  if (phone) {
    const got = await until(async () => {
      const r = (await core('checkUpdate')).out
      return r?.pending === 7 && r
    })
    check('새 화면을 받아 둠', !!got, JSON.stringify(got))
  }
  await relaunch()
  check(
    '다시 열면 가입 없이 바로',
    (await until(async () => ['H1', 'C7', 'C1'].includes(await at()))) === true,
    await at(),
  )
  await wait(1500)
  await shot('again')
  if (phone) check('받은 새 화면으로 켜짐', (await until(async () => (await core('appInfo')).out?.web === 7)) === true)
  const after = {
    med: await rows('medication'),
    taken: (await rows('dose_occurrence')).find((r) => r.status === 'taken')?.taken_at,
  }
  check(
    '약과 답이 그대로',
    !!after.taken &&
      JSON.stringify(after.med.map((m) => [m.id, m.name])) === JSON.stringify(before.med.map((m) => [m.id, m.name])) &&
      after.taken === before.taken,
    JSON.stringify((await doses())[0]),
  )
  if (phone) {
    // 맥 없이는 못 보는 다리: 글자 읽기(Vision) · 사진 보관
    const jpeg = await page.evaluate(() => {
      const c = Object.assign(document.createElement('canvas'), {
        width: 1200,
        height: 500,
      })
      const g = c.getContext('2d')
      g.fillStyle = 'white'
      g.fillRect(0, 0, 1200, 500)
      g.fillStyle = 'black'
      g.font = '72px sans-serif'
      g.fillText('아침 저녁 식후 30분', 80, 180)
      g.fillText('1회 1정 3일분', 80, 340)
      return c.toDataURL('image/jpeg', 0.9).split(',')[1]
    })
    const read = await core('readImage', { jpeg })
    const text = JSON.stringify(read.out?.lines ?? read)
    check('약봉투 글자 읽기', /식후/.test(text) && /3일분/.test(text.replace(/\s/g, '')), text.slice(0, 300))
    const PHOTO = randomUUID()
    const kept = await core('photoKeep', { id: PHOTO, recordId: randomUUID(), jpeg }, 'DanaMedia')
    const list = await core('photos', {}, 'DanaMedia')
    const got = await core('photoGet', { id: PHOTO }, 'DanaMedia')
    check(
      '사진은 앱 안에 남음',
      list.out?.items?.length === 1 && got.out?.jpeg?.length > 1000,
      JSON.stringify([kept, list]),
    )
    await core('photoDelete', { id: PHOTO }, 'DanaMedia')
  }
  // 내일 약을 1분 뒤로 미뤄 울려 본다. 시뮬레이터의 울림은 진짜 아이폰과 달라 합격 · 실패로 치지 않고 적기만 한다
  if (phone) {
    const day = new Date(Date.parse(dose.plannedAt) + 86_400_000).toLocaleDateString('sv', { timeZone: 'Asia/Seoul' })
    const next = async () => (await core('doses', { date: day })).out.doses[0]
    const { id } = await next()
    await core('doseAnswer', { occurrenceId: id, answer: 'later', minutes: 1 })
    await wait(63_000)
    await shot('ring')
    await touch('press', { text: '먹었어요' })
    await wait(3000)
    await shot('rang')
    console.log('참고 · 울린 알람에서 먹었어요 ·', JSON.stringify(await next()))
  } else {
    const { alarms, notes } = (await core('rings')).out
    // 3일분에서 오늘은 답했으니 이틀 × (제시간 + 한 번 더)
    check('남은 날이 모두 걸리고 한 번 더도 있음', alarms.length === 4 && notes.length > 0, `알람 ${alarms.length} · 알림 ${notes.length}`)
    check('글에 약 이름이 없음', !JSON.stringify([alarms, notes]).includes('A약'), alarms[0]?.title)
  }
  if (process.env.SERVER_DB) {
    const q =
      "import sqlite3,sys;c=sqlite3.connect(sys.argv[1]);print(*[c.execute('select count(*) from '+t).fetchone()[0] for t in ('medication','dose_schedule','dose_occurrence')])"
    const n = execFileSync('python3', ['-c', q, process.env.SERVER_DB]).toString().trim()
    check(
      '서버에도 약 · 일정 · 답이 있음',
      n.split(' ').every((x) => +x > 0),
      n,
    )
  }
  const kit = { page, core, rows, check, until, at, words, shot, tap, relaunch, openLink }
  await family(kit)
  await club(kit)
} catch (e) {
  check('끝까지 감', false, e.message)
  await shot('fail').catch(() => undefined)
}
if (errors.length) console.log('화면 오류:', [...new Set(errors)].join(' / '))
finger?.kill()
await close()
process.exit(failed ? 1 : 0)
