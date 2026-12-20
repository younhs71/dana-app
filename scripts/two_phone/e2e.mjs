// 두 폰 시나리오(12/6 정비 4): 두 폰이 꼭 필요한 흐름만 본다. 나머지 화면은 클라우드의 화면 단위 시험(vitest)이 본다.
//   ① 연결: 엄마 폰 가입(약A · 지금+5분) → 초대 코드 → 하늘이 폰 연결
//   ② 하늘이 폰 '먹었어요' → 엄마 폰에 '먹었어요'
//   ③ 하늘이 폰 아파요 › (첫 곳) › 많이 → 엄마 폰 대화방에 위험 소식
//   ④ 엄마 폰 응원 보내기 → 하늘이 폰에 응원
// 버튼은 화면 ID 이름표(I-003 data-testid '화면ID-역할')로 찾는다. 이름표가 없는 몇 곳만 글자로 찾는다(TEXT 표시).
// 화면마다 할 일을 표(MOM·KID)로 두고, 지금 화면 ID를 읽어 그 줄을 한다. 모르는 화면이면 화면 ID를 남기고 끝낸다.
// 결과는 ::notice::/::error:: 줄과 build/two-phone/*.png. 시간 제한은 run.sh(150초)와 아래 감시 타이머.
const { _android: android } = await import(process.env.DANA_PW_CORE || 'playwright-core')

const [KID, MOM, PKG, OUT] = process.argv.slice(2)
const LIMIT = Number(process.env.DANA_SCENARIO_SEC || 150) * 1000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const t0 = Date.now()
const sec = () => Math.round((Date.now() - t0) / 1000)
let doing = '시작'
const step = (s) => console.log(`::notice::${s} (${sec()}초)`)

