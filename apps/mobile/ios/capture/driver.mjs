// 아이폰 시뮬레이터 속 다나를 조종하는 작은 playwright 대역(IOS-SHL-01 화면 보기, 희성님 12/31 '무료로 화면부터 보기').
// 앱에 실린 화면이 page.js를 받아 이 서버에 할 일을 물어보고, 그림은 시뮬레이터가 찍는다(상태줄 · 홈 막대까지 나옴).
// tests/visual/capture.mjs가 쓰는 기능만 있다.
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename } from 'node:path'

const PAGE = readFileSync(new URL('./page.js', import.meta.url), 'utf8')
const SHOT = (process.env.SHOT_CMD ?? 'xcrun simctl io booted screenshot').split(' ')
const LOG = process.env.SHOT_LOG
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let now = null
const inits = []
const listeners = []
let doc = null // 지금 열린 문서
let poll = null // 할 일을 기다리는 응답
let job = null // 보내야 하거나 답을 기다리는 일
let docWait = null
let seq = 0

// 진짜 손가락(ios/touch의 XCUITest)에게 시킬 일. 다음 물음이 오면 앞의 일은 끝난 것이다
let finger = null
let todo = null
const offer = () => {
  if (!finger || !todo || todo.sent) return
  todo.sent = true
  finger.end(JSON.stringify(todo.job))
  finger = null
}
/** press: 아이폰이 띄운 창의 단추 누르기(text = 이름, |로 여럿) */
export const touch = (op, o = {}) =>
  new Promise((ok) => {
    todo = { job: { op, ...o }, ok }
    offer()
  })

const give = () => {
  if (!job || job.sent || !poll || job.doc !== doc) return
  job.sent = true
  poll.end(JSON.stringify({ id: job.id, code: job.code }))
  poll = null
}
createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost')
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Cache-Control', 'no-store')
  if (url.pathname === '/page.js') {
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
    return res.end(
      `window.__NOW__ = ${now}; window.__BODY__ = ${!!process.env.BODY};\n${PAGE}\n${inits.map((f) => `;(${f})()`).join('\n')}`,
    )
  }
  if (url.pathname === '/next') {
    const d = url.searchParams.get('doc')
    if (d !== doc) {
      doc = d
      poll = null
      // 화면이 새로 열리면 앞 화면에 시킨 일은 끝난 것으로 본다
      if (job) job.sent ? job.ok() : (job.doc = d)
      docWait?.()
    }
    poll = res
    setTimeout(() => {
      if (poll === res) {
        poll = null
        res.end('{}')
      }
    }, 20_000)
    return give()
  }
  if (url.pathname === '/touch') {
    if (todo?.sent) {
      const { ok } = todo
      todo = null
      ok()
    }
    finger = res
    setTimeout(() => finger === res && ((finger = null), res.end('{}')), 20_000)
    return offer()
  }
  if (url.pathname === '/done') {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      res.end('{}')
      const r = JSON.parse(body)
      if (r.error) return listeners.forEach((f) => f(r.error))
      if (!job || r.id !== job.id) return
      if (r.fail) console.error('실패:', job.code.slice(0, 140), '→', r.fail)
      if (r.fail) job.no(new Error(r.fail))
      else job.ok(r.value)
    })
    return
  }
  // 서버 주소도 이리로 돌려 두었다(실제 서버에는 아무것도 가지 않게): 연결을 끊는다
  req.socket.destroy()
})
  .listen(8787)
  .unref()

const run = (code, limit = 30_000) =>
  new Promise((ok, no) => {
    const end = (f) => (v) => {
      clearTimeout(t)
      job = null
      f(v)
    }
    const t = setTimeout(() => job?.no(new Error(`화면이 답하지 않아요: ${code.slice(0, 80)}`)), limit)
    job = { id: ++seq, code, doc, ok: end(ok), no: end(no) }
    give()
  })
const drive = (fn, ...args) => run(`__drive.${fn}(${args.map((a) => JSON.stringify(a)).join(', ')})`)
const newDoc = (limit) =>
  new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error('앱 화면이 열리지 않아요')), limit)
    docWait = () => {
      clearTimeout(t)
      docWait = null
      ok()
    }
  })

