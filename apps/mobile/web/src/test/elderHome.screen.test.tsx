// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Shell } from '../App'
import { AppProvider } from '../app/context'
import { elderAnswer, saveElderAnswer } from '../app/elder'
import { noteSwitches } from '../app/switches'
import { saveFamily, localSet } from '../data/localPrefs'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { Display } from '../screens/Display'
import { Home } from '../screens/Home'
import { Onboarding } from '../screens/Onboarding'
import { DEFAULT_LOOK, getLook, setLook } from '../ui/look'
import { getTextSize, setTextSize } from '../ui/textSize'
import { makeCtx, renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 어르신 폰 묶음 2(켜기와 홈): docs/다나_테스트시나리오_어르신폰_v4.1.csv의 E0 · E1 · E9 · X6f */
const flush = (ms = 60) => act(async () => void (await settle(ms)))
const tap = async (t: string | Element) => {
  await act(async () => void fireEvent.click(typeof t === 'string' ? screen.getByTestId(t) : t))
  await flush()
}
const id = (t: string) => screen.getByTestId(t)
const none = (t: string) => expect(screen.queryByTestId(t)).toBeNull()

async function med(ctx: Ctx, me: string, time: string, names = ['A약']) {
  const b = newId()
  const s = newId()
  await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: `${time} 묶음`, status: 'active' })
  await ctx.store.write('dose_schedule', {
    id: s,
    person_id: me,
    bundle_id: b,
    slot: null,
    fixed_time: time,
    starts_date: todayIso(),
    ends_date: null,
  })
  for (const name of names) {
    const m = newId()
    await ctx.store.write('medication', { id: m, person_id: me, bundle_id: b, name, amount: 1, unit: '정' })
    await ctx.store.write('schedule_item', { id: newId(), person_id: me, schedule_id: s, medication_id: m, amount: 1 })
  }
}
const guardian = (ctx: Ctx, me: string, name = '딸') =>
  ctx.store.write('care_link', {
    id: newId(),
    person_id: me,
    guardian_id: 'g1',
    guardian_name: name,
    permission: 'manage',
  })
const large = () => {
  setLook({ large: true })
  saveElderAnswer('large')
}
const homeProps = () => ({ tab: vi.fn(), addMed: vi.fn(), openRoom: vi.fn(), go: vi.fn(), sheet: vi.fn() })
async function home(ctx: Ctx, me: string) {
  const p = homeProps()
  renderWith(<Home {...p} />, ctx, me, me)
  await flush(120)
  return p
}
const shell = async (ctx: Ctx, me: string, firstTime = false) => {
  render(
    <AppProvider store={ctx.store} people={memoryPeople(ctx.store, ctx.me)} invites={ctx.invites} me={me} person={me}>
      <Shell firstTime={firstTime} />
    </AppProvider>,
  )
  await flush(120)
}
const setting = async (ctx: Ctx, me: string) => (await ctx.store.select('person_setting', { person_id: me }))[0]

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 4, 12, 36) })
  setLook({ ...DEFAULT_LOOK })
  setTextSize('normal')
  noteSwitches({ elder_ui: true })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  setLook({ ...DEFAULT_LOOK })
  setTextSize('normal')
})

