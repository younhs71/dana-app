// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Shell } from '../App'
import { AppProvider } from '../app/context'
import { saveElderAnswer } from '../app/elder'
import { howMuch, saysPain } from '../app/placeWords'
import { noteSwitches } from '../app/switches'
import { familyOf, localGet, ownPhoneOf, saveFamily } from '../data/localPrefs'
import { memoryPeople } from '../data/people'
import { writeLine } from '../data/recordLines'
import { newId, todayIso } from '../data/store'
import { markMovePending } from '../data/transfers'
import { AlarmFull } from '../screens/AlarmFull'
import { ChatRoom } from '../screens/ChatRoom'
import { ElderPainAlarm } from '../screens/ElderAlarm'
import { DEFAULT_LOOK, setLook } from '../ui/look'
import { setTextSize } from '../ui/textSize'
import { makeCtx, phoneBack, renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 어르신 폰 묶음 3(대화방과 아픈 곳 기록): docs/다나_테스트시나리오_어르신폰_v4.1.csv의 E2 ~ E7 · S5e */
const flush = (ms = 60) => act(async () => void (await settle(ms)))
const tap = async (t: string | Element) => {
  await act(async () => void fireEvent.click(typeof t === 'string' ? screen.getByTestId(t) : t))
  await flush()
}
const id = (t: string) => screen.getByTestId(t)
const none = (t: string) => expect(screen.queryByTestId(t)).toBeNull()

async function med(ctx: Ctx, me: string, time: string, names = ['A약']) {
  const [bundle_id, schedule_id] = [newId(), newId()]
  await ctx.store.write('med_bundle', { id: bundle_id, person_id: me, name: time, status: 'active' })
  await ctx.store.write('dose_schedule', {
    id: schedule_id,
    person_id: me,
    bundle_id,
    slot: time < '11' ? 'morning' : 'lunch',
    fixed_time: time,
    starts_date: todayIso(),
    ends_date: null,
  })
  for (const name of names) {
    const medication_id = newId()
    await ctx.store.write('medication', { id: medication_id, person_id: me, bundle_id, name, amount: 1, unit: '정' })
    await ctx.store.write('schedule_item', { id: newId(), person_id: me, schedule_id, medication_id, amount: 1 })
  }
}
/** 알림을 받는 딸 */
async function daughter(ctx: Ctx, me: string, alerts = true) {
  await ctx.store.write('care_link', {
    id: newId(),
    person_id: me,
    guardian_id: 'g1',
    guardian_name: '딸',
    permission: 'manage',
  })
  await ctx.store.write('alert_pref', {
    id: newId(),
    person_id: me,
    receiver_id: 'g1',
    kind: 'risk_card',
    enabled: alerts,
  })
}
/** 서버처럼: 받은 4단계 이상 기록을 딸에게 알린 줄을 남긴다 */
const server = (ctx: Ctx, me: string) =>
  vi.spyOn(ctx.store, 'sync').mockImplementation(async () => {
    for (const r of await ctx.store.select('symptom_record', { person_id: me })) {
      const key = `alert:risk:${r.id}:g1`
      if (Number(r.severity) < 4 || (await ctx.store.select('chat_message', { subject_key: key })).length) continue
      await ctx.store.write('chat_message', {
        id: newId(),
        person_id: me,
        kind: 'news',
        sender_kind: 'system',
        subject_key: key,
        body: '소식',
        created_at: new Date().toISOString(),
      })
    }
    return true
  })
const shell = async (ctx: Ctx, me: string) => {
  render(
    <AppProvider store={ctx.store} people={memoryPeople(ctx.store, ctx.me)} invites={ctx.invites} me={me} person={me}>
      <Shell firstTime={false} />
    </AppProvider>,
  )
  await flush(120)
}
const room = async (ctx: Ctx, me: string, person = me) => {
  const go = vi.fn()
  renderWith(<ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={go} />, ctx, me, person)
  await flush(150)
  return go
}
const records = (ctx: Ctx, me: string) => ctx.store.select('symptom_record', { person_id: me })
const place = (name: string) => screen.getAllByTestId('E3-place').find((b) => b.textContent === name)!
/** 홈 → 몸이 불편해요 → 곳 → 세기 */
const sick = async (name: string, level: number) => {
  await tap('E1-sick')
  await tap(place(name))
  await tap(`E4-${level}`)
}

let ctx: Ctx
let me: string
beforeEach(async () => {
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 4, 14, 5) })
  setTextSize('normal')
  noteSwitches({ elder_ui: true })
  const c = await selfCtx(1945)
  ctx = c.ctx
  me = c.me
  setLook({ ...DEFAULT_LOOK, large: true })
  saveElderAnswer('large')
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  setLook({ ...DEFAULT_LOOK })
})

