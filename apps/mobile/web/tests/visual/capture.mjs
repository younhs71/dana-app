// CI-02 기준 그림 체계 · CI-01 ④ 화면 캡처 비교 (개발계획서 v4.0 B0, 개발지시문 v4.0 D-5 ④ · D-6)
//
// 빌드한 화면(메모리 저장소)을 390×844로 열어 화면 ID마다 캡처한다.
// 시험 데이터 고정: 시각 2026-12-07(월) 09:30 서울, 이름 '하늘이', 약 A약~F약, 글꼴 다 읽은 뒤, 찍을 때 움직임 멈춤.
//
// 쓰는 법: npx vite build && (npx vite preview --port 4173 &) && node tests/visual/capture.mjs
//   VISUAL_OUT   캡처를 둘 곳(기본 tests/visual/out — 커밋하지 않음)
//   VISUAL_URL   화면 주소(기본 http://localhost:4173/)
//   VISUAL_SIZE  화면 크기 WxH(기본 390x844). 다른 크기(예: 360x780 · 344x700)는 옆으로 넘치는 화면이 있으면 실패하고,
//                기준 그림은 tests/visual/baseline-WxH 에서 찾는다(없으면 '기준 없음', 희성님 승인 뒤 더함)
// 비교는 compare.mjs가 한다(기준 그림 tests/visual/baseline/{화면ID}.png).
// 화면 길은 묶음마다 B4 최신(v4.3) 화면 ID로 더한다. B2: 인트로 갈래 · 새 폰(O03a · X7t). B3: 새 약 등록 MN(인트로 직접 입력 길).
// B5: 아이 폰 K 화면은 맨 끝에서 이 폰의 사람을 하늘이로 바꿔(?demo의 __danaDemo.app.setMe) 찍는다.
// 주소 ?demo: 초대 코드 · 옮기기 번호를 고정값으로(서버 없음), &link=… 은 받은 초대 링크(OGL)
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'

const URL = process.env.VISUAL_URL ?? 'http://localhost:4173/'
const OUT = process.env.VISUAL_OUT ?? 'tests/visual/out'
const [VW, VH] = (process.env.VISUAL_SIZE ?? '390x844').split('x').map(Number)
const FIXED_NOW = '2026-12-07T09:30:00+09:00'
const MEDS = ['A약', 'B약', 'C약', 'D약', 'E약', 'F약']
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch()
const context = await browser.newContext({
  viewport: { width: VW, height: VH },
  deviceScaleFactor: 1,
  locale: 'ko-KR',
  timezoneId: 'Asia/Seoul',
})
const page = await context.newPage()
await page.clock.setFixedTime(new Date(FIXED_NOW))
// MN31o(오래된 봉투): 폰 글자 읽기만 시험 값으로 답한다(받은 날 6일 전 · 3일분). 다른 폰 기능은 웹 그대로 없음
await page.addInitScript(() => {
  const lines = [
    '조제일자 2026.12.01',
    '약품명 1회 투약량 1일 횟수 총 투약일수',
    'B약정 1 2 3 아침,저녁 식후',
    'C약정 1 2 3 아침,저녁 식후',
  ].map((text) => ({ text }))
  window.Capacitor = {
    ...window.Capacitor,
    PluginHeaders: [{ name: 'DanaCore', methods: [{ name: 'readPhoto', rtype: 'promise' }] }],
    nativePromise: async () => ({ cancelled: false, lines }),
  }
})
// 공지 한 줄(H1b · C7b)은 그 두 장에서만 켠다: 견본 공지의 줄을 닫아 둔 채 찍는다
const DEMO_LINES = JSON.stringify(['demo-maint', 'demo-policy'])
await page.addInitScript((v) => {
  if (localStorage.getItem('dana.notice.closed') === null) localStorage.setItem('dana.notice.closed', v)
}, DEMO_LINES)
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(URL)

const shots = []
const missed = []
const overflowed = []
const click = async (name, exact = false) => {
  await page.getByRole('button', { name, exact }).first().click({ timeout: 5000 })
  await page.waitForTimeout(200)
}
/** 화면 하나 캡처: 글꼴을 다 읽고, 깜빡이는 글자 커서를 숨기고 찍는다 */
// 아래 '대화' 탭 — 안 읽은 배지가 붙으면 이름이 바뀌고, 더보기의 '대화 보관' 줄과 헷갈려 test id로 누른다
const talk = async () => {
  await page.getByTestId('tab-C7').click({ timeout: 5000 })
  await page.waitForTimeout(150)
}
const shot = async (id) => {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(150)
  // 옆으로 넘침(최소 폭 300 규칙, 가이드 v2.2 11-7): 화면 폭보다 내용이 넓으면 기록
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  if (over > 0) {
    const who = await page.evaluate(() => {
      const el = [...document.querySelectorAll('body *')].find(
        (e) => e.getBoundingClientRect().right > window.innerWidth + 1,
      )
      return el
        ? `${el.tagName.toLowerCase()}.${el.getAttribute('class') ?? ''}<${el.parentElement?.getAttribute('class') ?? ''}`
        : '?'
    })
    overflowed.push(`${id}(+${over}px ${who})`)
  }
  // OP7 병 이름 칩은 기준 그림에 실제 병명이 남지 않게 [병 이름 n]으로 바꿔 찍는다(문서 · 화면 예시 규칙)
  if (id === 'OP7')
    await page.evaluate(() => {
      let n = 0
      for (const b of document.querySelectorAll('button'))
        if (
          b.closest('[class*=grid], [class*=chip], [class*=Chip]') ||
          /질환|당뇨|비염|천식|뇌전|고혈|결핍|아토피|ADHD/.test(b.textContent)
        )
          if (/[가-힣A-Z]/.test(b.textContent)) b.textContent = `[병 이름 ${++n}]`
      for (const i of document.querySelectorAll('input')) if (i.value) i.value = '[병 이름 1]'
    })
  await page.screenshot({ path: join(OUT, `${id}.png`), caret: 'hide', animations: 'disabled' })
  shots.push(id)
}
/** 새 앱 · 새 화면 안내(명세 v4.87)를 켠 채 한 장 찍고 끈다. which: 'app' | 'web' */
const withUpdate = async (which, id, before) => {
  const set = (w) => page.evaluate((x) => window.__danaDemo.update(x), w)
  await set(which)
  if (before) await before()
  await page.waitForTimeout(150)
  await shot(id)
  await set(null)
}
/** 한 갈래가 실패해도 다음 갈래는 찍는다(실패한 화면 ID는 끝에 알림) */
const branch = async (ids, fn) => {
  try {
    await fn()
  } catch (e) {
    if (process.env.VISUAL_DEBUG) await page.screenshot({ path: join(OUT, `fail-${ids}.png`) })
    missed.push(`${ids} — ${String(e.message ?? e).split('\n')[0]}`)
  }
}