describe('E1 어르신 홈', () => {
  it('스위치가 꺼졌으면 크게 보기를 켠 폰도 지금 홈(H1)', async () => {
    noteSwitches({ elder_ui: false })
    large()
    const { ctx, me } = await selfCtx(1945)
    await home(ctx, me)
    expect(id('screen-H1')).toBeTruthy()
    none('screen-E1')
  })

  it('UT-ELD-E1-02 · E1a-02 · E1b: 회차마다 한 줄, 먹었어요를 누르면 ✓와 누른 시각 · 고치기', async () => {
    large()
    const { ctx, me } = await selfCtx(1945)
    await med(ctx, me, '18:30')
    await med(ctx, me, '12:30', ['A약', 'B약'])
    await home(ctx, me)
    expect(id('screen-E1').textContent).toContain('12월 4일 금요일')
    expect(id('E1a-due').textContent).toContain('드셨어요?')
    expect(id('E1a-due').textContent).toContain('오후 12:30 · A약 1정 · B약 1정')
    none('E1a-missed')
    expect(id('E1-dose').textContent).toContain('오후 6:30 · 시간이 되면 알려 드려요')
    await tap('E1a-taken')
    none('E1a-due')
    const rows = screen.getAllByTestId('E1-dose')
    expect(rows[0].textContent).toContain('오후 12:36에 드셨어요')
    expect(rows[0].querySelector('[data-testid="E1-fix"]')).toBeTruthy()
  })

  it('UT-ELD-E1a-06: 빠르게 두 번 눌러도 기록은 하나', async () => {
    large()
    const { ctx, me } = await selfCtx(1945)
    await med(ctx, me, '12:30')
    await home(ctx, me)
    const answer = vi.spyOn(ctx.store, 'answer')
    const b = id('E1a-taken')
    await act(async () => {
      fireEvent.click(b)
      fireEvent.click(b)
    })
    await flush()
    expect(answer).toHaveBeenCalledTimes(1)
  })

  it('UT-ELD-E1a-03 · 04: 뒤로 미루는 분은 다시 알림 간격을 따른다', async () => {
    large()
    await localSet('again_min', '30')
    const { ctx, me } = await selfCtx(1945)
    await med(ctx, me, '12:30')
    await home(ctx, me)
    expect(id('E1a-later').textContent).toBe('30분 뒤에')
    await tap('E1a-later')
    none('E1a-due')
    expect(id('E1-dose').textContent).toContain('오후 1:06에 다시 알려 드려요')
  })

  it('UT-ELD-E1a-05: 답하지 않은 아침 약도 답할 수 있는 채로 남는다', async () => {
    large()
    const { ctx, me } = await selfCtx(1945)
    await med(ctx, me, '08:00')
    await med(ctx, me, '12:30')
    await home(ctx, me)
    expect(screen.getAllByTestId('E1a-due')).toHaveLength(2)
    expect(screen.getAllByTestId('E1a-missed')).toHaveLength(1)
    expect(screen.getAllByTestId('E1a-due')[0].textContent).toContain('기록이 아직 없어요')
  })

  it('UT-ELD-E1n-02 · E9: 안 먹어요 → 안 드셨어요, 고치기에서 먹었어요로 바꿈', async () => {
    large()
    const { ctx, me } = await selfCtx(1945)
    await med(ctx, me, '12:30')
    await home(ctx, me)
    await tap('E1a-skip')
    // 시험 저장소는 쓴 사람을 'local'로 적으므로 본인으로 맞춘다
    const o = (await ctx.store.select('dose_occurrence', { person_id: me }))[0]
    await ctx.store.write('dose_occurrence', { id: o.id, entered_by: me, entered_via: 'self' })
    cleanup()
    await home(ctx, me)
    expect(id('E1-dose').textContent).toContain('안 드셨어요')
    await tap('E1-fix')
    expect(id('screen-E9').textContent).toContain('내가 기록했어요')
    expect(id('E9-time').textContent).toBe('먹었어요로 바꾸기')
    none('E9-not')
  })

  it('E9: 가족이 대신 적은 약은 누가 적었는지 보이고, 안 먹었어요로 바꿀 수 있다', async () => {
    large()
    const { ctx, me } = await selfCtx(1945)
    await guardian(ctx, me)
    await med(ctx, me, '12:30')
    const d = (await ctx.store.doses(todayIso(), me))[0]
    await ctx.store.answer(d.id, 'taken', { personId: me, dose: d, me })
    await ctx.store.write('dose_occurrence', { id: d.id, entered_by: 'g1', entered_via: 'guardian' })
    await home(ctx, me)
    await tap('E1-fix')
    expect(id('screen-E9').textContent).toContain('딸이 대신 기록했어요')
    await tap('E9-not')
    none('screen-E9')
    expect(id('E1-dose').textContent).toContain('안 드셨어요')
  })

  it('UT-ELD-E1-03: 적은 약이 없으면 말과 약 추가 버튼', async () => {
    large()
    const { ctx, me } = await selfCtx(1945)
    const p = await home(ctx, me)
    expect(id('E1-empty').textContent).toContain('아직 적은 약이 없어요')
    await tap('E1-empty-go')
    expect(p.addMed).toHaveBeenCalled()
  })

  it('UT-ELD-E1-05 · 06 · 07: 전화 버튼 — 번호 없음 · 가족도 없음 · 번호 하나 · 둘', async () => {
    large()
    const { ctx, me } = await selfCtx(1945)
    await home(ctx, me)
    none('E1-call')
    cleanup()
    await guardian(ctx, me)
    const p = await home(ctx, me)
    expect(id('E1-call').textContent).toBe('딸에게 전화')
    await tap('E1-call')
    expect(p.go).toHaveBeenCalledWith('phones')
    await act(() => saveFamily(me, [{ name: '아들', tel: '01000000001' }]))
    await flush()
    expect(id('E1-call').getAttribute('href')).toBe('tel:01000000001')
    expect(id('E1-call').textContent).toBe('아들에게 전화')
    await act(() =>
      saveFamily(me, [
        { name: '아들', tel: '01000000001' },
        { name: '딸', tel: '01000000002' },
      ]),
    )
    await flush()
    await tap('E1-call')
    expect(id('screen-X7b')).toBeTruthy()
  })

  it('UT-ELD-E1-08: 진료가 있으면 줄 → 진료 한 장, 없으면 줄이 없음', async () => {
    large()
    const { ctx, me } = await selfCtx(1945)
    await home(ctx, me)
    none('E1-visit')
    cleanup()
    const v = newId()
    await ctx.store.write('visit', { id: v, person_id: me, starts_at: new Date(2026, 11, 11, 10, 0).toISOString() })
    const p = await home(ctx, me)
    expect(id('E1-visit').textContent).toContain('진료 12월 11일 (금)')
    expect(id('E1-visit').textContent).toContain('7일 남음')
    await tap('E1-visit')
    expect(p.sheet).toHaveBeenCalledWith(v)
  })

  it('UT-ELD-E1-09: 듣기는 누를 때만 읽고, 시각을 시 · 분으로 읽는다', async () => {
    const said: string[] = []
    vi.stubGlobal('speechSynthesis', { speak: (u: { text: string }) => said.push(u.text) })
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        text: string
        constructor(t: string) {
          this.text = t
        }
      },
    )
    large()
    const { ctx, me } = await selfCtx(1945)
    await med(ctx, me, '18:30')
    await home(ctx, me)
    expect(said).toEqual([])
    await tap('E1-listen')
    expect(said).toHaveLength(1)
    expect(said[0]).toContain('오후 6시 30분')
    vi.unstubAllGlobals()
  })
})

