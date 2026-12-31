// 앱 화면(WKWebView) 안에서 도는 쪽. driver.mjs가 맨 앞 <script>로 내려준다(시험용 묶음에만 들어감 — 배포하는 앱에는 없음)
;(() => {
  // 화면만 볼 때: 폰 다리(DanaCore)를 쓰지 않고 메모리 저장소로 도는 웹 모습으로 연다(Capacitor 공식 자리)
  if (!window.__BODY__) window.CapacitorCustomPlatform = { name: 'web', plugins: {} }
  const RealDate = Date
  let fixed = window.__NOW__
  const now = () => fixed ?? RealDate.now()
  window.Date = class extends RealDate {
    constructor(...a) {
      super(...(a.length ? a : [now()]))
    }
    static now() {
      return now()
    }
  }
  const norm = (s) => (s ?? '').replace(/\s+/g, ' ').trim()
  const seen = (e) => {
    if (getComputedStyle(e).display === 'contents') return [...e.children].some(seen)
    const r = e.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'
  }
  const text = (n) => {
    if (n.nodeType === 3) return n.data
    if (n.nodeType !== 1 || n.getAttribute('aria-hidden') === 'true') return ''
    const s = getComputedStyle(n)
    if (s.display === 'none' || s.visibility === 'hidden') return ''
    if (n.getAttribute('aria-label')) return n.getAttribute('aria-label')
    if (n.tagName === 'IMG') return n.alt
    const t = [...n.childNodes].map(text).join('')
    return s.display.startsWith('inline') && s.display !== 'inline-block' ? t : ` ${t} `
  }
  const nameOf = (e) => {
    const by = e.getAttribute('aria-labelledby')
    if (by)
      return norm(
        by
          .split(/\s+/)
          .map((i) => document.getElementById(i)?.textContent)
          .join(' '),
      )
    return norm(e.getAttribute('aria-label') || text(e) || e.title)
  }
  const hit = (s, want, exact, re) => {
    if (re) return new RegExp(re[0], re[1]).test(s)
    return exact ? s === norm(want) : s.toLowerCase().includes(norm(want).toLowerCase())
  }
  const ROLE = { button: 'button, [role=button], input[type=button], input[type=submit], summary', tab: '[role=tab]' }
  const steps = {
    css: (all, s) =>
      all.flatMap((r) => [...r.querySelectorAll(s.v)]).filter((e) => !s.has || hit(norm(e.textContent), s.has)),
    role: (all, s) =>
      all
        .flatMap((r) => [...r.querySelectorAll(ROLE[s.v] ?? `[role=${s.v}]`)])
        .filter((e) => !(s.v === 'button' && e.hasAttribute('role') && e.getAttribute('role') !== 'button'))
        .filter((e) => seen(e) && !e.closest('[aria-hidden=true], [inert]'))
        .filter((e) => (s.name === undefined && !s.re) || hit(nameOf(e), s.name, s.exact, s.re)),
    label: (all, s) =>
      all
        .flatMap((r) => [...r.querySelectorAll('input, textarea, select, button, [aria-label]')])
        .filter((e) =>
          hit(norm(e.getAttribute('aria-label') ?? [...(e.labels ?? [])].map((l) => l.textContent).join(' ')), s.v),
        ),
    text: (all, s) =>
      all
        .flatMap((r) => [...r.querySelectorAll('*')])
        .filter((e) => hit(norm(e.textContent), s.v) && ![...e.children].some((c) => hit(norm(c.textContent), s.v))),
    nth: (all, s) => all.slice(s.v < 0 ? all.length + s.v : s.v).slice(0, 1),
  }
  const find = (chain) => [...new Set(chain.reduce((all, s) => steps[s.k](all, s), [document]))]
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const one = async (chain, timeout, ok) => {
    const end = RealDate.now() + timeout
    for (;;) {
      const all = find(chain)
      if (all.length === 1 && ok(all[0])) return all[0]
      if (all.length > 1) throw new Error(`여러 개(${all.length}): ${JSON.stringify(chain)}`)
      if (RealDate.now() > end) throw new Error(`시간 초과(${all.length}개): ${JSON.stringify(chain)}`)
      await sleep(50)
    }
  }
  const press = (e, x, y) => {
    const o = {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: x,
      clientY: y,
      button: 0,
      pointerId: 1,
      isPrimary: true,
    }
    e.dispatchEvent(new PointerEvent('pointerdown', o))
    e.dispatchEvent(new MouseEvent('mousedown', o))
    e.closest('input:not([type=checkbox], [type=radio]), textarea, select')?.focus({ preventScroll: true })
    e.dispatchEvent(new PointerEvent('pointerup', o))
    e.dispatchEvent(new MouseEvent('mouseup', o))
    e.click()
  }
  const inView = (e) => {
    const r = e.getBoundingClientRect()
    if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth)
      e.scrollIntoView({ block: 'center', inline: 'center' })
  }
  window.__drive = {
    clock: (t) => (fixed = t),
    count: (c) => find(c).length,
    wait: async (c, t) => void (await one(c, t, seen)),
    click: async (c, t) => {
      const e = await one(c, t, (x) => seen(x) && !x.disabled)
      inView(e)
      const r = (getComputedStyle(e).display === 'contents' ? [...e.children].find(seen) : e).getBoundingClientRect()
      press(e, r.x + r.width / 2, r.y + r.height / 2)
    },
    fill: async (c, v, t) => {
      const e = await one(c, t, (x) => seen(x) && !x.disabled)
      e.focus()
      const proto = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement
      Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(e, v)
      e.dispatchEvent(new Event('input', { bubbles: true }))
      e.dispatchEvent(new Event('change', { bubbles: true }))
    },
    files: async (c, list, t) => {
      const e = await one(c, t, () => true)
      const box = new DataTransfer()
      for (const { name, type, b64 } of list)
        box.items.add(new File([Uint8Array.from(atob(b64), (x) => x.charCodeAt(0))], name, { type }))
      e.files = box.files
      e.dispatchEvent(new Event('input', { bubbles: true }))
      e.dispatchEvent(new Event('change', { bubbles: true }))
    },
    at: (x, y) => press(document.elementFromPoint(x, y) ?? document.body, x, y),
    key: (key) => {
      for (const t of ['keydown', 'keyup'])
        (document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent(t, { key, bubbles: true, cancelable: true }),
        )
    },
    view: async (c, t) => inView(await one(c, t, seen)),
    box: async (c, t) => {
      const { x, y, width, height } = (await one(c, t, seen)).getBoundingClientRect()
      return { x, y, width, height }
    },
    on: async (c, f, a, t) => f(await one(c, t, () => true), a),
    // 찍기 직전: 움직임을 끝까지 보내고 커서를 숨긴다. 폰 가장자리(상태줄 · 홈 막대)와 겹친 단추도 센다
    still: async () => {
      for (const a of document.getAnimations()) {
        try {
          a.effect?.getComputedTiming().endTime === Infinity ? a.cancel() : a.finish()
        } catch {
          a.cancel()
        }
      }
      document.documentElement.style.caretColor = 'transparent'
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const d = document.documentElement
      const p = document.createElement('div')
      p.style.cssText =
        'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)'
      document.body.append(p)
      const s = getComputedStyle(p)
      const out = {
        w: innerWidth,
        h: innerHeight,
        sw: d.scrollWidth,
        sh: d.scrollHeight,
        y: scrollY,
        top: s.paddingTop,
        bottom: s.paddingBottom,
        sch: screen.height,
      }
      p.remove()
      return out
    },
  }
  const HOST = 'http://localhost:8787'
  const doc = Math.random().toString(36).slice(2)
  const send = (o) => fetch(HOST + '/done', { method: 'POST', body: JSON.stringify({ doc, ...o }) })
  addEventListener('error', (e) => void send({ error: String(e.message) }))
  addEventListener('unhandledrejection', (e) => void send({ error: String(e.reason) }))
  const loop = async () => {
    for (;;) {
      let job = null
      try {
        job = await (await fetch(`${HOST}/next?doc=${doc}`)).json()
      } catch {
        await sleep(300)
      }
      if (!job?.id) continue
      try {
        const value = await new Function(`return (async () => (${job.code}))()`)()
        await send({ id: job.id, value })
      } catch (e) {
        await send({ id: job.id, fail: String(e?.message ?? e) })
      }
    }
  }
  if (document.readyState === 'complete') void loop()
  else addEventListener('load', () => void loop())
})()