// ── 인트로 갈래(B2) — 한 갈래마다 새로 연다(메모리 저장소라 새로 열면 처음부터) ─────
const fresh = async (q = '') => {
  await page.goto(URL + '?demo' + q)
  await page.waitForTimeout(300)
}
const toO03 = async () => {
  await click('시작하기')
  await click('다음')
  await click('다음')
}
await branch('O00r · O00rs', async () => {
  // 까닭은 서버가 DEV0003과 함께 알려 준 것(WDR-1). 날짜는 고정
  await page.evaluate(() =>
    localStorage.setItem(
      'dana.revoked',
      '{"reason":"account","at":"2026-12-01T09:30:00Z","new_phone":"Galaxy S26 Ultra","provider":"kakao"}',
    ),
  )
  await fresh('&album=3')
  await shot('O00r')
  await page.getByTestId('O00r-next').click()
  await shot('O00rs')
  await page.evaluate(() => localStorage.removeItem('dana.revoked'))
})
// 새 폰으로 옮기기 두 단계(WDR-2, B4 v4.116): 켜 둔 이전 폰이 끝남 · 마치지 않은 새 폰 · 이전 폰의 허락
const freed = async (why, q) => {
  await page.evaluate((v) => localStorage.setItem('dana.revoked', JSON.stringify(v)), why)
  await fresh(q)
}
await branch('O00t', async () => {
  await freed({ reason: 'transfer', at: '2026-12-01T09:30:00Z', watching: true }, '&album=3')
  await shot('O00t')
})
await branch('O00x', async () => {
  await freed({ reason: 'expired' })
  await shot('O00x')
})
await page.evaluate(() => localStorage.removeItem('dana.revoked'))
await branch('O03w', async () => {
  await page.evaluate(() => localStorage.setItem('dana.moveWait', 'demo'))
  await fresh('&move=wait')
  await shot('O03w')
  await page.evaluate(() => localStorage.removeItem('dana.moveWait'))
})
// 명세 v4.81: 앱/프로필 초기화를 끝낸 폰의 첫 화면
await branch('O00e', async () => {
  await page.evaluate(() => localStorage.setItem('dana.reset', '{"state":"done","at":0,"wiped":true}'))
  await fresh()
  await shot('O00e')
  await page.evaluate(() => localStorage.removeItem('dana.reset'))
})
await branch('OP1s', async () => {
  await fresh()
  await toO03()
  await click('환자예요')
  await click('다음')
  // 열리면 이름 칸에 커서가 간다(명세 v4.147). 그림은 커서 없는 모양
  await page.evaluate(() => document.activeElement?.blur())
  await shot('OP1s')
})
// IDN-3(B4 v4.49): 환자 회원 가입 · 쓰던 기록 불러오기 · 초대 확인. ?demo&account=… 는 고정 답(data/account.ts demoAccount)
const toOP5a = async (q) => {
  await fresh(q)
  await toO03()
  await click('환자예요')
  await click('다음')
  await page.getByTestId('OP1s-name').fill('하늘이')
  await click('다음')
  await page.getByTestId('OP2-chip-female').click()
  await click('다음')
  for (const id of ['OP7-unknown', 'MN1-later']) await page.getByTestId(id).click()
}
const toMine = async (q) => {
  await toOP5a(q)
  await page.getByTestId('OP5a-alone').click()
  await click('시작하기')
  await page.waitForTimeout(400)
  await click('더보기', true)
  await page.getByTestId('X1-profile').click()
  await page.waitForTimeout(200)
}
await branch('OP5a', async () => {
  await toOP5a()
  await page.getByTestId('OP5a-agree').click()
  await shot('OP5a')
})
await branch('O00q', async () => {
  await toOP5a('&move=ask')
  await page.getByTestId('OP5a-alone').click()
  await click('시작하기')
  await page.waitForTimeout(400)
  await shot('O00q')
})
await branch('X3w·X3x', async () => {
  // 보호자 폰: 엄마가 하늘이의 새 폰을 연결해 준다
  await toMine('&move=wait')
  await page.evaluate(async () => {
    const { store, app } = window.__danaDemo
    const person_id = app.me
    await store.write('person', { ...(await store.select('person', { id: person_id }))[0], phone_kind: 'own' })
    await store.write('person', { id: 'mom', display_name: '서연', relation: 'self', phone_kind: 'own' })
    await store.write('care_link', {
      id: 'mom-link',
      person_id,
      guardian_id: 'mom',
      guardian_name: '엄마',
      permission: 'manage',
    })
    app.setMe('mom')
    app.bump()
  })
  await click('뒤로')
  await page.getByTestId('X1-patient').click()
  await page.getByTestId('X7L-move-go').click()
  await page.waitForTimeout(400)
  await shot('X3w')
  await page.getByTestId('X3w-lost').click()
  await shot('X3x')
  // F2p(B4 v4.134): 환자 폰이 아직 연결되지 않았을 때만 환자 연결(X7P)에 '환자 초대하기'
  await page.evaluate(() => {
    window.__danaDemo.app.people.phoneInfo = async () => ({ linked: false, linkedAt: null, lastSeenAt: null })
  })
  for (let i = 0; i < 4 && !(await page.getByTestId('X1-patient').count()); i++) await click('뒤로')
  await page.getByTestId('X1-patient').click()
  await shot('X7P')
  await page.getByTestId('X7L-connect').click()
  await shot('F2p')
})
await branch('O03v·O03vx', async () => {
  await toMine()
  await page.evaluate(async () => {
    const { store, app, moving } = window.__danaDemo
    const person_id = app.me
    const add = (table, n, row) =>
      Promise.all(
        Array.from({ length: n }, (_, i) => store.write(table, { id: `mv-${table}-${i}`, person_id, ...row })),
      )
    await add('medication', 5, { name: 'A약' })
    await add('dose_occurrence', 312, { status: 'taken', local_date: '2026-12-01' })
    await add('symptom_record', 48, { local_date: '2026-12-01' })
    await add('visit', 2, {})
    await add('care_link', 1, { guardian_id: 'mom', guardian_name: '엄마', permission: 'manage' })
    window.__on = true
    store.nextAlarm = async () => ({ at: '2026-12-07T20:00:00+09:00', scheduled: true })
    store.alarmStatus = async () => ({ notifications: window.__on, exactAlarm: true })
    moving(true)
  })
  await page.waitForTimeout(400)
  await shot('O03v')
  await page.evaluate(() => {
    window.__on = false
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForTimeout(200)
  await shot('O03vx')
  await page.getByTestId('O03v-next').click()
  await page.waitForTimeout(200)
  await shot('O03vx-ask')
  await page.evaluate(() => window.__danaDemo.moving(false))
})
await branch('AC1·AC2', async () => {
  await toMine('&account=taken')
  await page.getByTestId('X7p-account').click()
  await page.getByTestId('AC1-agree').click()
  await shot('AC1')
  await page.getByTestId('AC1-google').click()
  await page.waitForTimeout(300)
  await shot('AC2')
})
await branch('X7g', async () => {
  await toMine()
  await page.getByTestId('X7p-account').click()
  await page.waitForTimeout(300)
  await shot('X7g')
})
await branch('X7gk', async () => {
  await toMine('&account=kakao')
  await page.getByTestId('X7p-account').click()
  await page.waitForTimeout(300)
  await shot('X7gk')
})
await branch('O03g·O03r', async () => {
  await fresh('&account=record')
  await toO03()
  await click('기존 사용자이신가요?')
  await click('다음')
  await shot('O03g')
  await page.getByTestId('O03g-next').click()
  await shot('O03r2g')
})
await branch('O03gn·O03gk', async () => {
  await fresh('&account=none')
  await toO03()
  await click('기존 사용자이신가요?')
  await click('다음')
  await page.getByTestId('O03g-next').click()
  await shot('O03gk')
  await page.getByTestId('O03g-next').click()
  await shot('O03gn')
})
await branch('O03r·O03r2', async () => {
  await fresh('&account=record')
  await toO03()
  await click('보호자예요')
  await click('다음')
  await page.getByTestId('OG1-agree').click()
  await page.getByTestId('OG1-kakao').click()
  await shot('O03r')
  await page.getByTestId('O03r-next').click()
  await shot('O03r2')
})
await branch('OGI·OGS·OGW', async () => {
  // 가족 초대에 가입이 필수인 서버 설정(IDN-4 뒤 켬)일 때의 길
  await page.evaluate(() => localStorage.setItem('dana.settings', '{"family_requires_account":1}'))
  await fresh()
  await toO03()
  await click('초대를 받았어요')
  await page.getByTestId('OGI-agree').click()
  await shot('OGI')
  await click('다음')
  await shot('OGS')
  await click('다음')
  await shot('OGW')
  await fresh()
  await toO03()
  await click('보호자예요')
  await click('다음')
  await page.getByTestId('OG1-agree').click()
  await page.getByTestId('OG1-kakao').click()
  await page.getByTestId('OGWk-share').waitFor()
  await shot('OGWk')
})
// IDN-4(B4 v4.58): Google 주소로 가족 초대. &invite=… 는 고정 답(data/addressInvites.ts demoAddressInvites)
const toList = async (q) => {
  await toOP5a(q)
  await page.getByTestId('OP5a-alone').click()
  await click('시작하기')
  await page.waitForTimeout(400)
}
// 카카오톡으로 가족 초대(B4 v4.60): 큰 버튼은 카톡, 작은 글은 다른 방법(F2g Google 주소 · QR)
await branch('OP11g', async () => {
  await toOP5a()
  await page.getByTestId('OP5a-agree').click()
  await page.getByTestId('OP5a-next').click()
  await page.getByTestId('OP11-chip-엄마').click()
  await shot('OP11g')
})
await branch('F2·F2g·F2c', async () => {
  await toList()
  await click('더보기', true)
  await page.getByTestId('X1-family').click() // B4 v4.72 더보기 '가족(보호자) 연결'
  await page.getByTestId('X7L-invite').click()
  await page.getByTestId('F2-chip-rel-엄마').click()
  await page.getByTestId('F2-agree-share').click()
  await shot('F2')
  await page.getByTestId('F2-other').click()
  await page.getByTestId('F2g-email').fill('seoyeon@gmail.com')
  await shot('F2g')
  await page.getByTestId('F2g-next').click()
  await shot('F2c')
})
await branch('OF1a', async () => {
  // 보호자가 등록한 어른의 본인 폰
  await fresh()
  await toO03()
  await click('보호자예요')
  await click('다음')
  await page.getByTestId('OG1-agree').click()
  await click('제가 먼저 시작할게요')
  await page.getByTestId('OG1-next').click()
  await click('다른 가족')
  for (const id of ['OGN-next', 'OP1-chip-첫째', 'OP1-next', 'OP2-chip-female', 'OP2-next', 'OP7-unknown', 'MN1-later'])
    await page.getByTestId(id).click()
  await click('모두 동의해요')
  await page.getByTestId('OP5a-next').click()
  await page.getByTestId('OP11-later').click()
  await shot('OF1a')
})
await branch('X7Lw', async () => {
  await toList('&invite=wait')
  await click('더보기', true)
  await page.getByTestId('X1-family').click() // B4 v4.72 더보기 '가족(보호자) 연결'
  await page.getByTestId('X7L-cancel').waitFor()
  await shot('X7Lw')
})
await branch('AC1f', async () => {
  await toList('&account=off')
  await click('더보기', true)
  await page.getByTestId('X1-family').click() // B4 v4.72 더보기 '가족(보호자) 연결'
  await page.waitForTimeout(200)
  await page.getByTestId('X7L-invite').click()
  await page.getByTestId('AC1-agree').click()
  await shot('AC1f')
})
await branch('ACK', async () => {
  await toList('&invite=ack')
  await shot('ACK')
  // 저절로 뜬 창은 1초 동안 눌림을 받지 않는다(시계가 멈춰 있어 1초 뒤로 옮긴다)
  await page.clock.setFixedTime(new Date(Date.parse(FIXED_NOW) + 2000))
  await page.getByTestId('ACK-no').click()
  await shot('ACKc')
  await page.clock.setFixedTime(new Date(FIXED_NOW))
  await toList('&invite=ackk')
  await shot('ACKk')
})
await branch('XMC', async () => {
  await toList('&invite=pick')
  await shot('XMC')
})
await branch('OGA·OGAw', async () => {
  await toList('&invite=in')
  await shot('OGA')
  await page.getByTestId('OGA-accept').click()
  await page.getByText('확인하면 연결돼요').first().waitFor()
  await shot('OGAw')
})
await branch('XM', async () => {
  await toList('&invite=choose')
  await page.getByTestId('OGA-accept').click()
  await page.getByTestId('XM-next').waitFor()
  await shot('XM')
})
await page.evaluate(() => localStorage.removeItem('dana.settings'))
await branch('O03a·O03b', async () => {
  await fresh()
  await toO03()
  await click('기존 사용자이신가요?')
  await click('다음')
  await click('이전 폰 연결하기')
  await click('다음')
  await page.getByLabel('옮기기 번호').fill('731204')
  await shot('O03a')
  await click('이전 폰이 없어요')
  await shot('O03b')
})
await branch('OG2', async () => {
  await fresh()
  await toO03()
  await click('초대를 받았어요')
  await page.getByLabel('초대 코드').fill('123456')
  // 설계 v4.1 R-03: OG2에는 이름 칸이 없다(연결 뒤 OGM에서 받음)
  await shot('OG2')
})
await branch('OGL', async () => {
  // 명세 v4.21: 가족초대 링크로 열면 O03 · OG1 없이 OGL부터
  await fresh('&link=demo-link')
  await page.getByTestId('OGL-name').fill('서연')
  await shot('OGL')
})

// ── 인트로 본 길(보호자가 아이 하늘이를 등록) ─────────────────────
await fresh()
await shot('O00')
await click('시작하기')
await shot('O01')
await click('다음')
await click('머리가 아파요')
await page.getByTestId('O02-chip-3').click()
await shot('O02')
await click('저장하기')
await shot('O02b')
await click('다음')
await click('보호자예요')
await shot('O03')
await click('다음')
await page.getByTestId('OG1-agree').click()
await shot('OG1')
await click('제가 먼저 시작할게요')
await page.getByTestId('OG1-kakao').click()
await click('아이')
await shot('OGN')
await click('다음')
await page.evaluate(() => document.activeElement?.blur())
await shot('OP1')
await page.getByLabel('부르는 이름').fill('하늘이')
await click('다음')
for (let i = 0; i < 3; i++) await click('+1', true)
await shot('OP2')
await page.getByTestId('OP2-chip-female').click() // 성별 필수(12/19)
await click('다음')
await click('법정대리인')
await click('엄마', true)
await shot('OP4')
await click('확인했어요')
await page.getByLabel('병 이름').fill('[병 이름 1]')
await shot('OP7')
await click('1개 골랐어요 · 다음')
await shot('OP8')
// MN(새 약 등록, B3): 직접 입력 길 — MN1 → MNA1 → MN31(+MN52 · MN321 · MN51)  → MN7 → MN34 → MN8
const tid = async (id) => {
  await page.getByTestId(id).first().click({ timeout: 5000 })
  await page.waitForTimeout(200)
}
await click('다음')
await shot('MN1')
await tid('MN1-manual')
for (const [i, m] of MEDS.slice(0, 3).entries()) {
  await page.getByTestId('MNA1-name').fill(m)
  if (i === 0) {
    await tid('MNA1-slot-morning')
    await tid('MNA1-slot-dinner')
  } else await tid('MNA1-same')
  if (i < 2) await tid('MNA1-next-med')
}
await shot('MNA1')
// 필요할 때 약 하나(M6 아래 카드 · M8)
await tid('MNA1-next-med')
await page.getByTestId('MNA1-name').fill(MEDS[3])
await tid('MNA1-direct')
await tid('MN321a-kind-prn')
await page.locator('[data-testid$="MN321a-ok"]').click({ timeout: 5000 })
await tid('MNA1-done')
await shot('MN31')
await branch('MN52·MN321', async () => {
  await page.getByTestId('MN31-cell').first().getByRole('button', { name: '고치기' }).click({ timeout: 3000 })
  await page.waitForTimeout(300)
  await shot('MN52')
  await page.getByTestId('MN52-med').first().getByRole('button', { name: '고치기' }).click({ timeout: 3000 })
  await page.waitForTimeout(300)
  await shot('MN321')
  await page.getByRole('button', { name: '닫기' }).first().click({ timeout: 2000 })
  await page.waitForTimeout(200)
  await click('완료', true)
})
await branch('MN51', async () => {
  await tid('MN31-sum-edit')
  await page.waitForTimeout(300)
  await shot('MN51')
  // CR-09(명세 v4.14): 9:30 등록이면 첫 복용 칸이 점심이라 아침 약은 내일부터 — 아래 홈 · 아이 폰(K2 먹었어요)
  // 화면이 오늘 아침 회차를 쓰므로 '오늘 아침부터 먹었어요'로 첫 칸을 아침으로 고른다
  const mn51 = page.getByTestId('screen-MN51')
  await mn51.getByRole('button', { name: '아침', exact: true }).click({ timeout: 2000 })
  await mn51.getByRole('button', { name: '저장', exact: true }).evaluate((b) => b.click())
  await page.waitForTimeout(200)
})
await tid('MN31-save')
await shot('MN7')
// TP1 시각 고르기(MN7 아침 칸)
await branch('TP1', async () => {
  await tid('MN7-slot-morning')
  await page.waitForTimeout(300)
  await shot('TP1')
  await tid('TP1-close')
})
await click('다음')
await shot('MN34')
await tid('MN34-save')
await shot('MN8')
await tid('MN8-skip')
await page.waitForTimeout(300)
await click('모두 동의해요')
await shot('OP5a-guardian')
await click('동의하고 다음')
await page.waitForTimeout(400)
await click('엄마', true)
await page.getByTestId('OP11-agree-share').click()
await shot('OP11')
await branch('OP11q', async () => {
  await page.getByTestId('OP11-other').click()
  await page.waitForTimeout(400)
  await shot('OP11q')
  await click('다음')
})
await page
  .getByRole('button', { name: '나중에 할게요' })
  .click({ timeout: 2000 })
  .catch(() => undefined)
await page.waitForTimeout(200)
await click('QR 보여 주기')
await page.waitForTimeout(300)
await shot('OF1')
await click('다음')
await shot('O10')
await click('시작하기')
// 설계 v4.1 R-03 OGM 보호자 이름(빈 칸 = 꺼진 [다음] + 이유 글) → OG8 한 장(OG9 합침)
// 화면이 열리면 이름 칸에 커서가 간다(화면명세 2.6). 기준 그림(와이어프레임)은 커서 없는 모양이라 빼고 찍는다
await page.evaluate(() => document.activeElement?.blur())
await shot('OGM')
await page.getByTestId('OGM-name').fill('서연')
await click('다음')
await page.waitForTimeout(300)
await shot('OG8')
await click('알림 켜러 가기')
await page.waitForTimeout(300)
await shot('OG10')
await click('시작하기')
await page.waitForTimeout(400)
// C7a 처음 안내 팝업은 12/19 희성님 결정으로 뺌
await talk() // 앱 첫 화면은 홈(12/27)
await shot('C7')
await branch('G5u·G4u', async () => {
  await withUpdate('app', 'G5u')
  await withUpdate('app', 'G4u', () => click('홈', true))
  await talk()
})

// ── 가족 · 아이 폰 설정 ─────────────────────────────────────
// 방 구조 · 보호자 역할 설계 v4.0: C8 우리 가족 줄은 MVP 목록에서 숨김 → 아이 방(F3) 위 톱니로 F5
await branch('F5·F6·F6b·S8g', async () => {
  await page
    .getByRole('button', { name: /하늘이 방/ })
    .first()
    .click({ timeout: 5000 })
  await page.waitForTimeout(300)
  await click('하늘이 폰 설정')
  await shot('F5')
  await click('응원 문구')
  await shot('F6')
  await click('다 됐어요')
  await tid('F5-reply')
  await shot('F6b')
  await click('다 됐어요')
  await tid('F5-night')
  await shot('S8g')
  await click('뒤로')
  await click('뒤로')
  await click('뒤로')
})

// ── 대화방(B4) — C7 → 첫 방 · ＋ 판 · 메모 · 몸 상태 · 아픈 곳, 톱니 → X16 ─────────
const closeSheet = async () => {
  await page
    .locator('.sheet-bg')
    .first()
    .click({ position: { x: 5, y: 5 }, timeout: 2000 })
  await page.waitForTimeout(250)
}
await branch('X16', async () => {
  await tid('C7-settings')
  await shot('X16')
  await click('뒤로')
})
// 설계 v4.1 R-01: 보호자 폰에는 본인 방이 없다 — 환자 화면(C1 · H1 · M6 · X1 …)은 이 폰을 하늘이 본인 폰으로 바꿔 찍는다
const asPatient = async () => {
  await page.evaluate(async () => {
    const d = window.__danaDemo
    const kid = d.app.everybody.find((p) => p.display_name === '하늘이')
    window.__danaGuardian ??= d.app.me
    await d.store.write('person', { id: kid.id, phone_kind: 'own' })
    d.app.setMe(kid.id)
    d.app.setPerson(kid.id)
    d.app.bump()
  })
  await page.waitForTimeout(500)
  await talk().catch(() => undefined)
}
const asGuardian = async () => {
  await page.evaluate(async () => {
    const d = window.__danaDemo
    const kid = d.app.everybody.find((p) => p.display_name === '하늘이')
    await d.store.write('person', { id: kid.id, phone_kind: 'child' })
    d.app.setMe(window.__danaGuardian)
    d.app.setPerson(kid.id)
    d.app.bump()
  })
  await page.waitForTimeout(500)
  await talk().catch(() => undefined)
}
await asPatient()
await branch('C1·C5·C6·S4·S1', async () => {
  await page.locator('.room-list button').first().click({ timeout: 3000 })
  await page.waitForTimeout(400)
  await shot('C1')
  // 환자 폰(하늘이 본인)은 약이 있어 먼저 약 물음 답 줄(G8) — 답하면 [아픈 곳 | ＋] 줄(C2)
  await page
    .getByRole('button', { name: '먹었어요', exact: false })
    .last()
    .click({ timeout: 2000 })
    .catch(() => undefined)
  await page.waitForTimeout(300)
  await tid('C1-plus')
  await shot('C5')
  await click('메시지 적기')
  await shot('C6')
  await closeSheet()
  await tid('C1-plus')
  await click('몸 상태')
  await shot('S4')
  await click('나중에', true)
  await tid('C1-plus')
  await click('아픈 곳', true)
  await page.waitForTimeout(300)
  await shot('S1')
  await closeSheet()
  await click('뒤로')
  // 위에서 답한 아침 약을 되돌린다(아래 K2 아이 폰 '먹었어요'가 같은 회차를 쓴다)
  await page.evaluate(async () => {
    const d = window.__danaDemo
    for (const o of await d.store.select('dose_occurrence', { person_id: d.app.me }))
      if (o.status === 'taken') await d.store.write('dose_occurrence', { id: o.id }, { delete: true })
    d.app.bump()
  })
})

// ── 탭 ─────────────────────────────────────────────────────
for (const [tab, id] of [
  ['홈', 'H1'],
  ['약', 'M6'],
  ['더보기', 'X1'],
]) {
  await branch(id, async () => {
    await click(tab, true)
    await shot(id)
  })
}
// 홈 어제 · 내일(명세 v4.91 H1y · H1t)
await branch('H1y·H1t', async () => {
  await click('홈', true)
  await tid('day-swipe')
  await page.getByRole('button', { name: '어제', exact: true }).click()
  await shot('H1y')
  await tid('H1-to-today')
  await page.getByRole('button', { name: '내일', exact: true }).click()
  await shot('H1t')
  await tid('H1-to-today')
})
// 새 앱 · 새 화면 안내 줄(B4 v4.92): 홈은 열 때 판단하므로 안내를 켠 뒤 탭을 다시 연다
await branch('C7u·H1u·H1w', async () => {
  await talk()
  await withUpdate('app', 'C7u')
  await withUpdate('app', 'H1u', () => click('홈', true))
  await talk()
  await withUpdate('web', 'H1w', () => click('홈', true))
  await click('더보기', true)
})
// 오류 접수 방(B4 v4.119 C13 묶음): 스위치를 켠 동안만 찍고 끈다. 사진은 고정 그림(회색 화면 모양)
// 공지 한 줄(명세 v4.143): 홈은 열 때 판단하므로 줄을 되살린 뒤 탭을 다시 연다
await branch('C7b·H1b', async () => {
  await page.evaluate(() => localStorage.setItem('dana.notice.closed', '[]'))
  await click('약', true)
  await click('홈', true)
  await shot('H1b')
  await talk()
  await shot('C7b')
  await page.evaluate((v) => localStorage.setItem('dana.notice.closed', v), DEMO_LINES)
  await click('약', true)
  await talk()
})
await branch('C7r·C13', async () => {
  const say = async (text) => {
    await page.getByTestId('C13-composer-text').fill(text)
    await tid('C13-composer-send')
    await page.waitForTimeout(200)
  }
  await page.evaluate(() => localStorage.setItem('dana.switches', JSON.stringify({ support: true, report_room: true })))
  await click('더보기', true)
  await talk()
  await tid('C7-report')
  await shot('C13')
  await tid('C13-composer-plus')
  await shot('C13p')
  await page.getByRole('dialog').evaluate((d) => d.parentElement.click())
  const pic = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 360
    c.height = 450
    const g = c.getContext('2d')
    g.fillStyle = '#fff'
    g.fillRect(0, 0, 360, 450)
    g.fillStyle = '#ddd'
    ;[320, 260, 180].forEach((w, i) => g.fillRect(20, 40 + i * 60, w, 32))
    g.fillStyle = '#333'
    g.fillRect(20, 320, 320, 70)
    return c.toDataURL('image/png').split(',')[1]
  })
  const file = (name, mimeType, b) => ({ name, mimeType, buffer: b })
  const png = file('화면.png', 'image/png', Buffer.from(pic, 'base64'))
  await page.getByTestId('C13p-photo-input').setInputFiles([png, png])
  await page
    .getByTestId('C13p-doc-input')
    .setInputFiles(file('알림 기록.pdf', 'application/pdf', Buffer.alloc(1258291, '%PDF-')))
  await page.getByTestId('C13-composer-text').fill('아침 약 알림이 두 번 울렸어요')
  await page.waitForTimeout(400)
  await shot('C13a')
  await tid('C13-composer-send')
  await page.waitForTimeout(500)
  await tid('C13-join-x')
  await shot('C13b')
  await page.evaluate(async () => {
    const s = window.__danaDemo.support()
    const [t] = (await s.room()).items
    s.answer(t.id, '저녁 약도 두 번 울렸나요?')
    window.__danaDemo.app.bump()
  })
  await page.waitForTimeout(400)
  await page.locator('[data-testid^="C13-card-"] .rc-head').click()
  await shot('C13r')
  await say('아니요, 아침만요')
  await page.evaluate(async () => {
    const s = window.__danaDemo.support()
    const [t] = (await s.room()).items
    s.fix(t.id, '같은 시각의 약 알림이 두 번 울리지 않게 했어요.')
    window.__danaDemo.app.bump()
  })
  await page.waitForTimeout(400)
  await shot('C13c')
  await click('뒤로')
  await shot('C7r')
  await tid('C7-report')
  await withUpdate('app', 'C13u')
  await click('뒤로')
  await page.evaluate(() => localStorage.removeItem('dana.switches'))
  await click('더보기', true)
})
// H1 맨 끝 줄 → F4t 고마움 보내기(B4 v4.82)
await branch('F4t', async () => {
  await click('홈', true)
  await tid('H1-thanks')
  await page.getByTestId('F4t-thanks-0').click()
  await shot('F4t')
  await click('취소', true)
  await click('더보기', true)
})
await branch('M7·M11·M10', async () => {
  await click('약', true)
  await tid('M6-edit')
  await page.waitForTimeout(300)
  await shot('M7')
  await click('이력', true)
  await page.waitForTimeout(300)
  await shot('M11')
  await click('뒤로')
  await click('뒤로')
  await tid('M6-pause')
  await page.waitForTimeout(300)
  await shot('M10')
  await click('취소', true)
  await click('더보기', true)
})
// 오래된 약봉투(명세 v4.52): 읽은 결과에 노란 물음. 저장하지 않고 나온다
await branch('MN31o', async () => {
  await click('약', true)
  await tid('M6-add')
  await tid('MN1-camera')
  await page.locator('[data-testid="screen-MN31"], [data-testid="screen-MN32"]').first().waitFor({ timeout: 8000 })
  if (process.env.VISUAL_DEBUG) await page.screenshot({ path: join(OUT, 'debug-MN31o.png') })
  await page.getByTestId('MN31o-ask').waitFor({ timeout: 3000 })
  await shot('MN31o')
  await click('뒤로')
  await click('뒤로')
  await click('더보기', true)
})
// MN1c 앱 안 카메라(R-1228-01): 폰처럼 세로로 긴 영상(9:16)을 넣어도 찍기 버튼 · 다 찍었어요가 화면 안에 있어야 한다
await branch('MN1c', async () => {
  await page.evaluate(() => {
    const cap = window.Capacitor
    const head = cap.PluginHeaders.find((h) => h.name === 'DanaCore')
    const old = { methods: head.methods, answer: cap.nativePromise }
    head.methods = [...old.methods, { name: 'appInfo', rtype: 'promise' }]
    cap.nativePromise = async (plugin, method, options) =>
      method === 'appInfo' ? { readImage: true } : old.answer(plugin, method, options)
    const c = document.createElement('canvas')
    c.width = 1080
    c.height = 1920
    // 그림이 바뀔 때만 영상 한 장이 나오므로 계속 다시 칠한다
    const paint = setInterval(() => c.getContext('2d').fillRect(0, 0, c.width, c.height), 100)
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: async () => c.captureStream(5) },
    })
    window.__cameraBack = () => {
      clearInterval(paint)
      head.methods = old.methods
      cap.nativePromise = old.answer
      delete navigator.mediaDevices
    }
  })
  try {
    await click('약', true)
    await tid('M6-add')
    await page.waitForTimeout(300)
    await tid('MN1-camera')
    await page.waitForFunction(() => document.querySelector('.mn-camera video')?.videoHeight > 0, null, {
      timeout: 5000,
    })
    await shot('MN1c')
    const tall = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
    if (tall > 0) throw new Error(`카메라 화면이 아래로 ${tall}px 넘침`)
    for (const id of ['MN1c-shutter', 'MN1c-done']) {
      const box = await page.getByTestId(id).boundingBox()
      if (!box || box.y + box.height > VH) throw new Error(`${id}가 화면 밖(${JSON.stringify(box)})`)
    }
    await tid('MN1c-back')
    await click('뒤로')
  } finally {
    await page.evaluate(() => window.__cameraBack())
  }
  await click('더보기', true)
})
await branch('M8·M8c', async () => {
  await click('약', true)
  await page.getByTestId('M6-prn').getByRole('button', { name: '고치기 ›' }).click({ timeout: 3000 })
  await page.waitForTimeout(300)
  await tid('M8-take')
  await shot('M8')
  await tid('M8-take') // 하루 2번까지 → 세 번째에 한 번 더 묻기
  await tid('M8-take')
  await page.waitForTimeout(300)
  await shot('M8c')
  // TP1c 시각 고르기 · 지난 시각만(M8c '직접 ›')
  await tid('M8c-direct')
  await page.waitForTimeout(300)
  await shot('TP1c')
  await tid('TP1c-close')
  await tid('M8c-no')
  await click('뒤로')
  await click('더보기', true)
})