describe('E3 · E4 몸 상태 기록', () => {
  it('UT-ELD-E3-02 · E4-02: 여덟 칸, 두 번 눌러 바로 저장, 시작은 지금', async () => {
    await shell(ctx, me)
    await tap('E1-sick')
    expect(id('screen-E3')).toBeTruthy()
    expect(screen.getAllByTestId('E3-place').map((b) => b.textContent)).toEqual(
      ['머리', '배', '어지러움', '목', '피곤함', '열', '팔·다리', '그 밖'], // prettier-ignore
    )
    await tap(place('머리'))
    expect(id('screen-E4').textContent).toContain('머리가 얼마나 아프세요?')
    await tap('E4-3')
    const [r, ...more] = await records(ctx, me)
    expect(more).toHaveLength(0)
    expect(r).toMatchObject({ place_name: '머리', severity: 3, severity_word: 'a3', entered_via: 'self' })
    expect(Date.parse(String(r.started_at))).toBe(Date.now())
  })

  it('UT-ELD-E3-03: 가족이 고친 목록 · 순서 그대로, 그림 없이 이름만', async () => {
    const list = await ctx.store.select('symptom_place', { person_id: me })
    await ctx.store.write('symptom_place', { id: list.find((p) => p.name === '배')!.id, visible: false })
    await ctx.store.write('symptom_place', { id: newId(), person_id: me, name: '가슴', sort_order: -1, visible: true })
    await shell(ctx, me)
    await tap('E1-sick')
    const names = screen.getAllByTestId('E3-place').map((b) => b.textContent)
    expect(names[0]).toBe('가슴')
    expect(names).not.toContain('배')
    expect(id('screen-E3').querySelector('.eld-places svg, .eld-places img')).toBeNull()
  })

  it('UT-ELD-E3-04: [아픈 곳 목록 고치기] → S9, 숨기고 뒤로 오면 바뀐 목록의 E3', async () => {
    await shell(ctx, me)
    await tap('E1-sick')
    await tap('E3-edit')
    none('screen-E3')
    const list = await ctx.store.select('symptom_place', { person_id: me })
    await ctx.store.write('symptom_place', { id: list.find((p) => p.name === '배')!.id, visible: false })
    await act(async () => void phoneBack())
    await flush()
    expect(screen.getAllByTestId('E3-place').map((b) => b.textContent)).not.toContain('배')
    // 한 번 더 뒤로 가면 홈
    await act(async () => void phoneBack())
    await flush()
    none('screen-E3')
    expect(id('E1-sick')).toBeTruthy()
  })

  it('UT-ELD-E4-03: 빠르게 두 번 눌러도 기록은 하나', async () => {
    await shell(ctx, me)
    await tap('E1-sick')
    await tap(place('머리'))
    const b = id('E4-3')
    await act(async () => {
      fireEvent.click(b)
      fireEvent.click(b)
    })
    await flush()
    expect(await records(ctx, me)).toHaveLength(1)
  })

  it('저장하지 못하면 알리고 다시 누를 수 있다', async () => {
    await shell(ctx, me)
    await tap('E1-sick')
    await tap(place('머리'))
    const write = vi.spyOn(ctx.store, 'write').mockRejectedValueOnce(new Error('가득'))
    await tap('E4-3')
    expect(id('E4-fail')).toBeTruthy()
    write.mockRestore()
    await tap('E4-3')
    expect(id('screen-E5')).toBeTruthy()
  })

  it('곳에 맞는 물음', () => {
    expect(howMuch('어지러움')).toBe('어지러움이 얼마나 심하세요?')
    expect(howMuch('그 밖')).toBe('얼마나 불편하세요?')
    expect(saysPain('어머니', '머리')).toBe('어머니가 머리가 아프대요')
    expect(saysPain('어머니', '열')).toBe('어머니가 열이 심하대요')
  })
})