describe('E0 화면 크기 고르기', () => {
  it('UT-ELD-E0-06 · 03: 전부터 크게 보기를 켠 폰은 한 번 묻고, 크게를 고르면 어르신 홈 · 글자 130% · 전체 화면 알람', async () => {
    setLook({ large: true })
    const { ctx, me } = await selfCtx(1990)
    await shell(ctx, me)
    expect(id('screen-E0')).toBeTruthy()
    expect(getTextSize()).toBe('normal')
    expect(elderAnswer()).toBeNull()
    await tap('E0-start')
    expect(id('screen-E1')).toBeTruthy()
    expect(getTextSize()).toBe('xlarge')
    expect(document.documentElement.dataset.elder).toBe('')
    expect(await setting(ctx, me)).toMatchObject({ text_size: 'xlarge', fullscreen_alarm: true })
    cleanup()
    await shell(ctx, me)
    none('screen-E0')
  })

  it('아이폰은 어른 화면 하나: 크게를 골라도 보통 홈에 글자만 130% (APP-IOS-09)', async () => {
    Object.defineProperty(window, 'webkit', { value: { messageHandlers: { bridge: {} } }, configurable: true })
    try {
      setLook({ large: true })
      const { ctx, me } = await selfCtx(1945)
      await shell(ctx, me)
      expect(id('screen-E0').textContent).toContain('글자 크기')
      await tap('E0-start')
      expect(id('screen-H1')).toBeTruthy()
      none('screen-E1')
      expect(getTextSize()).toBe('xlarge')
      expect(document.documentElement.dataset.elder).toBeUndefined()
    } finally {
      Reflect.deleteProperty(window, 'webkit')
    }
  })

  it('UT-ELD-E0-04: 보통 크기를 고르면 보통 화면, 전체 화면 알람은 그대로', async () => {
    setLook({ large: true })
    const { ctx, me } = await selfCtx(1945)
    await shell(ctx, me)
    await tap('E0-normal')
    await tap('E0-start')
    expect(id('screen-H1')).toBeTruthy()
    expect(getLook().large).toBe(false)
    expect((await setting(ctx, me))?.fullscreen_alarm ?? null).toBeNull()
  })

  it('UT-ELD-E0-05 · 07: 어르신으로 등록돼 처음 연 폰은 묻고, 고르지 않고 끄면 다시 묻는다', async () => {
    const { ctx, me } = await selfCtx(1946)
    await shell(ctx, me, true)
    expect(id('screen-E0')).toBeTruthy()
    cleanup()
    await shell(ctx, me)
    expect(id('screen-E0')).toBeTruthy()
  })

  it('쓰던 75세 이상 폰(크게 보기 끔) · 74세 이하 새 폰은 묻지 않는다', async () => {
    const a = await selfCtx(1945)
    await shell(a.ctx, a.me)
    none('screen-E0')
    cleanup()
    const b = await selfCtx(1960)
    await shell(b.ctx, b.me, true)
    none('screen-E0')
  })

  it('보호자 폰은 크게 보기를 켜도 묻지 않고 화면도 그대로', async () => {
    setLook({ large: true })
    const { ctx, me } = await selfCtx(1945)
    const kid = newId()
    await ctx.store.write('person', { id: kid, display_name: '하늘이', relation: 'child', phone_kind: 'none' })
    await ctx.store.write('care_link', { id: newId(), person_id: kid, guardian_id: me, permission: 'manage' })
    await shell(ctx, me)
    none('screen-E0')
    none('screen-E1')
  })

  it('UT-ELD-E0-02: 가입 중 75세 이상이면 태어난 해 바로 뒤에 묻고, 크게 보기가 미리 골라져 있다', async () => {
    const ctx = makeCtx()
    renderWith(<Onboarding onDone={vi.fn()} link={null} />, ctx)
    const born = async (year: number) => {
      await act(async () => void fireEvent.change(id('OP2-year'), { target: { value: String(year) } }))
      await tap('OP2-chip-female')
      await tap('OP2-next')
    }
    for (const x of ['O00-next', 'O01-next', 'O02-next', 'O03-patient', 'O03-next', 'OP1s-chip-첫째', 'OP1s-next'])
      await tap(x)
    await born(1952) // 74세
    none('screen-E0')
    await tap('OP7-back')
    await born(1951) // 75세
    expect(id('E0-large').getAttribute('aria-checked')).toBe('true')
    await tap('E0-start')
    expect([getLook().large, getTextSize()]).toEqual([true, 'xlarge'])
    for (const x of ['OP7-unknown', 'MN1-later', 'OP5a-alone']) await tap(x)
    const me = (await ctx.store.select('person', {}))[0]
    expect(me.large_text).toBe(true)
    expect(await setting(ctx, String(me.id))).toMatchObject({ text_size: 'xlarge', fullscreen_alarm: true })
  })
})