// ── 더보기 아래 ─────────────────────────────────────────────
await branch('X10·X11·X11a·X12a·X13', async () => {
  await click('도움·문의')
  await shot('X10')
  await click('자주 묻는 질문')
  await shot('X11')
  await click('약 알림이 안 울려요')
  await shot('X11a')
  await click('그래도 모르겠어요')
  await shot('X12a')
  await click('뒤로')
  await click('설정해도 안 울려요')
  await shot('X13')
  for (let i = 0; i < 4; i++) await click('뒤로')
})
await page
  .getByRole('tab', { name: '나', exact: true })
  .click({ timeout: 5000 })
  .catch(() => undefined)
await branch('X5·X5a', async () => {
  await click('알림')
  await shot('X5')
  await click('울리는 방식')
  await shot('X5a')
  await click('뒤로')
  await click('뒤로')
})
await branch('X6', async () => {
  await click('화면')
  await shot('X6')
  await click('아주 크게') // 글자 130%(0028)
  await shot('X6x')
  await click('보통')
  await click('뒤로')
})
// 명세 v4.24: 더보기 맨 위 프로필(X7p) → 기본 정보(X7) · 내 캐릭터(X7c) · 급할 때 걸 번호(X7a) · 이 폰(X7d) › 새 폰으로 옮기기(X7t)
await branch('X7p·X7·X7c·X7a·X7d·X7t', async () => {
  await tid('X1-profile')
  await page.waitForTimeout(300)
  await shot('X7p')
  await tid('X7p-basic')
  await shot('X7')
  await tid('X7-year')
  await page.waitForTimeout(300)
  await shot('TPY')
  await tid('TPY-close')
  await click('뒤로')
  // 명세 v4.57: 프로필 항목마다 따로 화면
  for (const [row, id] of [
    ['cond', 'X7h'],
    ['consent', 'X7s'],
    ['export', 'X7x'],
    ['erase', 'X7e'],
  ]) {
    await tid(`X7p-${row}`)
    await shot(id)
    if (id === 'X7e') {
      await click('다음')
      await tid('X7e-sure')
      await shot('X7e2')
      await click('그대로 둘게요')
    }
    await click('뒤로')
  }
  // C-1 재결정(12/13): 내 캐릭터는 남을 챙길 때만 — 있으면 찍는다
  if (await page.getByTestId('X7p-face').count()) {
    await tid('X7p-face')
    // 챙기는 사람이 없으면 사진만 고르는 X7cs(B4 v4.69)
    await shot((await page.getByTestId('X7cs-save').count()) ? 'X7cs' : 'X7c')
    await click('뒤로')
  }
  await tid('X7p-phones')
  await shot('X7a')
  await click('뒤로')
  await tid('X7p-phone')
  await page.waitForTimeout(300)
  await shot('X7d')
  await tid('X7d-move')
  await page.waitForTimeout(300)
  await shot('X7t')
  await click('뒤로')
  await click('뒤로')
  await click('뒤로')
})
await branch('X14·X14b', async () => {
  await click('앱 정보')
  await shot('X14')
  await withUpdate('app', 'X14u', () => tid('X14-check'))
  await click('개인정보 처리방침')
  await shot('X14b')
  await click('뒤로')
  await click('뒤로')
})
await branch('X15', async () => {
  await click('앱 추천하기')
  await shot('X15')
  await click('뒤로')
})
await branch('X7L·X3m', async () => {
  // 명세 v4.24 X7L 연결 관리(X3 합침) · v4.21 '새 폰 연결해 주기'(M2) — 가족 폰이 만드는 10분 번호
  // B4 v4.72: 연결 관리는 더보기 '가족(보호자) 연결'에서 연다
  await tid('X1-family')
  await page.waitForTimeout(300)
  await shot('X7L')
  if (await page.getByTestId('X7L-move-go').count()) {
    await tid('X7L-move-go')
    await page.waitForTimeout(300)
    await shot('X3m')
    await click('뒤로')
  }
  await click('뒤로')
})
await branch('X2·X8', async () => {
  await click('진료')
  await shot('X2')
  await click('+ 진료 일정 더하기')
  await shot('X8')
})