describe('E5 · E5m · E7', () => {
  it('UT-ELD-E5-02 · 03: 1~3단계는 알림 말이 없고, 혼자면 가족 줄도 없다', async () => {
    await shell(ctx, me)
    await sick('머리', 3)
    expect(id('screen-E5').textContent).toContain('머리 · 심함 3/5')
    none('E5-family')
    none('E5m-119')
    await tap('E5-home')
    expect(id('screen-E1')).toBeTruthy()
  })

  it('UT-ELD-E5-04: 3을 4로 고치면 같은 기록이 고쳐지고 알림을 보낸 화면으로', async () => {
    await daughter(ctx, me)
    server(ctx, me)
    await shell(ctx, me)
    await sick('머리', 3)
    expect(id('E5-family').textContent).toContain('딸도 대화방에서 볼 수 있어요')
    await tap('E5-fix')
    await tap('E4-4')
    await flush(150)
    const all = await records(ctx, me)
    expect(all).toHaveLength(1)
    expect(all[0].severity).toBe(4)
    expect(id('screen-E5m').textContent).toContain('딸에게 알림을 보냈어요')
    expect(id('screen-E5m').textContent).toContain('30분 뒤와 1시간 뒤에 다시 여쭤볼게요')
  })

  it('UT-ELD-E5m-02 · 03: 보낸 뒤 아직 확인 전, 딸이 확인하면 바뀐다', async () => {
    await daughter(ctx, me)
    server(ctx, me)
    await shell(ctx, me)
    await sick('머리', 4)
    await flush(150)
    expect(id('E5-family').textContent).toContain('아직 확인 전이에요')
    const [news] = (await ctx.store.select('chat_message', { person_id: me })).filter((m) => m.kind === 'news')
    await ctx.store.write('chat_message', { id: news.id, state: 'answered' })
    await act(async () => void window.dispatchEvent(new Event('online')))
    await flush(150)
    expect(id('E5-family').textContent).toContain('딸이 확인했어요')
  })

  it('UT-ELD-E5m-04: 가족이 없으면 알림 줄 없이 119와 홈으로', async () => {
    await shell(ctx, me)
    await sick('머리', 5)
    expect(id('screen-E5m')).toBeTruthy()
    none('E5-family')
    none('E3-call')
    expect(id('E5m-119').getAttribute('href')).toBe('tel:119')
  })

  it('UT-ELD-E5m-05: 가족이 알림을 끄면 보냈다고 말하지 않고 전화는 된다', async () => {
    await daughter(ctx, me, false)
    await shell(ctx, me)
    await sick('머리', 4)
    none('E5-family')
    expect(id('E3-call').textContent).toContain('딸에게 전화')
  })

  it('UT-ELD-E5m-06: 동의를 거두면 가족 말이 없다', async () => {
    await daughter(ctx, me)
    await ctx.store.write('consent', {
      id: newId(),
      person_id: me,
      kind: 'sensitive',
      granted: false,
      at: '2026-12-04T05:00:00Z',
    })
    await shell(ctx, me)
    await sick('머리', 4)
    none('E5-family')
  })

  it('UT-ELD-E7-02 · 03: 인터넷이 없으면 폰에만, 이어지면 저절로 E5m', async () => {
    await daughter(ctx, me)
    const sync = vi.spyOn(ctx.store, 'sync').mockResolvedValue(false)
    await shell(ctx, me)
    await sick('머리', 4)
    await flush(100)
    expect(id('screen-E7').textContent).toContain('딸에게 알림을 보내지 못했어요')
    expect(await records(ctx, me)).toHaveLength(1)
    sync.mockRestore()
    server(ctx, me)
    await act(async () => void window.dispatchEvent(new Event('online')))
    await flush(150)
    expect(id('screen-E5m').textContent).toContain('딸에게 알림을 보냈어요')
  })

  it('중요 증상으로 정한 곳은 1단계여도 알리는 화면', async () => {
    await daughter(ctx, me)
    const list = await ctx.store.select('symptom_place', { person_id: me })
    await ctx.store.write('symptom_place', { id: list.find((p) => p.name === '머리')!.id, important: true })
    await shell(ctx, me)
    await sick('머리', 1)
    expect(id('screen-E5m')).toBeTruthy()
    expect(id('screen-E5m').textContent).not.toContain('다시 여쭤볼게요')
  })

  it('스위치를 끄면 지금 아픈 곳 기록(S1) 그대로', async () => {
    noteSwitches({ elder_ui: false })
    await shell(ctx, me)
    await tap('tab-PLUS')
    none('screen-E3')
  })
})

