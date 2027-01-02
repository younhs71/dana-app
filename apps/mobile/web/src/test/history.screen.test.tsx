// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { rangeText, sunday } from '../data/history'
import { newId, todayIso } from '../data/store'
import { DayRecords } from '../screens/Body'
import { VisitSheet } from '../screens/Visit'
import { renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'

/** 지난 기록 탭 · 기간(화면명세 v4.35, B4 v4.28): 시험 제목에 시나리오 ID를 둔다 */
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el)
  })
  await act(async () => settle(60))
}
const pain = (ctx: Ctx, me: string, daysAgo: number, sev: number, name = '머리') =>
  ctx.store.write('symptom_record', {
    id: newId(),
    person_id: me,
    place_id: `place-${name}`,
    place_name: name,
    local_date: addDays(todayIso(), -daysAgo),
    started_at: `${addDays(todayIso(), -daysAgo)}T09:00:00`,
    severity: sev,
    entered_by: me,
  })
const text = () => document.body.textContent ?? ''
const open = async (ctx: Ctx, me: string, initial: 'pain' | 'trend' | 'day' = 'pain', onBack = vi.fn()) => {
  renderWith(<DayRecords onBack={onBack} initial={initial} />, ctx, me, me)
  await act(async () => settle(80))
  return onBack
}
/** 주별 = 이번 주(일~토)와 앞 3주, 일별 = 이번 주. 아직 안 온 날은 뺌 */
const weeks = (n: number, back = 0) =>
  rangeText({
    from: addDays(sunday(todayIso()), -7 * (n - 1) - back),
    to: back ? addDays(todayIso(), -back) : todayIso(),
  })

