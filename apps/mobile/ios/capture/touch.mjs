// 아이폰에서 손으로 다루는 차이 보기(계획서 3.5): 자판 · 입력칸 확대 · 길게 누르기 · 날짜 칸 · 시각 휠 · 밀기 · 위아래 여백.
// 고치지 않고 그림과 숫자만 남긴다(touch.jsonl). 손가락은 ios/touch의 XCUITest가 움직인다.
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { page, touch } from './driver.mjs'

const OUT = process.env.VISUAL_OUT
const LOG = process.env.TOUCH_LOG
mkdirSync(OUT, { recursive: true })
const wait = (ms) => page.waitForTimeout(ms)
const click = (name, exact = false) => page.getByRole('button', { name, exact }).first().click()
const tid = (id) => page.getByTestId(id).first().click()
const note = (id, o) => {
  const line = JSON.stringify({ id, ...o })
  console.log(line)
  appendFileSync(LOG, line + '\n')
}
/** 지금 보이는 모습의 숫자: 확대 · 밀림 · 칸과 머리 줄과 아래 줄의 자리(보이는 영역 기준) */
const look = () =>
  page.evaluate(() => {
    const v = window.visualViewport
    const r = (e) => {
      if (!e) return null
      const b = e.getBoundingClientRect()
      return [Math.round(b.top - v.offsetTop), Math.round(b.bottom - v.offsetTop)]
    }
    const a = document.activeElement
    return {
      scale: +v.scale.toFixed(3),
      left: Math.round(v.offsetLeft),
      top: Math.round(v.offsetTop),
      h: Math.round(v.height),
      inner: window.innerHeight,
      y: Math.round(window.scrollY),
      field: a?.matches('input, textarea') ? r(a) : null,
      font: a?.matches('input, textarea') ? getComputedStyle(a).fontSize : null,
      head: r(document.querySelector('.screen .top, .top, .cm-top, header')),
      next: r(document.querySelector('.next, .room-foot, .cm-foot, .cm-composer')),
      picked: String(getSelection()),
    }
  })
let dy = 0
/** 글자칸처럼 화면 속 자리 → 폰 화면 자리 */
const spot = async (css, n = 0) => {
  const [x, y] = await page.evaluate(
    ([c, i]) => {
      const e = document.querySelectorAll(c)[i]
      if (!e) throw new Error('없음 ' + c)
      const b = e.getBoundingClientRect()
      if (b.bottom > innerHeight - 40 || b.top < 60) e.scrollIntoView({ block: 'center' })
      const q = e.getBoundingClientRect()
      return [q.x + q.width / 2, q.y + q.height / 2]
    },
    [css, n],
  )
  return { x, y: y + dy }
}
const shot = (id) => page.screenshot({ path: join(OUT, `${id}.png`) })
const part = async (id, f) => {
  try {
    await f()
  } catch (e) {
    note(id, { fail: String(e.message ?? e).split('\n')[0] })
    await shot(`fail-${id}`).catch(() => undefined)
  }
}
/** 칸을 눌러 자판을 올리고, 찍고, 내린 뒤 다시 찍는다 */
const keyboard = async (id, css, n) => {
  const before = await look()
  await touch('tap', await spot(css, n))
  await wait(1500)
  note(id, { step: '자판 올림', before, ...(await look()) })
  await shot(`${id}-1`)
  await page.evaluate(() => document.activeElement?.blur())
  await wait(1200)
  note(id, { step: '자판 내림', ...(await look()) })
  await shot(`${id}-2`)
}
const fresh = async (q = '') => {
  await page.goto('http://localhost/?demo' + q)
  await wait(500)
}
const toO03 = async () => {
  await click('시작하기')
  await click('다음')
  await click('다음')
}
const patient = async (q = '') => {
  await fresh(q)
  await toO03()
  await click('환자예요')
  await click('다음')
  await click('다음')
  await tid('OP2-chip-female')
  await click('다음')
  for (const id of ['OP7-unknown', 'MN1-later', 'OP5a-alone']) await tid(id)
  await click('시작하기')
  await wait(600)
}

await page.clock.setFixedTime(new Date('2026-12-07T09:30:00+09:00'))
await page.goto('http://localhost/')
// 화면 속 자리와 폰 화면 자리의 차이를 한 번 눌러 잰다
await page.evaluate(() => addEventListener('pointerdown', (e) => (window.__at = [e.clientX, e.clientY]), true))
await touch('tap', { x: 180, y: 130 })
await wait(300)
const at = await page.evaluate(() => window.__at ?? null)
dy = at ? 130 - at[1] : 0
note('자리', {
  at,
  dy,
  ...(await look()),
  screen: await page.evaluate(() => [screen.width, screen.height, navigator.languages.join()]),
})