describe('X6 · X6f 크게 보기와 글자 크기', () => {
  it('X6: 크기를 잇달아 눌러도 설정 줄은 하나이고 마지막에 고른 크기가 남는다', async () => {
    const { ctx, me } = await selfCtx(1990)
    renderWith(<Display onBack={vi.fn()} />, ctx, me, me)
    await flush()
    act(() => {
      fireEvent.click(id('X6-chip-size-xlarge'))
      fireEvent.click(id('X6-chip-size-normal'))
    })
    await flush()
    const rows = await ctx.store.select('person_setting', { person_id: me })
    expect(rows.map((r) => r.text_size)).toEqual(['normal'])
  })

  it('X6f: 150%까지 고르고 [이 크기로 보기]를 눌러야 바뀐다', async () => {
    large()
    setTextSize('xlarge')
    const { ctx, me } = await selfCtx(1945)
    renderWith(<Display onBack={vi.fn()} />, ctx, me, me)
    await flush()
    await tap('X6-size')
    expect(id('X6f-now').textContent).toBe('130%')
    await tap('X6f-plus')
    expect((id('X6f-plus') as HTMLButtonElement).disabled).toBe(true)
    expect(getTextSize()).toBe('xlarge')
    await tap('X6f-ok')
    expect(getTextSize()).toBe('xxlarge')
    expect(document.documentElement.dataset.size).toBe('xxlarge')
    expect((await setting(ctx, me)).text_size).toBe('xxlarge')
  })

  it('크게 보기를 끄면 보통 화면 · 보통 글자, 켜면 다시 묻지 않고 바로', async () => {
    large()
    setTextSize('xxlarge')
    const { ctx, me } = await selfCtx(1945)
    renderWith(<Display onBack={vi.fn()} />, ctx, me, me)
    await flush()
    const sw = () => screen.getByRole('switch', { name: /크게 보기/ })
    await tap(sw())
    expect([getLook().large, getTextSize(), elderAnswer()]).toEqual([false, 'normal', 'normal'])
    expect(id('X6-chip-size-normal')).toBeTruthy()
    await tap(sw())
    expect([getLook().large, getTextSize(), elderAnswer()]).toEqual([true, 'xlarge', 'large'])
  })

  it('스위치가 꺼졌으면 크게 보기만 바뀐다(글자 · 알람 그대로)', async () => {
    noteSwitches({ elder_ui: false })
    const { ctx, me } = await selfCtx(1945)
    renderWith(<Display onBack={vi.fn()} />, ctx, me, me)
    await flush()
    await tap(screen.getByRole('switch', { name: /크게 보기/ }))
    expect([getLook().large, getTextSize(), elderAnswer()]).toEqual([true, 'normal', null])
    expect(await setting(ctx, me)).toBeUndefined()
  })
})

