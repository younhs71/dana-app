// 시험 세션 전용: 윈도 에뮬레이터 앱(WebView)에 개발 도구(CDP)로 붙어 JS를 돌린다.
// 화면 시계(window.__danaNow)·화면 글 읽기·이름표(data-testid) 누르기. 입력: scripts/qa/cdp.json
import fs from 'node:fs'
const [, , hostsArg, mapArg] = process.argv           // hosts: "127.0.0.1,172.x"  map: "5570=9270,5572=9272"
const hosts = hostsArg.split(',').filter(Boolean)
const ports = Object.fromEntries(mapArg.split(',').filter(Boolean).map(s => s.split('=')))
const steps = JSON.parse(fs.readFileSync(new URL('./cdp.json', import.meta.url)))
const sleep = ms => new Promise(r => setTimeout(r, ms))
const conns = {}
async function connect(dev) {
  if (conns[dev]) return conns[dev]
  const port = ports[dev]; if (!port) throw new Error(`${dev}: 개발 도구 포트 없음(앱이 안 켜졌거나 디버깅 꺼짐)`)
  let list, host
  for (const h of hosts) { try { list = await (await fetch(`http://${h}:${port}/json`, { signal: AbortSignal.timeout(4000) })).json(); host = h; break } catch {} }
  if (!list) throw new Error(`${dev}: ${port} 연결 안 됨(${hosts})`)
  const pg = list.find(p => p.type === 'page') || list[0]
  const ws = new WebSocket(pg.webSocketDebuggerUrl.replace(/ws:\/\/[^/]+/, `ws://${host}:${port}`))
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no })
  let id = 0; const wait = {}
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && wait[m.id]) { wait[m.id](m); delete wait[m.id] } }
  const send = (method, params) => new Promise(r => { const i = ++id; wait[i] = r; ws.send(JSON.stringify({ id: i, method, params })) })
  return (conns[dev] = { send, ws, url: pg.url })
}
const helpers = `
  window.__q = s => document.querySelector('[data-testid="'+s+'"]');
  window.__tap = s => { const e = __q(s) || [...document.querySelectorAll('button,a,[role=button]')].find(b => b.innerText.trim() === s); if (!e) return 'NOT FOUND: ' + s; e.click(); return 'tapped ' + s };
  window.__text = () => document.body.innerText.replace(/\\n{2,}/g, '\\n').slice(0, 2500);
  window.__ids = () => [...document.querySelectorAll('[data-testid]')].map(e => e.dataset.testid + (e.disabled ? '(off)' : '')).join(' ');
  window.__type = (s, v) => { const e = __q(s); if (!e) return 'NOT FOUND ' + s; const set = Object.getOwnPropertyDescriptor(e.__proto__, 'value').set; set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); return 'typed ' + s };
  'ok'`
for (const st of steps) {
  if (st.wait) { await sleep(st.wait); continue }
  try {
    const c = await connect(st.dev)
    if (!c.h) { await c.send('Runtime.evaluate', { expression: helpers }); c.h = 1 }
    const r = await c.send('Runtime.evaluate', { expression: st.js, awaitPromise: true, returnByValue: true })
    const v = r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description ?? JSON.stringify(r.result)
    console.log(`--- [${st.dev}] ${st.note || st.js.slice(0, 80)}\n${typeof v === 'string' ? v : JSON.stringify(v)}`)
  } catch (e) { console.log(`--- [${st.dev}] 실패: ${e.message}`) }
  if (st.after) await sleep(st.after)
}
for (const c of Object.values(conns)) c.ws.close()