describe('E2 · E2b 어르신 대화방', () => {
  it('D-1226-65: 대화 탭은 목록 없이 바로 내 방, ‹는 홈으로', async () => {
    await shell(ctx, me)
    await tap('tab-C7')
    await flush(150)
    expect(id('screen-E2b')).toBeTruthy()
    none('screen-C7')
    await tap(screen.getByLabelText('뒤로'))
    expect(id('screen-E1')).toBeTruthy()
  })

  it('D-1226-65: 보통 화면의 대화 탭은 지금처럼 목록', async () => {
    setLook({ ...DEFAULT_LOOK })
    await shell(ctx, me)
    await tap('tab-C7')
    expect(id('screen-C7')).toBeTruthy()
  })

  it('D-1226-65: 새 폰으로 기록을 받는 중이면 받기 줄이 있는 목록', async () => {
    markMovePending(true)
    await shell(ctx, me)
    await tap('tab-C7')
    expect(id('C7-moving')).toBeTruthy()
    markMovePending(false)
  })

  it('D-1226-66: 말풍선 옆 시각과 기록 줄의 시각에 오전 · 오후를 붙인다', async () => {
    await med(ctx, me, '12:30')
    await writeLine(ctx.store, { person: me, me, kind: 'med_add', vals: { what: '약 2개', at: '18:51' } })
    await room(ctx, me)
    const text = id('screen-E2').textContent!
    expect(text).toContain('오후\u00a012:30')
    expect(text).toContain('오후 6:51')
    expect(text).not.toContain('18:51')
  })

  it('UT-ELD-E2-02 · 03: 응원과 약 물음이 같은 방에, 먹었어요를 누르면 평소 방', async () => {
    await daughter(ctx, me)
    await med(ctx, me, '12:30', ['A약', 'B약'])
    await ctx.store.write('chat_message', {
      id: newId(),
      person_id: me,
      kind: 'cheer',
      sender_kind: 'guardian',
      sender_id: 'g1',
      body: '아침 약 잘 드셨어요!',
      created_at: new Date(2026, 11, 4, 9, 2).toISOString(),
    })
    await room(ctx, me)
    const text = id('screen-E2').textContent
    expect(text).toContain('아침 약 잘 드셨어요!')
    expect(text).toContain('점심 약을 모두 드셨어요?')
    expect(text).toContain('A약 1정 · B약 1정')
    await tap('E2-taken')
    expect((await ctx.store.select('dose_occurrence', { person_id: me }))[0].status).toBe('taken')
    expect(id('screen-E2b')).toBeTruthy()
  })

  it('15분 뒤에 · 안 먹어요', async () => {
    await med(ctx, me, '12:30')
    await room(ctx, me)
    await tap('E2-later')
    const row = async () => (await ctx.store.select('dose_occurrence', { person_id: me }))[0]
    expect(Date.parse(String((await row()).moved_at)) - Date.now()).toBe(15 * 60_000)
    expect(id('screen-E2b').textContent).toContain('오후\u00a02:20에 다시 알려 드릴게요')
    cleanup()
    vi.setSystemTime(new Date(2026, 11, 4, 14, 21))
    await room(ctx, me)
    await tap('E2-skip')
    expect((await row()).status).toBe('not_taken')
  })

  it('밀린 약이 둘이면 어느 약인지 적고 늦은 것부터', async () => {
    await med(ctx, me, '08:30')
    await med(ctx, me, '12:30')
    await room(ctx, me)
    expect(id('E2-which').textContent).toContain('점심 약')
    await tap('E2-taken')
    expect(id('screen-E2').textContent).toContain('아침 약을 모두 드셨어요?')
    none('E2-which')
  })

  it('UT-ELD-E2b-02 · 03: 고마움은 가족이 있을 때만', async () => {
    const go = await room(ctx, me)
    none('E2b-thanks')
    await tap('E2b-sick')
    expect(go).toHaveBeenCalledWith('symptom')
    cleanup()
    await daughter(ctx, me)
    await room(ctx, me)
    await tap('E2b-thanks')
    expect(id('screen-F4t')).toBeTruthy()
  })

  it('크게 보기를 끄면 지금 대화방(C1)', async () => {
    setLook({ large: false })
    await room(ctx, me)
    expect(id('screen-C1')).toBeTruthy()
  })
})