// ── 폰 잡기: Playwright 안드로이드 연결(adb)로 앱 WebView 화면을 잡는다
let devices
const phones = {}
async function attach(ph) {
  const wv = await ph.dev.webView({ pkg: PKG }, { timeout: 30000 })
  ph.page = await wv.page()
  ph.page.setDefaultTimeout(10000)
  await ph.page.waitForLoadState('domcontentloaded')
}
/** 앱을 (다시) 연다. 시험 APK엔 푸시가 없어서, 다시 열면 바로 받아 온다 */
async function open(serial, name) {
  doing = `${name} 앱 열기`
  devices ??= await android.devices()
  const d = devices.find((x) => x.serial() === serial)
  if (!d) throw new Error(`${serial} 기기를 못 찾음`)
  await d.shell(`am force-stop ${PKG}`)
  await d.shell(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`)
  // 같은 폰은 같은 객체를 쓴다(다시 열어도 mom·kid 변수가 새 화면을 가리키게)
  const ph = (phones[name] ??= { name, dev: d, page: null })
  ph.dev = d
  await attach(ph)
  await waitScreen(ph, (s) => s !== '', 15000)
  return ph
}

// ── 화면 읽기
const at = (ph) =>
  ph.page
    .evaluate(() => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7) ?? '')
    .catch(() => '')
async function waitScreen(ph, ok, ms = 10000) {
  const end = Date.now() + ms
  for (;;) {
    const s = await at(ph)
    if (ok(s)) return s
    if (Date.now() > end) throw new Error(`화면이 안 바뀜(지금 ${s || '?'})`)
    await sleep(250)
  }
}
const shows = (ph, re, ms = 8000) =>
  ph.page.getByText(re).first().waitFor({ timeout: ms }).then(() => true, () => false)

// ── 누르기 · 적기: 화면 연결이 잠깐 끊기면(WebView 다시 그림) 다시 붙어 한 번 더
async function again(ph, fn) {
  try {
    return await fn()
  } catch (e) {
    if (!/closed|detached/i.test(String(e?.message))) throw e
    console.log(`::warning::${ph.name} 화면 연결이 끊겨 다시 붙음(${doing})`)
    await attach(ph)
    return await fn()
  }
}
const tid = (ph, id) => ph.page.getByTestId(id).first()
/** 이름표로 누르기 */
const tap = (ph, id) => {
  doing = `'${id}' 누르기`
  return again(ph, () => tid(ph, id).click())
}
/** R6 참고: 첫 실행에서 늦게 그려지는 버튼(K1-start) — 보일 때까지 기다리고 화면 안으로 넘긴 뒤 누르기 */
const tapSure = (ph, id) => {
  doing = `'${id}' 누르기(기다림)`
  return again(ph, async () => {
    const el = tid(ph, id)
    await el.waitFor({ state: 'visible', timeout: 30000 })
    await el.scrollIntoViewIfNeeded().catch(() => undefined)
    await el.click({ timeout: 20000 })
  })
}
/** 이름표 + 글자(같은 이름표가 여럿인 Choice) */
const tapIn = (ph, id, text) => {
  doing = `'${id}'(${text}) 누르기`
  return again(ph, () => ph.page.getByTestId(id).filter({ hasText: text }).first().click())
}
/** TEXT: 이름표가 없는 버튼 */
const tapText = (ph, text) => {
  doing = `'${text}' 누르기`
  return again(ph, () => ph.page.getByRole('button', { name: text }).first().click())
}
const fill = (ph, id, value) => {
  doing = `'${id}' 적기`
  return again(ph, () => tid(ph, id).fill(value))
}
/** 눌린 상태가 아니면 누르기(aria-pressed) */
async function press(ph, locator, what) {
  doing = `'${what}' 고르기`
  const el = locator.first()
  if ((await el.getAttribute('aria-pressed').catch(() => null)) !== 'true') await again(ph, () => el.click())
}
async function readCode(ph) {
  doing = '초대 코드 읽기'
  const code = (await ph.page.getByLabel('초대 코드').first().innerText()).replace(/\D/g, '')
  if (code.length !== 6) throw new Error(`초대 코드가 이상함: ${code.length}자리`)
  return code
}
const shot = (ph, n) => ph?.page?.screenshot({ path: `${OUT}/${n}.png` }).catch(() => undefined)

/** 화면 표대로 걷는다: until(화면 ID)가 참이 될 때까지. 한 화면에서 3번 해도 안 넘어가면 실패 */
async function walk(ph, table, until, label) {
  const tries = {}
  for (let i = 0; i < 40; i++) {
    const s = await at(ph)
    if (until(s)) return s
    const fn = table[s]
    if (!fn) {
      // 잠깐 거쳐 가는 화면(예: 잇자마자 보호자 탭이 한 번 그려졌다가 아이 화면으로)은 3초 기다려 본다
      const moved = await waitScreen(ph, (x) => x !== s, 3000).then(() => true, () => false)
      if (moved) continue
      throw new Error(`${label}: 모르는 화면 '${s || '?'}'`)
    }
    tries[s] = (tries[s] ?? 0) + 1
    if (tries[s] > 3) throw new Error(`${label}: 화면 ${s}에서 넘어가지 않음`)
    await fn()
    // 저장 중…처럼 잠깐 머무는 화면이 있어 바뀔 때까지 조금 기다린다(안 바뀌면 다음 바퀴에서 다시)
    await waitScreen(ph, (x) => x !== s, 8000).catch(() => undefined)
  }
  throw new Error(`${label}: 40화면 안에 못 끝냄`)
}

// 약 먹을 시간: 지금 + 5분(KST, 에뮬레이터 시간대) → 하늘이 폰에 바로 '약 먹을 때'(K2)가 뜬다
const soon = (() => {
  const d = new Date(Date.now() + 5 * 60000 + 9 * 3600000)
  const h = d.getUTCHours()
  const m = d.getUTCMinutes()
  return h === 0 && m < 10 ? '23:59' : `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
})()