describe('지난 기록 탭 · 기간', () => {
  it('UT-HX-11: 들어오는 곳 — 지난 기록 = 전체·오늘, 최근 아픈 곳 = 아픈 곳·주별, 7일 복용 = 약·일별', async () => {
    const { ctx, me } = await selfCtx()
    const a = renderWith(<DayRecords onBack={vi.fn()} />, ctx, me, me)
    await act(async () => settle(60))
    expect(screen.getByTestId('HX-tab-all').getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByTestId('HX-range')).toBeNull()
    a.unmount()
    const b = renderWith(<DayRecords onBack={vi.fn()} initial="pain" />, ctx, me, me)
    await act(async () => settle(60))
    expect(screen.getByTestId('HX-tab-pain').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('HX-range').textContent).toContain(weeks(4))
    b.unmount()
    await open(ctx, me, 'trend')
    expect(screen.getByTestId('HX-tab-med').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('HX-range').textContent).toContain(weeks(1))
  })
  it('UT-HX-12: 탭을 바꿔도 기간은 그대로, ‹ 는 앞 기간 · › 는 오늘 뒤로 가지 않음', async () => {
    const { ctx, me } = await selfCtx()
    await open(ctx, me)
    await click(screen.getByTestId('HX-tab-med'))
    expect(screen.getByTestId('HX-range').textContent).toContain(weeks(4))
    expect((screen.getByTestId('HX-next') as HTMLButtonElement).disabled).toBe(true)
    await click(screen.getByTestId('HX-prev'))
    expect(screen.getByTestId('HX-range').textContent).toContain(
      // 앞 4주는 온전한 4주(토요일까지)
      rangeText({ from: addDays(sunday(todayIso()), -49), to: addDays(sunday(todayIso()), -22) }),
    )
    expect((screen.getByTestId('HX-next') as HTMLButtonElement).disabled).toBe(false)
  })
  it('UT-HX-13: 주 막대를 누르면 그 주만(날마다 7칸), 뒤로는 앞 기간 화면', async () => {
    const { ctx, me } = await selfCtx()
    await pain(ctx, me, 21, 3) // 3주 전 같은 요일 = 어느 요일에 돌려도 맨 앞 주
    const onBack = await open(ctx, me)
    expect(text()).toContain('주마다 · 누르면 그 주')
    await click(screen.getByTestId('HX-col-0'))
    expect(text()).toContain('날마다 · 누르면 그날')
    expect(document.querySelectorAll('[data-testid^="HX-col-"]')).toHaveLength(7)
    await click(screen.getByLabelText('뒤로'))
    expect(onBack).not.toHaveBeenCalled()
    expect(text()).toContain('주마다 · 누르면 그 주')
    expect(screen.getByTestId('HX-range').textContent).toContain(weeks(4))
  })
  it('UT-HX-14: 아픈 곳마다 표의 줄을 누르면 그곳만, "모든 곳 보기"로 돌아옴', async () => {
    const { ctx, me } = await selfCtx()
    await pain(ctx, me, 1, 3)
    await pain(ctx, me, 2, 2)
    await pain(ctx, me, 2, 4, '배')
    await open(ctx, me)
    expect(screen.getByTestId('HX-glance').textContent).toMatch(/아픈 횟수3회/)
    await click(screen.getByTestId('HX-places').querySelectorAll('button')[0])
    expect(screen.getByTestId('HX-place').textContent).toContain('아픈 곳: 머리')
    expect(screen.queryByTestId('HX-places')).toBeNull()
    expect(screen.getByTestId('HX-glance').textContent).toMatch(/아픈 횟수2회/)
    await click(screen.getByText('모든 곳 보기 ›'))
    expect(screen.getByTestId('HX-places')).toBeTruthy()
  })
  it('UT-HX-15: 앞 기간과 비교 — 앞 기간 기록이 있으면 "앞 숫자 → 이번", 없으면 비교를 숨김. 약은 비교하지 않음', async () => {
    const { ctx, me } = await selfCtx()
    await pain(ctx, me, 1, 3)
    await open(ctx, me)
    expect(text()).not.toContain('비교')
    document.body.innerHTML = ''
    await pain(ctx, me, 40, 2)
    await open(ctx, me)
    expect(screen.getByTestId('HX-glance').textContent).toMatch(/아픈 횟수 · 앞 4주( 같은 날수)?와 비교1회→1회/)
    await click(screen.getByTestId('HX-tab-med'))
    expect(text()).not.toContain('비교')
    expect(text()).not.toContain('→')
  })
  it('UT-HX-18: 아픈 곳 기록이 없으면 — 전체 탭은 빈 막대 줄 없이 약 줄만, 아픈 곳 탭 세기 칸은 "모름" 대신 "–"', async () => {
    const { ctx, me } = await selfCtx()
    await open(ctx, me)
    expect(screen.getByTestId('HX-glance').textContent).toMatch(/세기 평균–/)
    expect(text()).not.toContain('모름')
    await click(screen.getByTestId('HX-tab-all'))
    const flow = screen.getByTestId('HX-flow').textContent ?? ''
    expect(flow).toContain('약 안 적음')
    expect(flow).not.toContain('아픈 횟수')
    expect(flow).not.toContain('세기')
  })
  it('UT-HX-16: 기록 목록 — 3건 + 더 보기, 센 순 | 일자 순', async () => {
    const { ctx, me } = await selfCtx()
    for (const [d, s] of [
      [1, 2],
      [2, 5],
      [3, 3],
      [4, 4],
    ])
      await pain(ctx, me, d, s)
    await open(ctx, me)
    const rows = () => [...screen.getByTestId('HX-recs').querySelectorAll('button')].map((b) => b.textContent ?? '')
    expect(rows()).toHaveLength(3)
    expect(rows()[0]).toContain('5/5')
    await click(screen.getByRole('button', { name: '일자 순' }))
    expect(rows()[0]).toContain('2/5')
    await click(screen.getByText(/나머지 1건 더 보기/))
    expect(rows()).toHaveLength(4)
  })
  it('UT-HX-17: 기간 입력(R5) — 시작 · 끝 날짜를 누르고 "이 기간 보기"', async () => {
    const { ctx, me } = await selfCtx()
    await open(ctx, me)
    await click(screen.getByRole('button', { name: '기간 입력' }))
    expect(screen.getByText('볼 기간 고르기')).toBeTruthy()
    expect((screen.getByRole('button', { name: '이 기간 보기' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('일별 · 주별(v4.92)', () => {
  it('UT-HX-21: 일별은 일~토 7칸이고 아직 안 온 날은 누를 수 없음, 견줌은 지난주 같은 요일까지', async () => {
    const { ctx, me } = await selfCtx()
    const today = todayIso()
    const dow = new Date(`${today}T00:00`).getDay()
    await pain(ctx, me, 0, 3)
    await pain(ctx, me, 7, 2)
    // 지난주의 '아직 안 온 요일'은 세지 않는다
    if (dow < 6) await pain(ctx, me, 6, 4)
    await open(ctx, me, 'trend')
    await click(screen.getByTestId('HX-tab-pain'))
    const cols = [...document.querySelectorAll<HTMLButtonElement>('[data-testid^="HX-col-"]')]
    expect(cols).toHaveLength(7)
    expect(cols.map((c) => c.disabled)).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => i > dow))
    expect(screen.getByTestId('HX-glance').textContent).toContain('아픈 횟수 · 지난주 같은 요일까지와 비교1회→1회')
  })
  it('UT-HX-24 (R-1227-02): 오늘을 안 적었으면 오늘 칸은 – 만, 적으면 견줌 막대가 같이 나옴', async () => {
    const { ctx, me } = await selfCtx()
    const dow = new Date(`${todayIso()}T00:00`).getDay()
    await pain(ctx, me, 7, 2)
    await open(ctx, me, 'trend')
    await click(screen.getByTestId('HX-tab-pain'))
    const today = () => screen.getByTestId(`HX-col-${dow}`)
    expect(today().querySelector('.prev')).toBeNull()
    expect(today().querySelector('.cur')?.textContent).toBe('–')
    cleanup()
    await pain(ctx, me, 0, 3)
    await open(ctx, me, 'trend')
    await click(screen.getByTestId('HX-tab-pain'))
    expect(today().querySelector('.prev')).not.toBeNull()
  })
  it('UT-HX-22: 주별은 4주 막대, 가까운 두 주는 "지난주" · "이번 주"', async () => {
    const { ctx, me } = await selfCtx()
    await pain(ctx, me, 1, 3)
    await open(ctx, me)
    const labels = [...document.querySelectorAll('[data-testid^="HX-col-"] .lab')].map((e) => e.textContent ?? '')
    expect(labels).toHaveLength(4)
    expect(labels[2]).toMatch(/^지난주\n\d+~/)
    expect(labels[3]).toBe(`이번 주\n${Number(sunday(todayIso()).slice(8))}~`)
    expect(labels[0]).toMatch(/^\d+\/\d+\n~/)
  })
  it('UT-HX-23: 다른 날을 고르면 "오늘" 칩이 그 날짜가 됨', async () => {
    const { ctx, me } = await selfCtx()
    await open(ctx, me)
    expect(screen.getByRole('button', { name: '오늘' })).toBeTruthy()
    await click(screen.getByTestId('HX-tab-med'))
    await click(screen.getByTestId('HX-prev'))
    await click(screen.getByTestId('HX-col-0'))
    await click(screen.getByTestId('HX-col-0'))
    const day = addDays(sunday(todayIso()), -49)
    const chip = `${Number(day.slice(5, 7))}/${Number(day.slice(8))}`
    expect(screen.getByRole('button', { name: chip })).toBeTruthy()
    await click(screen.getByRole('button', { name: chip }))
    expect(screen.getByRole('button', { name: '오늘' })).toBeTruthy()
  })
})

describe('R-1228-03: 날짜 나눔 띠 아래 두 말의 뜻 한 줄(명세 v4.125)', () => {
  it('UT-HX-25: 전체 탭과 아픈 곳 탭(30일 이상)에 같은 한 줄이 보임', async () => {
    const { ctx, me } = await selfCtx()
    await pain(ctx, me, 1, 3)
    await open(ctx, me)
    const line = '없었어요 = 안 아팠다고 적은 날 · 안 적은 날 = 알 수 없는 날'
    expect(screen.getByTestId('HX-band-note').textContent).toBe(line)
    // 곳을 하나 고르면 다른 곳을 적은 날도 '안 적은 날'에 들어가 뜻이 달라지므로 숨김
    await click(screen.getByTestId('HX-place'))
    await click(within(screen.getByRole('dialog')).getByRole('button', { name: /^머리/ }))
    expect(screen.getByTestId('HX-band')).toBeTruthy()
    expect(screen.queryByTestId('HX-band-note')).toBeNull()
    await click(screen.getByTestId('HX-tab-all'))
    expect(screen.getByTestId('HX-band-note').textContent).toBe(line)
  })
})

describe('주로 언제: 일별에도, 전체 탭은 한 줄(명세 v4.131)', () => {
  const at = (ctx: Ctx, me: string, time: string) =>
    ctx.store.write('symptom_record', {
      id: newId(),
      person_id: me,
      place_id: 'place-머리',
      place_name: '머리',
      local_date: todayIso(),
      started_at: `${todayIso()}T${time}:00`,
      severity: 3,
      entered_by: me,
    })
  it('UT-HX-26: 아픈 곳 탭 일별에 날마다 그림 아래 "주로 언제" 다섯 칸', async () => {
    const { ctx, me } = await selfCtx()
    await at(ctx, me, '09:00')
    await open(ctx, me, 'pain')
    await click(screen.getByRole('button', { name: '일별' }))
    const card = screen.getByLabelText('주로 언제')
    expect(card.textContent).toContain('1아침5~11시')
    expect(screen.getByTestId('HX-flow').compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
  it('UT-HX-27: 전체 탭 한눈에에 많은 때 두 개가 한 줄, 누르면 아픈 곳 탭', async () => {
    const { ctx, me } = await selfCtx()
    for (const t of ['09:00', '15:00', '16:00', '23:00']) await at(ctx, me, t)
    await open(ctx, me, 'day')
    await click(screen.getByRole('button', { name: '일별' }))
    const line = screen.getByTestId('HX-whenline')
    expect(line.textContent).toBe('주로 언제: 오후 2회 · 아침 1회›')
    await click(line)
    expect(screen.getByTestId('HX-tab-pain').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByLabelText('주로 언제')).toBeTruthy()
  })
})

describe('약이 빠졌거나 아팠던 날: 시간 역순', () => {
  it('UT-HX-29: 아픈 기록(UTC)과 기록 없는 약(폰 시각)이 섞여도 늦은 시각부터', async () => {
    const zone = process.env.TZ
    process.env.TZ = 'Asia/Seoul'
    try {
      const { ctx, me } = await selfCtx()
      const day = addDays(todayIso(), -1)
      const b = newId()
      await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '약', status: 'active' })
      const med = newId()
      await ctx.store.write('medication', { id: med, person_id: me, bundle_id: b, name: 'A약', amount: 1, unit: '정' })
      for (const time of ['09:00', '22:00']) {
        const sch = newId()
        await ctx.store.write('dose_schedule', {
          id: sch,
          person_id: me,
          bundle_id: b,
          fixed_time: time,
          starts_date: day,
          ends_date: day,
        })
        await ctx.store.write('schedule_item', {
          id: newId(),
          person_id: me,
          schedule_id: sch,
          medication_id: med,
          amount: 1,
        })
      }
      for (const time of ['12:00', '23:30'])
        await ctx.store.write('symptom_record', {
          id: newId(),
          person_id: me,
          place_id: 'place-머리',
          place_name: '머리',
          local_date: day,
          started_at: new Date(`${day}T${time}:00`).toISOString(),
          severity: 3,
          entered_by: me,
        })
      await open(ctx, me)
      await click(screen.getByTestId('HX-tab-all'))
      const more = screen.queryByText(/더 보기/)
      if (more) await click(more)
      const rights = [...document.querySelectorAll('.hx-list button')].map(
        (e) => `${e.querySelector('.grow')!.textContent!.split(' · ')[0]} ${e.querySelector('small')!.textContent}`,
      )
      expect(rights).toEqual(['머리 밤 11:30', '밤 약 기록 없음', '머리 낮 12:00', '아침 약 기록 없음'])
    } finally {
      process.env.TZ = zone
    }
  })
})

describe('달력에서 고른 달', () => {
  it('UT-HX-30: 달력에서 이전 달을 누르면 아래 기록 없는 회차도 그 달만', async () => {
    const { ctx, me } = await selfCtx()
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '약', status: 'active' })
    const med = newId()
    await ctx.store.write('medication', { id: med, person_id: me, bundle_id: b, name: 'A약', amount: 1, unit: '정' })
    const sch = newId()
    await ctx.store.write('dose_schedule', {
      id: sch,
      person_id: me,
      bundle_id: b,
      fixed_time: '00:00',
      starts_date: addDays(todayIso(), -80),
      ends_date: null,
    })
    await ctx.store.write('schedule_item', {
      id: newId(),
      person_id: me,
      schedule_id: sch,
      medication_id: med,
      amount: 1,
    })
    await open(ctx, me)
    await click(screen.getByTestId('HX-tab-med'))
    // 주별 4주가 두 달에 걸칠 때까지 앞 기간으로(어느 날 돌려도 되게)
    const prevMonth = () => screen.getByLabelText('이전 달') as HTMLButtonElement
    for (let i = 0; i < 2 && prevMonth().disabled; i++) await click(screen.getByTestId('HX-prev'))
    const title = () => Number(/(\d+)월/.exec(document.querySelector('.hx-cal-top b')!.textContent!)![1])
    const newer = title()
    await click(prevMonth())
    const older = title()
    expect(older).not.toBe(newer)
    expect(document.body.textContent).toContain(`기록 없는 회차 · ${older}월`)
    const dates = [...document.querySelectorAll('[data-testid="HX-missing"] .d')].map((e) => e.textContent ?? '')
    expect(dates.length).toBeGreaterThan(0)
    expect(dates.every((d) => d.startsWith(`${older}/`))).toBe(true)
  })
})

describe('진료 한 장 X9', () => {
  it('UT-X9-HX: 한눈에(약 n/m회 · 아픈 횟수 · 날짜 나눔 띠)와 흐름 그림이 지난 기록과 같은 모양으로 보임', async () => {
    const { ctx, me } = await selfCtx()
    await pain(ctx, me, 1, 3)
    renderWith(<VisitSheet visitId={null} onBack={vi.fn()} />, ctx, me, me)
    await act(async () => settle(80))
    expect(screen.getByTestId('HX-glance').textContent).toMatch(/약 · 먹었어요\d+\/\d+회아픈 횟수1회/)
    expect(screen.getByTestId('HX-band').textContent).toMatch(/아픈 날\s*1일/)
    // R-1228-03: 뜻은 '숫자 읽는 법'에 있으니 띠 아래 한 줄은 지난 기록에만
    expect(screen.queryByTestId('HX-band-note')).toBeNull()
    expect(screen.getByTestId('HX-flow')).toBeTruthy()
    expect(text()).not.toMatch(/좋아졌|나빠졌|늘었|줄었/)
    expect(text()).not.toContain('견줌:')
    expect(screen.getByTestId('X9-how').textContent).toContain('모든 숫자는 이 앱에 적은 기록만 센 것이에요')
  })
  it('UT-X9-HX2: 앞 기간에 적은 것이 있으면 견줄 기간을 밝히고 "앞 숫자 → 이번"(아픈 횟수 · 아픈 날 · 세기 평균 · 아픈 곳마다)', async () => {
    const { ctx, me } = await selfCtx()
    await pain(ctx, me, 1, 4)
    await pain(ctx, me, 2, 2)
    await pain(ctx, me, 40, 2)
    renderWith(<VisitSheet visitId={null} onBack={vi.fn()} />, ctx, me, me)
    await act(async () => settle(80))
    expect(screen.getByTestId('X9-range').textContent).toMatch(
      /이번: .+ · 30일 \(지난 진료가 없어 최근 30일\)견줌: .+ · 30일 \(앞 30일\)/,
    )
    expect(screen.getByTestId('HX-glance').textContent).toMatch(/아픈 횟수 · 앞 30일과 비교1회→2회/)
    expect(screen.getByTestId('X9-cells').textContent).toMatch(/아픈 날1→2일세기 평균\(1~5\)2→3/)
    expect(text()).toContain('2일 · 2번 · 세기 평균 3/5 · 가장 셀 때 매우 심함 4/5')
    expect(screen.getByTestId('X9-place').textContent).toContain('앞 30일 1번')
    expect(screen.getByTestId('X9-how').textContent).toContain('앞 숫자 → 이번 숫자')
  })
  it('UT-X9-05 · D-1226-24: 와이어프레임 순서(누구 → 한눈에 → ① → ② → 적은 이)와 ▼ 약 바뀐 날 앞뒤 숫자 · 필요할 때 약', async () => {
    const { ctx, me } = await selfCtx()
    await pain(ctx, me, 1, 4)
    await pain(ctx, me, 6, 2)
    await pain(ctx, me, 8, 2)
    const med = newId()
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '아침 약', status: 'active' })
    await ctx.store.write('medication', { id: med, person_id: me, bundle_id: b, name: 'B약', amount: 1, unit: '정' })
    const on = addDays(todayIso(), -5)
    await ctx.store.write('med_change', {
      id: newId(),
      person_id: me,
      bundle_id: b,
      medication_id: med,
      on_date: on,
      kind: 'dose',
    })
    await ctx.store.write('prn_dose', {
      id: newId(),
      person_id: me,
      medication_id: med,
      taken_at: `${on}T10:00:00+09:00`,
      entered_by: me,
    })
    renderWith(<VisitSheet visitId={null} onBack={vi.fn()} />, ctx, me, me)
    await act(async () => settle(80))
    const t = text()
    const at = ['X9-range', 'HX-glance', 'X9-place', 'HX-flow', 'X9-mark', 'X9-prn', 'X9-writers', 'X9-how'].map((id) =>
      screen.getByTestId(id),
    )
    for (let i = 1; i < at.length; i++)
      expect(at[i - 1].compareDocumentPosition(at[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(t).toMatch(/① 아픈 곳.*② 약/s)
    expect(screen.getByTestId('X9-mark').textContent).toMatch(
      /^▼ \d+\/\d+ 아침 약 양 바뀜 · 바꾸기 전 24일 .+ 2회 · 바꾼 뒤 6일 1회$/,
    )
    expect(screen.getByTestId('X9-prn').textContent).toMatch(/^필요할 때 약 B약 1번\(\d+\/\d+\)$/)
    expect(document.querySelectorAll('.hx-col .mark')).not.toHaveLength(0)
  })
  it('UT-X9-HX3: 약 묶음 줄도 지난 기록과 같은 계산 — 기록 줄이 없는 지난 회차까지 "시각이 지난 m회 중 … 기록 없음 n"', async () => {
    const { ctx, me } = await selfCtx()
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '아침 약', status: 'active' })
    const med = newId()
    await ctx.store.write('medication', { id: med, person_id: me, bundle_id: b, name: 'A약', amount: 1, unit: '정' })
    const sch = newId()
    await ctx.store.write('dose_schedule', {
      id: sch,
      person_id: me,
      bundle_id: b,
      fixed_time: '00:00',
      starts_date: addDays(todayIso(), -2),
      ends_date: null,
    })
    await ctx.store.write('schedule_item', {
      id: newId(),
      person_id: me,
      schedule_id: sch,
      medication_id: med,
      amount: 1,
    })
    renderWith(<VisitSheet visitId={null} onBack={vi.fn()} />, ctx, me, me)
    await act(async () => settle(120))
    const dose = screen.getByTestId('HX-dose').textContent ?? ''
    const m = /(\d+)\/(\d+)회/.exec(dose)!
    const lines = [...document.querySelectorAll('[data-testid="X9-med"]')].map((e) => e.textContent ?? '')
    const total = lines.reduce((a, l) => a + Number(/시각이 지난 (\d+)회/.exec(l)?.[1] ?? 0), 0)
    expect(Number(m[2])).toBe(3)
    expect(total).toBe(3)
    expect(lines.join(' ')).toContain('기록 없음 3')
  })
  it('UT-X9-MON: 이번 달 복용 — 그 달 1일부터 오늘까지만 따로 센 n/m회(지난 달 회차는 빠짐), 약이 없으면 없음', async () => {
    const { ctx, me } = await selfCtx()
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: me, kind: 'bundle', name: '아침 약', status: 'active' })
    const med = newId()
    await ctx.store.write('medication', { id: med, person_id: me, bundle_id: b, name: 'A약', amount: 1, unit: '정' })
    const sch = newId()
    await ctx.store.write('dose_schedule', {
      id: sch,
      person_id: me,
      bundle_id: b,
      fixed_time: '00:00',
      starts_date: addDays(todayIso(), -45),
      ends_date: null,
    })
    await ctx.store.write('schedule_item', {
      id: newId(),
      person_id: me,
      schedule_id: sch,
      medication_id: med,
      amount: 1,
    })
    renderWith(<VisitSheet visitId={null} onBack={vi.fn()} />, ctx, me, me)
    await act(async () => settle(300))
    const day = Number(todayIso().slice(8))
    expect(screen.getByTestId('X9-month').textContent).toContain('이번 달 복용')
    expect(screen.getByTestId('X9-month').textContent).toContain(`0/${day}회안 적음 ${day}회`)
    expect(screen.getByTestId('X9-how').textContent).toContain('따로 센 것이에요')
  })
  it('UT-X9-MON2: 약이 없으면 이번 달 복용 칸이 없음', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<VisitSheet visitId={null} onBack={vi.fn()} />, ctx, me, me)
    await act(async () => settle(80))
    expect(screen.queryByTestId('X9-month')).toBeNull()
  })
})