// ── 보호자 · 아이 방(B5) — F3 · F3b · F4, 아주 많이 아픔 S5(낮) · S6(밤) ──
await asGuardian()
// 가족 메모(B4 v4.139 FM1~FM3): 빈 목록 → 와이어프레임 글을 넣고 → 목록 · 보기 · 쓰기 · 길게 누른 말. 끝나면 넣은 것을 지운다
await branch('FM1e·FM1·FM3·FM3m·FM3x·FM2·FM1h', async () => {
  for (let i = 0; i < 4 && !(await page.getByTestId('tab-C7').count()); i++) await click('뒤로')
  const room = async () => {
    await talk()
    await page.locator('.room-list button', { hasText: '하늘이' }).first().click({ timeout: 3000 })
    await page.waitForTimeout(400)
  }
  await room()
  await tid('FM1-tab-memo')
  await shot('FM1e')
  await click('뒤로')
  const said = await page.evaluate(async () => {
    const d = window.__danaDemo
    const kid = d.app.everybody.find((p) => p.display_name === '하늘이')
    const dad = 'demo-dad'
    await d.store.write('care_link', {
      id: 'demo-dad-link',
      person_id: kid.id,
      guardian_id: dad,
      guardian_name: '아빠',
      permission: 'manage',
    })
    d.memos.seed(kid.id, d.app.me, dad)
    const talk = (await d.store.select('chat_room', { person_id: kid.id }))[0]
    const id = crypto.randomUUID()
    await d.store.write('chat_message', {
      id,
      person_id: kid.id,
      room_id: talk.id,
      sender_kind: 'guardian',
      sender_id: dad,
      kind: 'memo',
      body: '선생님이 검사 전날 저녁 8시부터 아무것도 먹지 말래',
      quiet: true,
      created_at: new Date().toISOString(),
    })
    d.app.bump()
    return id
  })
  await room()
  await page.locator('.fm-said', { hasText: '선생님이' }).click({ button: 'right' })
  await shot('FM1h')
  await tid('FM1h-action-memo')
  await tid('FM2-chip-topic-visit')
  await page.getByTestId('FM2-title').fill('다음 검사 전에 지킬 것')
  await shot('FM2')
  await click('뒤로')
  await tid('FM1-tab-memo')
  await page.waitForTimeout(200)
  await shot('FM1')
  await page.getByTestId('FM1-post').first().click()
  await page.waitForTimeout(200)
  await shot('FM3')
  await tid('FM3-menu')
  await shot('FM3m')
  await tid('FM3m-action-remove')
  await shot('FM3x')
  await tid('FM3x-side')
  await click('뒤로')
  await click('뒤로')
  await page.evaluate(async (id) => {
    const d = window.__danaDemo
    d.memos.memos = []
    localStorage.removeItem('dana.fmDraft')
    await d.store.write('chat_message', { id }, { delete: true })
    await d.store.write('care_link', { id: 'demo-dad-link' }, { delete: true })
    d.app.bump()
  }, said)
})
await branch('F3·F3b·F4·S5·S10g', async () => {
  // 앞 갈래(진료 X8)에서 아래 탭이 보일 때까지 뒤로
  for (let i = 0; i < 4 && !(await page.getByTestId('tab-C7').count()); i++) await click('뒤로')
  await talk()
  await page.evaluate(async () => {
    const d = window.__danaDemo
    const kid = d.app.everybody.find((p) => p.display_name === '하늘이')
    const room = (await d.store.select('chat_room', { person_id: kid.id, kind: 'family' }))[0]
    if (room)
      await d.store.write('chat_message', {
        id: crypto.randomUUID(),
        person_id: kid.id,
        room_id: room.id,
        sender_kind: 'guardian',
        sender_id: d.app.me,
        kind: 'cheer',
        body: '잘했어 하늘아! 저녁에 맛있는 거 먹자',
        quiet: false,
        created_at: new Date().toISOString(),
      })
  })
  await talk()
  await page.locator('.room-list button', { hasText: '하늘이' }).first().click({ timeout: 3000 })
  await page.waitForTimeout(400)
  await shot('F3')
  await tid('F3-record')
  await shot('F3b')
  await closeSheet()
  await tid('F3-talk')
  await page.getByTestId('F4-cheer-0').click()
  await shot('F4')
  await click('취소', true)
  // 하늘이가 아이 폰에서 '배 · 아주 많이'를 적은 것처럼 넣고 다시 연다
  await page.evaluate(async () => {
    const d = window.__danaDemo
    const kid = d.app.everybody.find((p) => p.display_name === '하늘이')
    const place = (await d.store.select('symptom_place', { person_id: kid.id }))[0]
    const room = (await d.store.select('chat_room', { person_id: kid.id, kind: 'family' }))[0]
    const t = Date.now()
    // 아이 폰 번호(시험용 가짜 번호)가 있어야 '하늘이에게 전화하기'가 보인다
    await d.store.write('person', { id: kid.id, phone: '010-0000-0000' })
    const rec = (id, at, word) =>
      d.store.write('symptom_record', {
        id,
        person_id: kid.id,
        place_id: place.id,
        place_name: place.name,
        severity_word: word,
        severity: word === 'c_very' ? 5 : 3,
        started_at: new Date(at).toISOString(),
        local_date: '2026-12-07',
        entered_by: kid.id,
        entered_via: 'child_phone',
      })
    await rec(crypto.randomUUID(), t - 600_000, 'c_much')
    const id = crypto.randomUUID()
    await rec(id, t, 'c_very')
    await d.store.write('chat_message', {
      id: crypto.randomUUID(),
      person_id: kid.id,
      room_id: room.id,
      sender_kind: 'system',
      kind: 'news',
      subject_key: 'alert:risk:' + id,
      state: 'open',
      body: '하늘이가 많이 아프대요',
      quiet: false,
      created_at: new Date(t).toISOString(),
    })
  })
  await click('뒤로')
  await talk()
  await page.locator('.room-list button', { hasText: '하늘이' }).first().click({ timeout: 3000 })
  await page.waitForTimeout(400)
  await shot('S5')
  await click('아플 때 카드 · 병원 · 119 번호')
  await shot('S10g')
  await click('뒤로')
  // 위험 카드는 확인하지 않은 채 둔다(GM2 걱정 카드 · 맨 끝 S6 밤)
  await click('뒤로')
})