const named = ({ name, exact } = {}) => (name instanceof RegExp ? { re: [name.source, name.flags] } : { name, exact })
const finders = (chain, make) => ({
  getByRole: (v, o) => make([...chain, { k: 'role', v, ...named(o) }]),
  getByTestId: (v) => make([...chain, { k: 'css', v: `[data-testid="${v}"]` }]),
  getByLabel: (v) => make([...chain, { k: 'label', v }]),
  getByText: (v) => make([...chain, { k: 'text', v }]),
  locator: (v, o) => make([...chain, { k: 'css', v, has: o?.hasText }]),
})
const locator = (c) => ({
  ...finders(c, locator),
  first: () => locator([...c, { k: 'nth', v: 0 }]),
  last: () => locator([...c, { k: 'nth', v: -1 }]),
  nth: (v) => locator([...c, { k: 'nth', v }]),
  count: () => drive('count', c),
  click: (o) => drive('click', c, o?.timeout ?? 5000),
  fill: (v, o) => drive('fill', c, v, o?.timeout ?? 5000),
  setInputFiles: (f) => {
    const list = [f].flat().map((x) => ({
      name: x.name,
      type: x.mimeType,
      b64: x.buffer.toString('base64'),
    }))
    return drive('files', c, list, 5000)
  },
  waitFor: (o) => drive('wait', c, o?.timeout ?? 5000),
  scrollIntoViewIfNeeded: () => drive('view', c, 5000),
  boundingBox: () => drive('box', c, 5000),
  evaluate: (f, a) => run(`__drive.on(${JSON.stringify(c)}, ${f}, ${JSON.stringify(a)}, 5000)`),
})

export const page = {
  ...finders([], locator),
  clock: {
    setFixedTime: async (d) => {
      now = Number(d)
      if (doc) await drive('clock', now)
    },
  },
  addInitScript: async (f) => void inits.push(f),
  on: (what, f) => what === 'pageerror' && listeners.push(f),
  // 첫 화면은 앱이 스스로 연다. 다음부터는 같은 앱 안에서 주소만 바꿔 새로 연다
  goto: async (to) => {
    const { pathname, search } = new URL(to)
    const wait = newDoc(180_000)
    if (doc)
      void run(`setTimeout(() => location.replace(${JSON.stringify(pathname + search)}), 0)`).catch(() => undefined)
    else if (process.env.APP_START) {
      // 앱이 켜지고도 가끔 도구를 못 만난다(12/31 실행) — 40초마다 다시 켠다
      const start = () => execFileSync('sh', ['-c', process.env.APP_START], { stdio: 'inherit' })
      start()
      const again = setInterval(() => {
        console.log('앱을 다시 켭니다')
        start()
      }, 40_000)
      await wait.finally(() => clearInterval(again))
    }
    await wait
  },
  evaluate: (f, a) => run(`(${f})(${JSON.stringify(a)})`),
  waitForTimeout: sleep,
  waitForFunction: async (f, a, o) => {
    const end = Date.now() + (o?.timeout ?? 30_000)
    while (!(await page.evaluate(f, a))) {
      if (Date.now() > end) throw new Error('시간 초과: waitForFunction')
      await sleep(100)
    }
  },
  mouse: { click: (x, y) => drive('at', x, y) },
  keyboard: { press: (k) => drive('key', k) },
  screenshot: async ({ path }) => {
    const size = await drive('still')
    await sleep(150)
    execFileSync(SHOT[0], [...SHOT.slice(1), path], { stdio: 'ignore' })
    if (LOG) appendFileSync(LOG, JSON.stringify({ id: basename(path, '.png'), ...size }) + '\n')
  },
}
const sim = (...a) => execFileSync('xcrun', ['simctl', ...a], { stdio: 'inherit' })
/** 앱을 켠다(켜져 있으면 껐다 켠다). APP_START가 앱을 끄고 다시 켜는 명령일 때. token: 꺼진 앱을 초대 링크로 켠다 */
export async function relaunch(token = null) {
  if (!doc) return page.goto('http://localhost/')
  const wait = newDoc(120_000)
  if (token) {
    sim('terminate', 'booted', APP)
    await openLink(token)
  } else execFileSync('sh', ['-c', process.env.APP_START], { stdio: 'inherit' })
  await wait
}
const APP = 'com.yoonmaru.dana'
/** 초대 링크를 누른다. '다나에서 열까요?'는 아이폰이 묻는 창이라 미리 허락해 둔다 */
export async function openLink(token) {
  const ask = 'com.apple.launchservices.schemeapproval'
  const from = 'com.apple.CoreSimulator.CoreSimulatorBridge-->dana'
  sim('spawn', 'booted', 'defaults', 'write', ask, from, APP)
  sim('openurl', 'booted', `dana://i/${token}`)
}
export const close = async () => undefined
export const chromium = {
  launch: async () => ({
    newContext: async () => ({ newPage: async () => page }),
    close: async () => undefined,
  }),
}