describe('D-1226-70 앱을 막 켜 폰 DB 읽기가 늦을 때', () => {
  /** 표 하나하나의 읽기를 열어 줄 때까지 붙잡는다 */
  function hold(ctx: Ctx, late: (what: string) => boolean) {
    let open = () => {}
    const gate = new Promise<void>((r) => (open = r))
    const { select, doses } = ctx.store
    ctx.store.select = async (t, ...a) => (late(t) && (await gate), select.call(ctx.store, t, ...a))
    ctx.store.doses = async (...a) => (late('doses') && (await gate), doses.apply(ctx.store, a))
    return () => act(async () => void open())
  }
  const said = () => document.body.textContent ?? ''
  const NO = /약이 없어요|약을 적어 주세요|0\/0/

  for (const [name, big] of [
    ['어르신 홈', true],
    ['보통 홈', false],
  ] as const)
    it(`${name}: 약이 있으면 읽는 동안 "약이 없어요" · [약 추가]를 보이지 않는다`, async () => {
      const { ctx, me } = await selfCtx()
      if (big) large()
      await med(ctx, me, '23:59')
      const open = hold(ctx, (t) => t !== 'person' && t !== 'care_link')
      await home(ctx, me)
      expect(said()).not.toMatch(NO)
      expect(screen.queryByText('약 추가')).toBeNull()
      await open()
      await flush(120)
      expect(said()).not.toMatch(NO)
      expect(said()).toContain('밤 약')
    })

  it('오늘 약은 없지만 적은 약이 있는 사람: 약 목록을 읽기 전에 [약 추가]를 권하지 않는다', async () => {
    const { ctx, me } = await selfCtx()
    large()
    await ctx.store.write('medication', { id: newId(), person_id: me, name: 'A약', amount: 1, unit: '정' })
    const open = hold(ctx, (t) => t === 'medication')
    await home(ctx, me)
    none('E1-empty')
    await open()
    await flush(120)
    expect(id('E1-empty').textContent).toBe('오늘 먹을 약이 없어요')
  })
})