// GM1 · GR1 · GM2 · GM3 · GM5 · GM6 · GM7 · GM8 여러 명 화면은 MVP에서 숨김(설계 v4.1 R-02, 확산 때 되살림)

await asPatient()
// 여기부터 S6까지의 승인된 기준 그림은 글자 '아주 크게'(130%)로 찍혔다: 전에는 X6에서 '보통'으로 되돌려도 '아주 크게'로 돌아가는 결함이 있었다.
// 결함을 고친 뒤에도 승인된 그림과 같은 크기로 견주려고 크기를 직접 정한다(보통 크기로 다시 찍는 것은 희성님 승인 뒤)
await page.evaluate(async () => {
  const { store, app } = window.__danaDemo
  const [row] = await store.select('person_setting', { person_id: app.me })
  await store.write('person_setting', { id: row.id, text_size: 'xlarge' })
  app.bump()
})
await page.waitForTimeout(300)
// ── 본인 홈 · 공지(B6) — 나 탭: H1 배너 · H5 달력, 더보기 › 공지 X17 · X17a · X14c ──
await branch('H1s·H5·X17·X17a·X14c', async () => {
  const chip = (name) => page.getByRole('tab', { name, exact: true }).click({ timeout: 5000 })
  await click('홈', true)
  // 엄마(본인)에게 약 하나(점심 12:30)를 적어 둔다: 오늘 약 카드 · 다음 약 · 배너 칸이 와이어프레임과 같은 모양으로 뜨게
  await page.evaluate(async () => {
    const d = window.__danaDemo
    const b = crypto.randomUUID()
    await d.store.write('med_bundle', { id: b, person_id: d.app.me, kind: 'bundle', name: '점심 약', status: 'active' })
    await d.store.write('dose_schedule', {
      id: crypto.randomUUID(),
      person_id: d.app.me,
      bundle_id: b,
      slot: null,
      fixed_time: '12:30',
      starts_date: '2026-12-01',
      ends_date: null,
    })
    d.app.bump()
  })
  await page.waitForTimeout(400)
  await shot('H1s')
  await tid('H1-gear')
  await page.waitForTimeout(300)
  await shot('X18')
  await click('뒤로')
  await click('더보기', true)
  await click('지난 기록')
  await page.waitForTimeout(300)
  await click('달력')
  await page.waitForTimeout(300)
  await shot('H5')
  await click('뒤로')
  await tid('X1-notices')
  await page.waitForTimeout(300)
  await shot('X17')
  await tid('X17-demo-maint')
  await page.waitForTimeout(300)
  await shot('X17a')
  await click('뒤로')
  await tid('X17-demo-policy')
  await page.waitForTimeout(300)
  await shot('X14c')
  // 정리(실패해도 찍은 화면은 그대로): 다시 동의 화면에서 나와 홈 · 전체 탭으로
  await click('나중에 할게요').catch(() => undefined)
  for (let i = 0; i < 4 && !(await page.getByTestId('tab-C7').count()); i++) await click('뒤로').catch(() => undefined)
  await click('홈', true).catch(() => undefined)
  await chip('전체').catch(() => undefined)
})