describe('S5e 보호자 폰', () => {
  /** 어머니가 머리 4단계를 적은 뒤의 딸 폰 */
  async function mother(p: { permission?: string; kind?: string; large?: boolean; to?: string[] } = {}) {
    const c = makeCtx()
    const g = newId()
    const mom = newId()
    const rec = newId()
    await c.store.write('person', { id: g, display_name: '나', phone_kind: 'own', relation: 'self' })
    await c.store.write('person', {
      id: mom,
      display_name: '어머니',
      phone_kind: p.kind ?? 'own',
      large_text: p.large ?? true,
      relation: 'parent',
    })
    await c.store.write('care_link', {
      id: newId(),
      person_id: mom,
      guardian_id: g,
      guardian_name: '딸',
      permission: p.permission ?? 'manage',
    })
    const placeId = newId()
    await c.store.write('symptom_place', { id: placeId, person_id: mom, name: '머리', visible: true })
    await c.store.write('symptom_record', {
      id: rec,
      person_id: mom,
      place_id: placeId,
      place_name: '머리',
      severity: 4,
      severity_word: 'a4',
      started_at: new Date().toISOString(),
      entered_by: mom,
      entered_via: 'self',
      local_date: todayIso(),
      created_at: new Date().toISOString(),
    })
    for (const who of p.to ?? [g])
      await c.store.write('chat_message', {
        id: `news-${who === g ? 'me' : who}`,
        person_id: mom,
        kind: 'news',
        sender_kind: 'system',
        subject_key: `alert:risk:${rec}:${who}`,
        body: '어머니가 아픈 정도를 기록했어요\n14:05',
        created_at: new Date().toISOString(),
      })
    return { c, g, mom }
  }
  const news = async (c: Ctx, key = 'news-me') => (await c.store.select('chat_message', { id: key }))[0]

  it('UT-ELD-S5e-02 · 09: 확인했어요를 누르면 내 줄만 닫힌다', async () => {
    const { c, g, mom } = await mother()
    await c.store.write('chat_message', {
      ...(await news(c)),
      id: 'news-g2',
      subject_key: String((await news(c)).subject_key).replace(/[^:]+$/, 'g2'),
    })
    await room(c, g, mom)
    const text = id('screen-S5e').textContent
    expect(text).toContain('어머니가 머리가 아프대요')
    expect(text).toContain('매우 심함 4/5')
    expect(text).toContain('오후 2:05 · 어머니가 직접 기록')
    await tap('S5e-seen')
    none('screen-S5e')
    expect((await news(c)).state).toBe('answered')
    expect((await news(c, 'news-g2')).state).toBeUndefined()
  })

  it('UT-ELD-S5e-03: 보기만 보호자도 전화 · 확인은 되고 대신 적기는 없다', async () => {
    const { c, g, mom } = await mother({ permission: 'view' })
    await room(c, g, mom)
    expect(id('S5e-call')).toBeTruthy()
    none('C1-record')
    await tap('S5e-seen')
    expect((await news(c)).state).toBe('answered')
  })

  it('UT-ELD-S5e-04: 아이 · 크게 보기를 안 켠 어른 · 스위치 끔이면 이 카드가 없다', async () => {
    for (const p of [{ kind: 'child' }, { large: false }]) {
      const { c, g, mom } = await mother(p)
      await room(c, g, mom)
      none('screen-S5e')
      cleanup()
    }
    noteSwitches({ elder_ui: false })
    const { c, g, mom } = await mother()
    await room(c, g, mom)
    none('screen-S5e')
  })

  it('UT-ELD-S5e-05 ~ 08: 번호가 없으면 적는 창, 다른 가족 번호로 걸지 않고 저장하면 바로 걸린다', async () => {
    const { c, g, mom } = await mother()
    await saveFamily(mom, [{ name: '아버지', tel: '01011112222' }])
    await room(c, g, mom)
    expect(id('S5e-call').getAttribute('href')).toBeNull()
    await tap('S5e-call')
    expect(document.activeElement).toBe(document.querySelector('[data-testid="S5e-tel"]')) // 화면명세 2.6: 열리면 바로 커서
    await act(async () => void fireEvent.change(id('S5e-tel'), { target: { value: '01012345' } }))
    expect((id('S5e-tel-save') as HTMLButtonElement).disabled).toBe(true)
    await act(async () => void fireEvent.change(id('S5e-tel'), { target: { value: '010-3333-4444' } }))
    await tap('S5e-tel-save')
    none('S5e-tel')
    expect(id('S5e-call').getAttribute('href')).toBe('tel:01033334444')
    // 가족 목록에는 섞이지 않고, 가족을 고쳐도 남는다
    const raw = () => localGet('family_phones')
    expect(familyOf(await raw(), mom).map((f) => f.name)).toEqual(['아버지'])
    await saveFamily(mom, [])
    expect(ownPhoneOf(await raw(), mom)).toBe('01033334444')
  })
})