// ── 감시 타이머: 멈추면 어디서 멈췄는지 남기고 끝낸다(작업 전체 4분 안)
const watchdog = setTimeout(async () => {
  console.log(`::error::두 폰 시험 시간 초과(${Math.round(LIMIT / 1000)}초) — 멈춘 곳: ${doing}`)
  await report().catch(() => undefined)
  process.exit(1)
}, LIMIT - 8000)

async function report() {
  for (const [name, ph] of Object.entries(phones)) {
    if (!ph?.page) continue
    await shot(ph, `fail-${name === '엄마 폰' ? 'mom' : 'kid'}`)
    const s = await at(ph)
    // 그때 화면에 보이던 글(시험 데이터 '하늘이'·'약A'만)
    const text = await ph.page.evaluate(() => document.body.innerText).catch(() => '(못 읽음)')
    console.log(`::error::${name} 화면 ${s || '?'}: ${String(text).replace(/\s+/g, ' ').slice(0, 300)}`)
  }
}

let code = ''
let took0 = false // ②를 했는지
const fails = []
/** 이어서 볼 수 있는 실패: 적어 두고 계속 */
const soft = (m) => {
  fails.push(m)
  console.log(`::error::${m}`)
}
try {
  // ① 엄마 폰: 보호자로 가입 → 하늘이(아이) 등록 → 약A · 지금+5분 → 아이 폰 초대 코드
  const mom = await open(MOM, '엄마 폰')
  const intro = {
    O00: () => tap(mom, 'O00-next'),
    O01: () => tap(mom, 'O01-next'),
    O02: () => tap(mom, 'O02-next'),
  }
  const MOMS = {
    ...intro,
    O03: async () => {
      await tap(mom, 'O03-guardian')
      await tap(mom, 'O03-next')
    },
    OG1: async () => {
      await press(mom, mom.page.getByTestId('OG1-choice').filter({ hasText: '새로 등록' }), '가족을 새로 등록')
      await tap(mom, 'OG1-next')
    },
    OGN: async () => {
      await press(mom, mom.page.getByTestId('OGN-choice').filter({ hasText: '아이 폰' }), '아이')
      await tap(mom, 'OGN-next')
    },
    OP1: async () => {
      await fill(mom, 'OP1-name', '하늘이')
      await tap(mom, 'OP1-next')
    },
    OP2: async () => {
      await tap(mom, 'OP2-chip-female') // 성별 필수(12/19)
      await tap(mom, 'OP2-next') // 태어난 해: 아이 기본값(14세 미만)
    },
    OP4: async () => {
      await press(mom, mom.page.locator('[data-testid="screen-OP4"] button.agree'), '법정대리인') // TEXT 없음: 모양으로
      await press(mom, tid(mom, 'OP4-chip-엄마'), '엄마')
      await tap(mom, 'OP4-next')
    },
    OP7: () => tapText(mom, /아직 몰라요/), // TEXT
    OP9: () => tap(mom, 'OP9-next'), // 약 등록하러 가기
    OM1: () => tapIn(mom, 'OM1-choice', '직접 적기'),
    OM3: async () => {
      await fill(mom, 'OM3-more', '약A')
      await tapText(mom, '약 더 넣기') // TEXT(입력 칸이 아닌 버튼)
      await tap(mom, 'OM3-next')
    },
    OM4: async () => {
      doing = `약 시각 ${soon} 적기`
      await again(mom, () => mom.page.locator('[data-testid^="O08-time-"]').first().fill(soon))
      await tap(mom, 'OM4-next')
    },
    O08: () => tapText(mom, '알림 없이 계속'), // TEXT
    O09: () => tapText(mom, '나중에 할게요'), // TEXT
    OP5a: async () => {
      await press(mom, mom.page.locator('[data-testid="screen-OP5a"] button.agree.all'), '모두 동의해요')
      await tap(mom, 'OP5a-next')
    },
    OP11: () => tapText(mom, '나중에 할게요'), // TEXT 가족(보호자) 초대는 건너뜀
    OF1: async () => {
      if (!code) {
        await tapText(mom, /카카오톡으로 보내기/) // TEXT
        code = await readCode(mom)
        await shot(mom, '1-mom-invite')
      }
      await tap(mom, 'OF1-next')
    },
    O10: () => tap(mom, 'O10-next'),
    // 설계 v4.1 R-03 · R-04: 보호자 이름(OGM) → 알림 미리보기 한 장(OG8, OG9 합침) → 준비 완료
    OGM: async () => {
      await fill(mom, 'OGM-name', '서연')
      await tap(mom, 'OGM-next')
    },
    OG8: () => tapText(mom, '알림 없이 계속'), // TEXT
    OG10: () => tap(mom, 'OG10-next'),
  }
  const inShell = async (ph) => (await ph.page.getByTestId(/^tab-/).count().catch(() => 0)) > 0
  await walk(mom, MOMS, (s) => !(s in MOMS) && s !== '', '엄마 폰 가입')
  await tapText(mom, '알았어요').catch(() => undefined) // C7a 안내가 있으면
  if (!(await inShell(mom))) throw new Error(`엄마 폰 가입 뒤 탭 화면이 아님(${await at(mom)})`)
  if (!code) throw new Error('엄마 폰 가입 중 아이 폰 초대 코드를 못 받음(OF1을 지나지 않음)')
  step(`① 엄마 폰 가입 · 약A ${soon} · 초대 코드`)

  // ① 하늘이 폰: 코드로 잇기
  const kid = await open(KID, '하늘이 폰')
  const KIDS = {
    O00: () => tap(kid, 'O00-next'),
    O01: () => tap(kid, 'O01-next'),
    O02: () => tap(kid, 'O02-next'),
    // 명세 v4.21: '초대를 받았어요' 칸 삭제 — 아이 · 환자 폰 코드는 환자예요 › OP1s '가족이 먼저 나를 등록했어요'(OG2p)
    O03: async () => {
      await tap(kid, 'O03-patient')
      await tap(kid, 'O03-next')
    },
    OP1s: () => tap(kid, 'OP1s-registered'),
    OG2p: async () => {
      await fill(kid, 'OG2p-code', code)
      await tap(kid, 'OG2p-next')
    },
    K1: () => tapSure(kid, 'K1-start'),
  }
  await walk(kid, KIDS, (s) => s === 'K2' || s === 'K4', '하늘이 폰 연결')
  step('① 하늘이 폰 연결')

  // ② 하늘이 폰 먹었어요(약이 막 받아졌으면 K2가 조금 늦게 뜰 수 있어 한 번 다시 연다)
  //    안 되면 실패로 적고 ③④는 계속 본다(한 번에 여러 결함을 찾게)
  if ((await at(kid)) !== 'K2') {
    await sleep(2000)
    if ((await at(kid)) !== 'K2') await open(KID, '하늘이 폰')
  }
  const k2 = await waitScreen(kid, (s) => s === 'K2', 8000).then(() => true, () => false)
  if (k2) {
    await tap(kid, 'K2-took')
    await waitScreen(kid, (s) => s === 'K3')
    await tap(kid, 'K3-ok')
    // 약 때가 먼저 오면 K2가 첫 인사(K1)보다 앞선다 → 답한 뒤 K1이 나올 수 있음
    if ((await waitScreen(kid, (s) => s === 'K4' || s === 'K1')) === 'K1') {
      await tapSure(kid, 'K1-start')
      await waitScreen(kid, (s) => s === 'K4')
    }
    took0 = true
    step('② 하늘이 폰 먹었어요')
  } else {
    const t = await kid.page.evaluate(() => document.body.innerText).catch(() => '')
    soft(`② 하늘이 폰에 '약 먹을 때'(K2)가 안 뜸(약A ${soon}) — 화면 ${await at(kid)}: ${t.replace(/\s+/g, ' ').slice(0, 80)}`)
  }

  // ③ 하늘이 폰 아파요 › 첫 곳 › 많이
  await tap(kid, 'K4-hurt')
  await waitScreen(kid, (s) => s === 'K5')
  doing = "'K5-place-*'(첫 곳) 누르기"
  await again(kid, () => kid.page.locator('[data-testid^="K5-place-"]').first().click())
  await waitScreen(kid, (s) => s === 'K6')
  await tap(kid, 'K6-level-c_much')
  await waitScreen(kid, (s) => s === 'K7')
  await shot(kid, '2-kid-sent')
  await tap(kid, 'K7-ok')
  step('③ 하늘이 폰 아파요(많이) 보냄')

  // ②③ 엄마 폰: 다시 열어 받아 오고 하늘이 대화방에서 '먹었어요' · '많이 아파요' 확인
  let seen = false
  let took = false
  for (let i = 0; i < 3 && !seen; i++) {
    if (i) await sleep(2000)
    await open(MOM, '엄마 폰')
    await tap(mom, 'tab-C7')
    await waitScreen(mom, (s) => s === 'C7')
    // 대화 목록의 하늘이 방 줄 '오늘 약 n/m'에서 n이 1 이상이면 먹었어요가 받아진 것
    const list = await mom.page.evaluate(() => document.body.innerText).catch(() => '')
    took = took || /하늘이[^\n]*\n?[^\n]*오늘 약 [1-9]\d*\//.test(list)
    doing = '하늘이 대화방 열기'
    await again(mom, () => mom.page.getByRole('button', { name: /하늘이/ }).first().click())
    await waitScreen(mom, (s) => s === 'C1')
    seen = await shows(mom, /많이 아파요/, 6000)
  }
  await shot(mom, '3-mom-news')
  if (!seen) throw new Error("엄마 폰 대화방에 '많이 아파요' 소식이 안 보임")
  step(`②③ 엄마 폰 소식: 많이 아파요${took ? ' · 오늘 약 먹었어요' : ''}`)
  if (took0 && !took) soft("② 엄마 폰 대화 목록의 하늘이 '오늘 약'이 0으로 남음(먹었어요가 안 받아짐)")

  // ④ 엄마 폰 응원 → 하늘이 폰
  if ((await at(mom)) !== 'C1') {
    await tap(mom, 'tab-C7')
    await again(mom, () => mom.page.getByRole('button', { name: /하늘이/ }).first().click())
    await waitScreen(mom, (s) => s === 'C1')
  }
  await tapText(mom, '응원 보내기') // TEXT
  await waitScreen(mom, (s) => s === 'F3')
  await tapText(mom, '힘내자') // TEXT 기본 응원 문구
  const sent = await mom.page.locator('.bubble').filter({ hasText: '힘내자' }).first().waitFor({ timeout: 5000 }).then(() => true, () => false)
  if (!sent) throw new Error('엄마 폰 응원이 방(말풍선)에 안 보임')
  await open(KID, '하늘이 폰')
  const k8 = await waitScreen(kid, (s) => s === 'K8', 8000).then(() => true, () => false)
  if (!k8 || !(await shows(kid, /힘내자/, 3000))) throw new Error('하늘이 폰에 엄마 응원이 안 뜸(K8)')
  await shot(kid, '4-kid-cheer')
  step('④ 엄마 응원 → 하늘이 폰')
  doing = '끝'
  if (fails.length) throw new Error(`${fails.length}가지 실패(위 줄)`)
  step('✅ 두 폰 시험 통과')
} catch (e) {
  console.log(`::error::두 폰 시험 실패(${doing}) — ${String(e?.message ?? e).split('\n')[0].slice(0, 200)}`)
  await report()
  process.exitCode = 1
} finally {
  clearTimeout(watchdog)
  for (const d of devices ?? []) await d.close().catch(() => undefined)
}