// ── 지난 기록(명세 v4.35 · B4 v4.28) — R1 하루 · R1w·R1m 전체 · R2m·R2h 아픈 곳 · R4w 약 · R5 기간 고르기 ──
await branch('R1·R3·R1w·R1m·R2m·R2h·R4w·R5·X9', async () => {
  // 나(엄마)가 지난 두 달 아픈 곳을 적어 온 것으로 넣는다(오늘 = 12/7 '머리 · 꽤': R1 아픈 곳 카드 · R3 고치기)
  await page.evaluate(async () => {
    const d = window.__danaDemo
    const me = d.app.everybody.find((p) => p.id === d.app.me)
    const places = await d.store.select('symptom_place', { person_id: me.id })
    const add = (day, at, sev, k = 0) =>
      d.store.write('symptom_record', {
        id: crypto.randomUUID(),
        person_id: me.id,
        place_id: places[k % places.length].id,
        place_name: places[k % places.length].name,
        severity_word: `a${sev}`,
        severity: sev,
        started_at: new Date(`${day}T${at}:00+09:00`).toISOString(),
        duration_min: 30,
        local_date: day,
        entered_by: me.id,
        entered_via: 'self',
      })
    await add('2026-12-07', '08:10', 3)
    const rows = [
      ['2026-12-05', '14:20', 2, 0],
      ['2026-12-05', '21:00', 4, 1],
      ['2026-12-03', '07:40', 3, 0],
      ['2026-12-01', '19:30', 2, 0],
      ['2026-11-28', '08:00', 4, 0],
      ['2026-11-27', '13:10', 3, 1],
      ['2026-11-24', '22:15', 2, 0],
      ['2026-11-20', '09:00', 5, 0],
      ['2026-11-19', '15:00', 3, 0],
      ['2026-11-15', '07:30', 2, 1],
      ['2026-11-12', '20:00', 3, 0],
      ['2026-11-10', '08:20', 4, 0],
      ['2026-11-04', '12:00', 2, 0],
      ['2026-10-30', '18:40', 3, 0],
      ['2026-10-22', '09:10', 3, 1],
    ]
    for (const r of rows) await add(...r)
    for (const day of ['2026-12-06', '2026-12-04', '2026-12-02', '2026-11-30', '2026-11-29'])
      await d.store.write('no_symptom_day', { id: crypto.randomUUID(), person_id: me.id, local_date: day })
    d.app.bump()
  })
  // 지난 기록은 더보기 줄로 들어가 달력 보기(홈 머리 달력 버튼은 v4.103에서 뺌)
  await click('더보기', true)
  await click('지난 기록')
  await click('달력')
  await click('오늘', true)
  await page.waitForTimeout(300)
  await shot('R1')
  await click('고치기', true)
  await page.waitForTimeout(300)
  await shot('R3')
  await closeSheet() // 작은 폰(344×700)은 시트가 화면 위까지 차서 바깥 모서리를 눌러 닫는다
  const long = async (id) => {
    await page.waitForTimeout(400)
    await shot(id)
    // 긴 화면 전체(검수용): VISUAL_FULL=폴더 를 줄 때만 따로 남긴다(비교 대상 아님)
    if (process.env.VISUAL_FULL)
      await page.screenshot({
        path: join(process.env.VISUAL_FULL, `${id}.png`),
        fullPage: true,
        animations: 'disabled',
      })
  }
  await click('일별', true)
  await long('R1w')
  await click('주별', true)
  await long('R1m')
  await page.getByTestId('HX-tab-pain').click()
  await long('R2m')
  await page.getByTestId('HX-places').getByRole('button').first().click()
  await long('R2h')
  await page.getByTestId('HX-tab-med').click()
  await click('일별', true)
  await long('R4w')
  await click('기간 입력', true)
  await page.waitForTimeout(300)
  await shot('R5')
  await page.mouse.click(195, 60)
  await page.waitForTimeout(200)
  // X9 진료 한 장: 지난 기록과 같은 한눈에 · 흐름 그림
  await page.getByTestId('HX-tab-pain').click()
  await click('주별', true)
  await click('진료 한 장에 넣기')
  await long('X9')
  // X9 ③ 눈여겨볼 기록 · ④ 의사에게 물어볼 것(명세 v4.88): 넣은 것이 있을 때 · X9q 적기 · X9r 빼기
  await page.evaluate(async () => {
    const d = window.__danaDemo
    const person_id = d.app.me
    const recs = await d.store.select('symptom_record', { person_id })
    const pick = async (day, memo, extra) => {
      const r = recs.find((x) => x.local_date === day)
      await d.store.write('symptom_record', { id: r.id, memo, ...extra })
      await d.store.write('visit_sheet_record', {
        id: crypto.randomUUID(),
        person_id,
        record_id: r.id,
        added_at: new Date().toISOString(),
      })
    }
    await pick('2026-11-28', '자다가 깼어요', { duration_min: 120 })
    await pick('2026-12-03', '점심 늦게 먹음')
    await d.store.write('visit_sheet_question', {
      id: crypto.randomUUID(),
      person_id,
      body: '약을 늘린 뒤 낮에 졸려요',
      added_at: new Date().toISOString(),
    })
    d.app.bump()
  })
  await page.getByTestId('X9-picks').waitFor({ timeout: 3000 })
  await page.getByTestId('X9-picks').scrollIntoViewIfNeeded()
  await long('X9i')
  await click('＋ 적기')
  await shot('X9q')
  await page.keyboard.press('Escape')
  await page.mouse.click(195, 60)
  await page.waitForTimeout(200)
  await page.getByTestId('X9-pick').first().click()
  await page.waitForTimeout(200)
  await shot('X9r')
  await click('그대로 둘게요')
  await click('뒤로')
  await click('뒤로').catch(() => undefined)
  await click('홈', true).catch(() => undefined)
})