describe('E2r · E2rL 다시 여쭤보기', () => {
  const at = (h: number, m: number) => vi.setSystemTime(new Date(2026, 11, 4, h, m))
  /** 14:05에 적은 머리 기록 */
  const wrote = async (over: Record<string, unknown> = {}) => {
    const head = (await ctx.store.select('symptom_place', { person_id: me })).find((p) => p.name === '머리')!
    const rid = newId()
    const iso = new Date(2026, 11, 4, 14, 5).toISOString()
    await ctx.store.write('symptom_record', {
      id: rid,
      person_id: me,
      place_id: head.id,
      place_name: '머리',
      severity: 4,
      severity_word: 'a4',
      started_at: iso,
      created_at: iso,
      duration_min: 5,
      local_date: todayIso(),
      entered_by: me,
      entered_via: 'self',
      ...over,
    })
    return rid
  }
  const answers = async () =>
    (await ctx.store.select('chat_message', { person_id: me }))
      .map((m) => String(m.subject_key ?? ''))
      .filter((k) => k.startsWith('recheck:'))
  const elderRoom = async (stillHurts = vi.fn()) => {
    renderWith(<ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={vi.fn()} stillHurts={stillHurts} />, ctx, me, me)
    await flush(150)
    return stillHurts
  }

  it('UT-ELD-E2r-01 · 02: 30분 뒤 묻고, 나아졌어요면 끝난 시각이 남고 더 묻지 않는다', async () => {
    const rid = await wrote()
    at(14, 34)
    await elderRoom()
    expect(id('screen-E2b').textContent).toContain('30분 뒤와 1시간 뒤에 다시 여쭤볼게요')
    cleanup()
    at(14, 35)
    await elderRoom()
    expect(id('screen-E2r').textContent).toContain('아까 머리가 아프셨죠.지금은 좀 어떠세요?')
    await tap('E2r-better')
    expect(await answers()).toEqual([`recheck:${rid}:done`])
    expect((await records(ctx, me))[0].duration_min).toBe(30)
    expect(id('E2r-answered').textContent).toContain('나아졌어요')
    cleanup()
    at(15, 6)
    await elderRoom()
    expect(id('screen-E2b')).toBeTruthy()
  })

  it('답이 없으면 1시간에 한 번 더 묻고, 그 뒤에는 지나간다', async () => {
    const rid = await wrote()
    at(15, 6)
    const still = await elderRoom()
    await tap('E2r-still')
    expect(await answers()).toEqual([`recheck:${rid}:2`])
    expect(still.mock.calls[0][0].id).toBe(rid)
    expect(id('screen-E2b')).toBeTruthy()
    cleanup()
    await ctx.store.write('chat_message', { id: (await ctx.store.select('chat_message', { subject_key: `recheck:${rid}:2` }))[0].id }, { delete: true }) // prettier-ignore
    at(17, 10)
    await elderRoom()
    expect(id('screen-E2b')).toBeTruthy()
  })

  it('UT-ELD-E2rL-04: 아직 아파요면 그 곳의 E4부터, 이어 적은 기록은 처음 기록에서 1시간에 한 번만', async () => {
    const rid = await wrote()
    at(14, 36)
    await shell(ctx, me)
    await tap('tab-C7')
    await flush(150)
    await tap('E2r-still')
    expect(id('screen-E4').textContent).toContain('머리가 얼마나 아프세요?')
    await tap('E4-5')
    expect(await records(ctx, me)).toHaveLength(2)
    expect(id('screen-E5m').textContent).toContain('오후\u00a03:05에 한 번 더 여쭤볼게요')
    cleanup()
    at(15, 6)
    await elderRoom()
    await tap('E2r-better')
    expect(await answers()).toEqual([`recheck:${rid}:1`, `recheck:${rid}:done`])
    expect(id('screen-E2b')).toBeTruthy()
    cleanup()
    at(15, 40)
    await elderRoom()
    expect(id('screen-E2b')).toBeTruthy()
  })

  it.each([
    ['3단계', { severity: 3 }],
    ['UT-ELD-E2rL-07 가족이 대신 적음', { entered_by: 'g1', entered_via: 'guardian' }],
  ])('%s 기록에는 묻지 않는다', async (_, over) => {
    await wrote(over)
    at(14, 40)
    await elderRoom()
    expect(id('screen-E2b')).toBeTruthy()
    expect(id('screen-E2b').textContent).not.toContain('다시 여쭤볼게요')
    expect(screen.queryByText('지금은 괜찮아요?')).toBeNull()
  })

  it('UT-ELD-E2r-03: 보통 화면은 지금 물음 그대로', async () => {
    await wrote()
    setLook({ ...DEFAULT_LOOK })
    saveElderAnswer('normal')
    at(14, 40)
    await elderRoom()
    expect(screen.getByText('지금은 괜찮아요?')).toBeTruthy()
    none('E2r-better')
  })

  const alarm = async (key: string, still = vi.fn()) => {
    const close = vi.fn()
    renderWith(<ElderPainAlarm id={key} onClose={close} onStill={still} />, ctx, me, me)
    await flush(120)
    return { close, still }
  }
  it('UT-ELD-E2rL-01 · 03: 잠금 화면 위 물음에 답하면 대화방 물음도 끝난다', async () => {
    const rid = await wrote()
    at(14, 35)
    const { close, still } = await alarm(`recheck:${rid}:1`)
    expect(id('screen-E2rL').textContent).toContain('2:35')
    expect(id('screen-E2rL').textContent).toContain('12월 4일 금요일')
    expect(id('screen-E2rL').textContent).toContain('오후 2:05 · 머리 · 매우 심함 4/5')
    await tap('E2rL-better')
    expect(close).toHaveBeenCalled()
    expect(still).not.toHaveBeenCalled()
    expect(await answers()).toEqual([`recheck:${rid}:done`])
    cleanup()
    // 이미 나아졌다고 했으면 늦게 온 물음은 바로 닫힌다
    expect((await alarm(`recheck:${rid}:2`)).close).toHaveBeenCalled()
  })

  it('D-1226-73: 인터넷 없이 적어 늦게 올라간 기록도 적은 때부터 센다', async () => {
    const rid = await wrote({ created_at: new Date(2026, 11, 4, 14, 33).toISOString() })
    await ctx.store.write('symptom_record', { id: rid, recorded_at: new Date(2026, 11, 4, 14, 5).toISOString() })
    at(14, 35)
    await elderRoom()
    expect(id('E2r-better')).toBeTruthy()
  })
  it('D-1226-74: 떠 있는 옛 물음은 더 최근 기록의 물음이 오면 그 물음으로 바뀐다', async () => {
    const old = await wrote()
    const iso = new Date(2026, 11, 4, 14, 20).toISOString()
    const next = await wrote({ place_id: 'p-배', place_name: '배', started_at: iso, created_at: iso })
    at(14, 49)
    await alarm(`recheck:${old}:1`)
    expect(id('screen-E2rL').textContent).toContain('오후 2:05 · 머리')
    cleanup()
    at(14, 50)
    await alarm(`recheck:${old}:1`)
    expect(id('screen-E2rL').textContent).toContain('오후 2:20 · 배')
    await tap('E2rL-better')
    expect(await answers()).toEqual([`recheck:${next}:done`])
  })
  it('D-1226-74: 새 기록의 물음이 떠 있으면 옛 기록의 물음으로 돌아가지 않는다', async () => {
    await wrote()
    const iso = new Date(2026, 11, 4, 14, 20).toISOString()
    const next = await wrote({ place_id: 'p-배', place_name: '배', started_at: iso, created_at: iso })
    at(14, 50)
    await alarm(`recheck:${next}:1`)
    expect(id('screen-E2rL').textContent).toContain('오후 2:20 · 배')
  })

  it('UT-ELD-E2L-01: 어르신 약 알람은 세 단추, 15분은 다시 알림 간격', async () => {
    await med(ctx, me, '14:05', ['A약', 'B약'])
    const [dose] = await ctx.store.doses(todayIso(), me)
    renderWith(<AlarmFull occurrenceId={dose.id} onClose={vi.fn()} />, ctx, me, me)
    await flush(120)
    const text = id('screen-E2L').textContent
    expect(text).toContain('약 드실 시간이에요')
    expect(text).toContain('A약 1정 · B약 1정')
    await tap('E2L-later')
    const [o] = await ctx.store.select('dose_occurrence', { id: dose.id })
    expect(o.status).toBe('postponed')
    expect(Date.parse(String(o.moved_at))).toBe(new Date(2026, 11, 4, 14, 20).getTime())
  })

  it('UT-ELD-E2L-05: 보통 화면은 지금 알람 그대로', async () => {
    await med(ctx, me, '14:05')
    saveElderAnswer('normal')
    const [dose] = await ctx.store.doses(todayIso(), me)
    renderWith(<AlarmFull occurrenceId={dose.id} onClose={vi.fn()} />, ctx, me, me)
    await flush(120)
    expect(id('screen-N2')).toBeTruthy()
  })
})