await part('이름', async () => {
  await fresh()
  await toO03()
  await click('환자예요')
  await click('다음')
  await shot('이름-0')
  await keyboard('이름', 'input[aria-label="부르는 이름"], input.field')
})
await part('번호', async () => {
  await fresh()
  await toO03()
  await click('초대를 받았어요')
  await wait(300)
  await keyboard('번호', 'input[aria-label="초대 코드"]')
})
await part('대화방', async () => {
  await patient()
  await tid('tab-C7')
  await page.locator('.room-list button').first().click()
  await wait(500)
  await shot('대화방-0')
  await keyboard('대화방', 'input[aria-label="메시지 적기"]')
})
await part('홈밀기', async () => {
  if (!(await page.getByTestId('tab-C7').count())) await click('뒤로')
  await click('홈', true)
  await wait(400)
  const day = () => page.evaluate(() => document.querySelector('[data-testid="H1-daybar"]')?.innerText)
  const y = 420
  const a = await day()
  await touch('drag', { x: 120, y, toX: 320, toY: y })
  await wait(500)
  const b = await day()
  await shot('홈밀기')
  await touch('drag', { x: 320, y, toX: 120, toY: y })
  await wait(500)
  const c = await day()
  await touch('drag', { x: 1, y, toX: 260, toY: y })
  await wait(700)
  note('홈밀기', {
    처음: a,
    '오른쪽으로 밈': b,
    '왼쪽으로 밈': c,
    '왼쪽 끝에서 밈': await day(),
  })
})
await part('끝밀기', async () => {
  // 왼쪽 끝 밀기: 창 → '‹' → (홈이면) 어제
  const edge = async () => {
    await touch('drag', { x: 1, y: 420, toX: 260, toY: 420 })
    await wait(700)
    return page.evaluate(() => ({
      화면: [...document.querySelectorAll('[data-testid^="screen-"]')].map((e) => e.dataset.testid).join(),
      창: Boolean(document.querySelector('.sheet')),
    }))
  }
  await patient()
  await click('더보기', true)
  await click('화면')
  await wait(400)
  await shot('화면과잠금')
  await tid('X6-reset')
  await wait(400)
  const sheet = await edge()
  await shot('끝밀기-창')
  const back = await edge()
  await shot('끝밀기-뒤로')
  note('끝밀기', { '창이 열린 채': sheet, '창이 닫힌 뒤': back })
})
await part('한장', async () => {
  await patient()
  await click('더보기', true)
  await click('진료')
  await click('보여 줄 한 장')
  await wait(800)
  await page.getByTestId('X9-pdf').first().scrollIntoViewIfNeeded()
  await shot('한장-0')
  await page.evaluate(() => {
    const open = navigator.share.bind(navigator)
    navigator.share = (d) => ((window.__shared = d.files[0].size), open(d))
  })
  await touch('tap', await spot('[data-testid="X9-pdf"]'))
  const from = Date.now()
  while (Date.now() - from < 30_000 && !(await page.evaluate(() => window.__shared))) await wait(300)
  const took = Date.now() - from
  await wait(2500)
  await shot('한장-1')
  note('한장', {
    걸린ms: took,
    크기: await page.evaluate(() => window.__shared ?? 0),
    말: await page.evaluate(() => [...document.querySelectorAll('[role=status]')].map((e) => e.innerText)),
  })
  // 공유 창 닫기
  await touch('tap', { x: 200, y: 90 })
  await wait(800)
})
await part('어르신', async () => {
  await page.evaluate(() => localStorage.setItem('dana.switches', '{"elder_ui":true}'))
  await fresh()
  for (const id of ['O00-next', 'O01-next', 'O02-next', 'O03-patient', 'O03-next', 'OP1s-next']) await tid(id)
  await page.getByTestId('OP2-year').fill('1948')
  await tid('OP2-chip-female')
  await tid('OP2-next')
  await wait(400)
  await shot('어르신-글자')
  for (const id of ['E0-start', 'OP7-unknown', 'MN1-later', 'OP5a-alone', 'O10-next']) await tid(id)
  await wait(600)
  await shot('어르신-홈')
  await page.evaluate(() => localStorage.clear())
})
await part('목록당기기', async () => {
  await tid('tab-C7')
  await wait(300)
  await page.evaluate(() => {
    window.__pulls = 0
    new MutationObserver((l) => {
      for (const m of l) for (const n of m.addedNodes) if (/새로 받는 중/.test(n.textContent ?? '')) window.__pulls++
    }).observe(document.body, { childList: true, subtree: true })
  })
  const p = await spot('.room-list button')
  await touch('drag', { ...p, toX: p.x, toY: p.y + 260 })
  await wait(1500)
  note('목록당기기', {
    번: await page.evaluate(() => window.__pulls),
    ...(await look()),
  })
  await shot('목록당기기')
})
await part('날짜칸', async () => {
  await click('더보기', true)
  await click('진료')
  await click('+ 진료 일정 더하기')
  await wait(400)
  await shot('날짜칸-0')
  await touch('tap', await spot('input[aria-label="날짜"]'))
  await wait(1500)
  await shot('날짜칸-1')
  note('날짜칸', await look())
  await touch('tap', { x: 200, y: 90 })
  await wait(800)
})
await part('시각휠', async () => {
  await page.evaluate(() => document.activeElement?.blur())
  await tid('X8-time')
  await wait(500)
  const state = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.col[role=group]')].map((c) => {
        const h = c.querySelector('.row').getBoundingClientRect().height
        return {
          name: c.getAttribute('aria-label'),
          now: c.querySelector('[aria-current]')?.textContent,
          off: +((c.scrollTop / h) % 1).toFixed(3),
        }
      }),
    )
  const a = await state()
  const p = await spot('.col[role=group]', a.length > 2 ? 1 : 0)
  await touch('drag', { ...p, toX: p.x, toY: p.y - 60, hold: 0.1 })
  await wait(1500)
  const b = await state()
  await shot('시각휠')
  note('시각휠', { 전: a, 뒤: b })
})
await part('작은글자', async () => {
  await patient()
  await click('약', true)
  await tid('M6-add')
  await tid('MN1-manual')
  await wait(400)
  await keyboard('약이름-보통', '[data-testid="MNA1-name"]')
  await page.evaluate(() => {
    document.documentElement.dataset.size = 'small'
  })
  await wait(300)
  await keyboard('약이름-작게', '[data-testid="MNA1-name"]')
})
await part('모임', async () => {
  await page.evaluate(() => localStorage.setItem('dana.switches', '{"community":true,"cond_pick":true}'))
  await patient('&cm=joined,patient')
  await tid('tab-C7')
  await wait(500)
  await shot('모임-0')
  await page.locator('.cm-row').first().click()
  await wait(800)
  await shot('모임-방')
  // 길게 누르기: 글자 고르기가 먼저 뜨나, 다나의 창이 뜨나
  await touch('hold', {
    ...(await spot('.cm-talk:not(.mine) .bubble')),
    hold: 1.2,
  })
  await wait(800)
  note('모임길게', {
    dialog: await page.evaluate(() => document.querySelector('.sheet, [role=dialog]')?.innerText?.slice(0, 80) ?? null),
    ...(await look()),
  })
  await shot('모임길게')
})
await part('모임말쓰기', async () => {
  await patient('&cm=joined,patient')
  await tid('tab-C7')
  await wait(500)
  await page.locator('.cm-row').first().click()
  await wait(800)
  await keyboard('모임말쓰기', '.cm-input textarea')
})
await part('기간밀기', async () => {
  await patient()
  await click('더보기', true)
  await click('지난 기록')
  await click('일별')
  await wait(400)
  const range = () => page.evaluate(() => document.body.innerText.match(/\d+월 \d+일 ?~ ?[\d월일 ]+/)?.[0])
  const a = await range()
  await touch('drag', { x: 120, y: 330, toX: 300, toY: 330 })
  await wait(600)
  note('기간밀기', { 처음: a, '오른쪽으로 밈': await range() })
  await shot('기간밀기')
})
await part('사진고르기', async () => {
  await patient()
  await click('더보기', true)
  await click('도움·문의')
  await click('오류 신고')
  await wait(400)
  await shot('사진고르기-0')
  const i = await page.evaluate(() => {
    const l = [...document.querySelectorAll('label.photo-pick')].find((b) => /사진/.test(b.innerText))
    l?.setAttribute('data-pick', '1')
    return Boolean(l)
  })
  if (!i) throw new Error('사진 칸 없음')
  await touch('tap', await spot('[data-pick]'))
  await wait(1500)
  await shot('사진고르기-1')
  note('사진고르기', await look())
})
void touch('end')
await wait(1500)
process.exit(0)