// ── SC15 약이 끝나 가요(잔여 4건 ①): 내 방에 SC15 카드를 넣어 처방 줄을 찍는다(K 갈래 앞: 내 방은 뒤에서 다시 안 찍음) ──
// 방에는 지난 날 아픈 곳도 남는다(D-1231-01). 위에 줄이 늘면 맨 아래로 내린 자리가 1픽셀 안쪽에서 달라져
// 같은 카드가 기준 그림과 어긋난다 → 이 장면은 지난 날 줄 없이 찍고 되돌린다
const pastPains = (hide) =>
  page.evaluate(async (hide) => {
    const { store, app } = window.__danaDemo
    for (const r of await store.select('symptom_record', { person_id: app.me }, undefined, 500))
      if (String(r.local_date) < '2026-12-07')
        await store.write('symptom_record', { id: r.id, deleted_at: hide ? '2026-12-07T00:00:00Z' : null })
    // 어제 약 물음(명세 v4.136 C1y)도 같다: 오늘 0시에 만든 일정으로 바꿔 두면 묻지 않는다. 끝나면 만든 때를 되돌린다
    window.__planMade ??= {}
    for (const r of await store.select('dose_schedule', { person_id: app.me })) {
      if (hide) window.__planMade[r.id] = r.created_at
      await store.write('dose_schedule', {
        id: r.id,
        created_at: hide ? '2026-12-06T15:00:00Z' : (window.__planMade[r.id] ?? null),
      })
    }
    app.bump()
  }, hide)
await branch('SC15·SC04', async () => {
  await pastPains(true)
  await page.evaluate(async () => {
    const d = window.__danaDemo
    const me = d.app.me
    const room = (await d.store.select('chat_room', { person_id: me, kind: 'yeonami' }))[0]
    if (!room) throw new Error('SC15: 내 방 없음')
    // 내 약 한 묶음(12/7 끝, 처방 14일분) — 와이어프레임 SC15 장면
    const bundle = crypto.randomUUID()
    await d.store.write('med_bundle', {
      id: bundle,
      person_id: me,
      kind: 'bundle',
      name: '11/24 내과',
      status: 'active',
    })
    const meds = [{ id: crypto.randomUUID(), name: 'A약' }]
    await d.store.write('medication', {
      ...meds[0],
      person_id: me,
      bundle_id: bundle,
      is_prn: false,
      prescribed_date: '2026-11-24',
      days_supply: 14,
      ends_date: '2026-12-07',
      remind_before_end: true,
    })
    meds[0].bundle_id = bundle
    await d.store.write('chat_message', {
      id: crypto.randomUUID(),
      person_id: me,
      room_id: room.id,
      sender_kind: 'yeonami',
      kind: 'question',
      scenario_code: 'SC15',
      subject_key: `bundle:${meds[0].bundle_id}`,
      body: `${meds[0].name}이 3일 뒤 끝나요. 다음 약은 어떻게 할까요?`,
      state: 'open',
      quiet: false,
      created_at: new Date().toISOString(),
    })
    d.app.setPerson(me)
    d.app.bump()
  })
  await click('홈', true).catch(() => undefined)
  await talk()
  await page.locator('.room-list button').first().click({ timeout: 3000 })
  await page.waitForTimeout(400)
  await shot('SC15')
  // SC04 새 약은 언제부터(희성님 12/13 결정: 먹는 약봉투가 있을 때 새 약을 넣으면) — 위 묶음을 새 약봉투로 보고 카드를 넣는다
  await page.evaluate(async () => {
    const d = window.__danaDemo
    const me = d.app.me
    const room = (await d.store.select('chat_room', { person_id: me, kind: 'yeonami' }))[0]
    const b = (await d.store.select('med_bundle', { person_id: me, name: '11/24 내과' }))[0]
    await d.store.write('chat_message', {
      id: crypto.randomUUID(),
      person_id: me,
      room_id: room.id,
      sender_kind: 'yeonami',
      kind: 'question',
      scenario_code: 'SC04',
      subject_key: `scenario:SC04:${b.id}`,
      body: '새 약은 언제부터 먹나요?',
      state: 'open',
      quiet: false,
      created_at: new Date(Date.now() + 60_000).toISOString(),
    })
    d.app.bump()
  })
  await page.waitForTimeout(400)
  await shot('SC04')
  await pastPains(false)
  await click('뒤로')
})

// ── 아픈 곳 사진 · 동영상(명세 v4.51 · B4 v4.55): 시험 폰(demoPhone)이 사진 한 장 · 동영상 0:32를 준다. 기록이 늘어 다른 화면 뒤에 둔다 ──
await branch('S1m·S1p·S1v·X7dv', async () => {
  await click('홈', true).catch(() => undefined)
  await talk()
  await page.locator('.room-list button').first().click({ timeout: 3000 })
  await page.waitForTimeout(400)
  // 답을 기다리는 약 물음이 있으면 아래 줄 대신 머리의 '＋ 아픈 곳'
  if (await page.getByTestId('C1-plus').count()) await tid('C1-plus')
  await page
    .getByRole('button', { name: /아픈 곳$/ })
    .first()
    .click({ timeout: 5000 })
  await page.waitForTimeout(300)
  await page.locator('.tiles .tile').first().click({ timeout: 3000 })
  await page.locator('.level5 button, .scale button').nth(1).click({ timeout: 3000 })
  await tid('S1-photo')
  await tid('S1m-photo')
  await tid('S1m-video')
  await page.getByTestId('S1-picked').first().waitFor({ timeout: 5000 })
  await shot('S1m')
  await click('다 골랐어요', true)
  await shot('S1-media')
  await click('기록하기', true)
  await page.getByTestId('media-video').last().waitFor({ timeout: 5000 })
  await shot('C2-media')
  await page.getByTestId('media-photos').last().click()
  await page.waitForTimeout(400)
  await shot('S1p')
  await closeSheet()
  await page.getByTestId('media-video').last().click()
  await page.waitForTimeout(300)
  await shot('S1v')
  await closeSheet()
  await click('뒤로')
  await click('더보기', true)
  await tid('X1-profile')
  await tid('X7p-phone')
  await shot('X7d-media')
  await tid('X7d-album')
  await page.waitForTimeout(300)
  await shot('X7dv')
  await closeSheet()
  await click('뒤로')
  await click('뒤로')
})

// ── 아이 폰(B5) — 이 폰의 사람을 하늘이(아이 폰)로 바꿔 K 화면을 찍는다(맨 끝: 바꾼 뒤 보호자 화면으로 돌아가지 않음) ──
await asGuardian()
await branch('K1·K2·K3·K8·K4·K4p·K5·K6·K7·K10·K2L', async () => {
  // 응원 한 줄은 위 F3 갈래에서 넣었다
  await page.evaluate(() => {
    const d = window.__danaDemo
    const kid = d.app.everybody.find((p) => p.display_name === '하늘이')
    d.app.setMe(kid.id)
    d.app.setPerson(kid.id)
  })
  await page.waitForTimeout(500)
  await shot('K1')
  await tid('K1-start')
  await shot('K2')
  await tid('K2-took')
  await shot('K3')
  await tid('K3-ok')
  await shot('K8')
  await page.getByTestId('K8-grid').getByRole('button').first().click()
  await page.waitForTimeout(300)
  // K4: 위 F3 갈래에서 엄마가 대신 적은 아침 약이 보호자 얼굴(X7c)과 함께 보인다(잔여 4건 ④)
  await shot('K4')
  await tid('K4-plus')
  await shot('K4p')
  await click('닫기', true)
  await tid('K4-hurt')
  await shot('K5')
  await page.locator('[data-testid^="K5-place-"]').nth(1).click()
  await page.waitForTimeout(200)
  await shot('K6')
  await tid('K6-level-c_very')
  await tid('K6-ok')
  await shot('K7')
  await tid('K7-ok')
  await tid('K4-settings')
  await shot('K10')
  await withUpdate('app', 'K10u')
  // K2L: 잠금 화면 알람(캡처용 표시로 다음 회차를 띄움)
  await page.evaluate(() => {
    const d = window.__danaDemo
    localStorage.setItem('dana.demoLock', '1')
    const mom = d.app.everybody.find((p) => p.display_name !== '하늘이' && p.relation === 'self')
    const kid = d.app.everybody.find((p) => p.display_name === '하늘이')
    d.app.setMe(mom.id)
    setTimeout(() => d.app.setMe(kid.id), 100)
  })
  await page.waitForTimeout(600)
  await shot('K2L')
})

// G5e: 챙기던 가족이 기록을 모두 지운 보호자 폰(명세 v4.81). 하늘이와의 연결 줄이 사라진 것처럼 읽게 한다
await branch('G5e', async () => {
  await page.evaluate(() => {
    const d = window.__danaDemo
    localStorage.removeItem('dana.demoLock')
    const mom = d.app.everybody.find((p) => p.display_name !== '하늘이' && p.relation === 'self')
    const { select } = d.store
    const left = d.app.people.left
    d.store.select = async (t, ...a) => (t === 'care_link' ? [] : select(t, ...a))
    d.app.people.left = async () => ({ guardian: true, name: '하늘이' })
    d.back = () => Object.assign(d.store, { select }) && Object.assign(d.app.people, { left })
    d.app.setMe(mom.id)
    d.app.bump()
  })
  await page.waitForTimeout(500)
  await shot('G5e')
  await page.evaluate(() => {
    const d = window.__danaDemo
    d.back()
    localStorage.removeItem('dana.left')
    d.app.bump()
  })
})

