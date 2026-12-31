// 맥 없이 보는 아이폰 본체: 진짜 화면 묶음(크로미움) + 진짜 폰 규칙(DanaKit의 DanaDesk) + 시험 서버.
// 아이폰에만 있는 것(키체인 · 카메라 · 공유 창 · Vision)은 없다. 그것은 driver.mjs로 시뮬레이터에서 본다.
//   DESK_WEB=화면 묶음 폴더  DESK_PHONE=폰 폴더  DESK_SERVER=시험 서버 주소
import { spawn } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, normalize } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(new URL('../../web/package.json', import.meta.url))('playwright')
const { DESK_WEB, DESK_PHONE, DESK_SERVER } = process.env
if (!DESK_WEB || !DESK_PHONE || !DESK_SERVER) throw new Error('DESK_WEB · DESK_PHONE · DESK_SERVER가 필요해요')
const at = (path) => fileURLToPath(new URL(path, import.meta.url))
const TYPE = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
}
createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname))
  const file = join(DESK_WEB, path === '/' ? 'index.html' : path)
  if (!existsSync(file)) return res.writeHead(404).end()
  res.setHeader('Content-Type', TYPE[extname(file)] ?? 'application/octet-stream')
  createReadStream(file).pipe(res)
})
  .listen(4199)
  .unref()

let phone
const waiting = new Map()
let seq = 0
const start = () =>
  new Promise((ok) => {
    phone = spawn(
      at('../DanaKit/.build/debug/DanaDesk'),
      [DESK_PHONE, DESK_SERVER, at('../../android/app/src/main/assets/db')],
      {
        stdio: ['pipe', 'pipe', 'inherit'],
      },
    )
    createInterface({ input: phone.stdout }).on('line', (line) => {
      const got = JSON.parse(line)
      if (got.names) return ok(got.names)
      waiting.get(got.id)?.(got)
      waiting.delete(got.id)
    })
  })
const ask = (name, args) =>
  new Promise((ok) => {
    waiting.set(++seq, ok)
    phone.stdin.write(JSON.stringify({ id: seq, name, args: args ?? {} }) + '\n')
  })

const browser = await chromium.launch()
const context = await browser.newContext({
  viewport: { width: 402, height: 874 },
  locale: 'ko-KR',
  timezoneId: 'Asia/Seoul',
})
export const page = await context.newPage()
const names = await start()
await page.exposeFunction('__phone', ask)
let link = null // 누른 초대 링크. 앱처럼 한 번만 준다
await page.exposeFunction('__link', () => {
  const token = link
  link = null
  return { token }
})
await page.addInitScript((names) => {
  window.webkit = { messageHandlers: { bridge: { postMessage() {} } } }
  const has = 'wipe lock share local shareText pdf update updateState lostGuard released twoStep readImage'.split(' ')
  const info = {
    native: 1,
    web: 0,
    bridge: 5,
    ...Object.fromEntries(has.map((k) => [k, true])),
  }
  const DanaCore = {
    appInfo: async () => info,
    webReady: async () => undefined,
    pendingLink: () => window.__link(),
    lockAlarm: async () => ({ occurrenceId: null }),
    alarmStatus: async () => ({ notifications: false, exactAlarm: false }),
    requestAlarmPermission: async () => undefined,
  }
  // 아이폰 앱이 화면에 심어 주는 것과 같은 자리(Capacitor JSExport)
  const methods = [...Object.keys(DanaCore), ...names].map((name) => ({
    name,
    rtype: 'promise',
  }))
  window.Capacitor = {
    PluginHeaders: [{ name: 'DanaCore', methods }],
    nativePromise: async (_, name, args) => {
      if (DanaCore[name]) return DanaCore[name]()
      const got = await window.__phone(name, args)
      if ('fail' in got) throw new Error(got.fail)
      return got.out
    },
  }
}, names)

/** 앱을 켠다(켜져 있으면 껐다 켠다). token: 꺼진 앱을 초대 링크로 켠다 */
export async function relaunch(token = null) {
  link = token
  if (page.url() !== 'about:blank') {
    phone.kill()
    await start()
  }
  await page.goto('http://localhost:4199/')
}
/** 켜진 앱에서 초대 링크를 누른다 */
export const openLink = (token) => {
  link = token
  return page.evaluate(() => void window.dispatchEvent(new Event('danaLink')))
}
export const close = async () => {
  phone.kill()
  await browser.close()
}