// ── S6 많이 아플 때 · 밤(맨 끝: 시각을 밤으로 옮기면 지난 약이 지나간 것으로 바뀌므로) ──
await branch('S6', async () => {
  await page.clock.setFixedTime(new Date('2026-12-07T23:40:00+09:00'))
  await page.evaluate(() => {
    const d = window.__danaDemo
    localStorage.removeItem('dana.demoLock')
    const mom = d.app.everybody.find((p) => p.display_name !== '하늘이' && p.relation === 'self')
    d.app.setMe(mom.id)
    d.app.setPerson(mom.id)
  })
  await page.waitForTimeout(500)
  await talk()
  await page.locator('.room-list button', { hasText: '하늘이' }).first().click({ timeout: 3000 })
  await page.waitForTimeout(400)
  await shot('S6')
})

// ── 어르신 화면(MVP2 묶음 2 · B4 v4.91): 스위치를 켠 새 폰(맨 끝: 새로 열어 앞의 기록이 사라짐) ──
await branch('E0·E1·E1a·E1b·E9·E1n·X6f', async () => {
  await page.clock.setFixedTime(new Date('2026-12-04T10:00:00+09:00'))
  await page.evaluate(() => {
    localStorage.clear()
    localStorage.setItem('dana.switches', '{"elder_ui":true}')
  })
  await fresh()
  for (const x of ['O00-next', 'O01-next', 'O02-next', 'O03-patient', 'O03-next']) await tid(x)
  await page.getByTestId('OP1s-name').fill('하늘이')
  await tid('OP1s-next')
  await page.getByTestId('OP2-year').fill('1948')
  await tid('OP2-chip-female')
  await tid('OP2-next')
  await shot('E0')
  for (const x of ['E0-start', 'OP7-unknown', 'MN1-later', 'OP5a-alone', 'O10-next']) await tid(x)
  await page.waitForTimeout(400)
  await page.evaluate(async () => {
    const { store, app } = window.__danaDemo
    const me = app.me
    const id = () => crypto.randomUUID()
    const row = async (table, r) => {
      const v = { id: id(), person_id: me, ...r }
      await store.write(table, v)
      return v.id
    }
    for (const [slot, fixed_time] of [
      ['morning', '08:30'],
      ['lunch', '12:30'],
      ['dinner', '18:30'],
    ]) {
      const bundle_id = await row('med_bundle', { kind: 'bundle', name: '약', status: 'active' })
      const schedule_id = await row('dose_schedule', {
        bundle_id,
        slot,
        fixed_time,
        starts_date: '2026-12-01',
        ends_date: null,
      })
      for (const name of ['A약', 'B약']) {
        const medication_id = await row('medication', { bundle_id, name, amount: 1, unit: '정' })
        await row('schedule_item', { schedule_id, medication_id, amount: 1 })
      }
    }
    await row('care_link', { guardian_id: id(), guardian_name: '딸', permission: 'manage' })
    await row('visit', { starts_at: '2026-12-11T01:00:00.000Z' })
    for (const c of await store.select('consent', {})) await store.write('consent', { id: c.id, granted: true })
    const [d] = (await store.doses('2026-12-04', me)).sort((a, b) => a.plannedAt.localeCompare(b.plannedAt))
    await store.answer(d.id, 'taken', { personId: me, dose: d, me, takenAt: '2026-12-03T23:41:00.000Z' })
    app.bump()
  })
  await page.waitForTimeout(400)
  await shot('E1')
  await page.clock.setFixedTime(new Date('2026-12-04T12:36:00+09:00'))
  await page.evaluate(() => window.__danaDemo.app.bump())
  await page.waitForTimeout(300)
  await shot('E1a')
  await tid('E1a-taken')
  await shot('E1b')
  await page.getByTestId('E1-fix').nth(1).click()
  await page.waitForTimeout(300)
  await shot('E9')
  await tid('E9-not')
  await shot('E1n')
  await tid('tab-X1')
  await page.getByRole('button', { name: /^화면/ }).first().click()
  await page.waitForTimeout(200)
  await tid('X6-size')
  await tid('X6f-plus')
  await shot('X6f')
})

// 어르신 대화방과 아픈 곳 기록(묶음 3). 가족에게 알리는 일은 서버 몫이라 여기서는 알림 줄을 넣어 준다
await branch('E2L·E2·E2b·E3·E3w·E4·E5·E5m·E7·E2rL·E2r·S5e', async () => {
  await page.evaluate(async () => {
    const { store, app } = window.__danaDemo
    const person_id = app.me
    const [link] = await store.select('care_link', { person_id, guardian_name: '딸' })
    const receiver_id = link.guardian_id
    await store.write('alert_pref', {
      id: crypto.randomUUID(),
      person_id,
      receiver_id,
      kind: 'risk_card',
      enabled: true,
    })
    const say = (body, created_at) =>
      store.write('chat_message', {
        id: crypto.randomUUID(),
        person_id,
        kind: 'cheer',
        sender_kind: 'guardian',
        sender_id: receiver_id,
        body,
        created_at,
      })
    await say('엄마, 아침 약 잘 드셨어요!', '2026-12-04T00:02:00.000Z')
    const lunch = (await store.select('dose_occurrence', { person_id })).find((o) => o.status === 'not_taken')
    if (lunch) await store.write('dose_occurrence', { id: lunch.id }, { delete: true })
    window.__elderSay = say
    app.bump()
  })
  await tid('X6f-back')
  await tid('X6-back')
  // 폰이 잠금 화면 위로 띄울 때 넘기는 것
  const overLock = (what) =>
    page.evaluate((detail) => window.dispatchEvent(new CustomEvent('dana:demoLock', { detail })), what)
  await page.clock.setFixedTime(new Date('2026-12-04T12:30:00+09:00'))
  await overLock(
    await page.evaluate(async () => {
      const { store, app } = window.__danaDemo
      return (await store.doses('2026-12-04', app.me)).find((d) => d.plannedAt.includes('T12:30')).id
    }),
  )
  await page.waitForTimeout(300)
  await shot('E2L')
  await overLock(null)
  await talk()
  await page.waitForTimeout(400)
  await shot('E2')
  await tid('E2-taken')
  await page.clock.setFixedTime(new Date('2026-12-04T13:12:00+09:00'))
  await page.evaluate(() =>
    window.__elderSay('엄마, 저녁에 전화드릴게요', '2026-12-04T04:10:00.000Z').then(window.__danaDemo.app.bump),
  )
  await page.waitForTimeout(400)
  await shot('E2b')
  await page.clock.setFixedTime(new Date('2026-12-04T14:05:00+09:00'))
  await tid('E2b-sick')
  await shot('E3')
  await page.evaluate(() => (document.documentElement.dataset.size = 'xxlarge'))
  await shot('E3w')
  await page.evaluate(() => (document.documentElement.dataset.size = 'xlarge'))
  await page.getByTestId('E3-place').first().click()
  await page.waitForTimeout(200)
  await shot('E4')
  await tid('E4-3')
  await shot('E5')
  // 인터넷이 없는 폰
  await page.evaluate(() => {
    const { store } = window.__danaDemo
    window.__sync = store.sync
    store.sync = async () => false
  })
  await tid('E5-fix')
  await tid('E4-4')
  await page.waitForTimeout(300)
  await shot('E7')
  await page.evaluate(async () => {
    const { store, app } = window.__danaDemo
    store.sync = window.__sync
    const [rec] = await store.select('symptom_record', { person_id: app.me })
    const [link] = await store.select('care_link', { person_id: app.me, guardian_name: '딸' })
    await store.write('chat_message', {
      id: crypto.randomUUID(),
      person_id: app.me,
      kind: 'news',
      sender_kind: 'system',
      subject_key: `alert:risk:${rec.id}:${link.guardian_id}`,
      body: '소식',
      created_at: '2026-12-04T05:05:20.000Z',
    })
    app.bump()
  })
  await page.waitForTimeout(300)
  await shot('E5m')
  await tid('E5-home')
  // 30분 뒤 다시 여쭤보기
  await page.clock.setFixedTime(new Date('2026-12-04T14:35:00+09:00'))
  const painId = await page.evaluate(async () => {
    const { store, app } = window.__danaDemo
    return (await store.select('symptom_record', { person_id: app.me }))[0].id
  })
  await overLock(`recheck:${painId}:1`)
  await page.waitForTimeout(300)
  await shot('E2rL')
  await overLock(null)
  await talk()
  await page.waitForTimeout(400)
  await shot('E2r')
  await page.clock.setFixedTime(new Date('2026-12-04T14:05:00+09:00'))
  await page.locator('.screen .back, [aria-label="뒤로"]').first().click()
  // 딸 폰에서 본 같은 방
  await page.evaluate(async () => {
    const { store, app } = window.__danaDemo
    const mom = app.me
    const [link] = await store.select('care_link', { person_id: mom, guardian_name: '딸' })
    await store.write('person', { id: mom, display_name: '어머니', phone_kind: 'own', large_text: true })
    await store.write('person', { id: link.guardian_id, display_name: '나', phone_kind: 'own', relation: 'self' })
    localStorage.removeItem('dana.look')
    delete document.documentElement.dataset.large
    delete document.documentElement.dataset.size
    app.setMe(link.guardian_id)
    app.setPerson(mom)
    app.bump()
  })
  await page.waitForTimeout(400)
  await tid('tab-C7')
  await page.locator('.room-list button').first().click()
  await page.waitForTimeout(400)
  await shot('S5e')
})

await browser.close()
console.log(`캡처 ${shots.length}장 → ${OUT}`)
if (missed.length) console.error('찍지 못한 화면:\n' + missed.join('\n'))
if (errors.length) console.error('화면 오류:', errors)
if (overflowed.length) console.error(`옆으로 넘치는 화면(${VW}×${VH}): ${overflowed.join(' ')}`)
process.exit(missed.length || errors.length || overflowed.length ? 1 : 0)
