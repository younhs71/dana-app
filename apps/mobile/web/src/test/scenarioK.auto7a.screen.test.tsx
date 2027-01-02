// @vitest-environment jsdom
import { act, cleanup, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { setFor } from '../app/personKeys'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { ImportantTimer, NightClose } from '../screens/Body'
import { LaterSheet, TakenTimeSheet } from '../screens/Dose'
import type { Dose } from '../bridge/core'
import { KidShell } from '../screens/Kid'
import { PrnTake } from '../screens/Meds'
import { SickCard } from '../screens/SickCard'
import { makeCtx, phoneBack, renderWith, type Ctx } from './render'
import { selfCtx, settle } from './scenarioKit'
import { click, room } from './scenarioH.kit'

/** 시나리오 연결 7차(남은 자동 시험): 기대 결과 글 · 버튼 · 동작 확인. 시험 제목에 시나리오 ID를 둔다 */
const flush = (ms = 60) => act(async () => void (await settle(ms)))
const text = () => document.body.textContent ?? ''
const has = (...words: string[]) => {
  for (const w of words) expect(text()).toContain(w)
}
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const clickText = async (t: string) => {
  await click(screen.getByText(t))
  await flush(30)
}

async function momAndKid() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const mom = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = mom
  const kid = await people.createOther({
    display_name: '하늘',
    birth_year: 2016,
    relation: 'child',
    phone_kind: 'child',
  })
  setFor('dana.kidIntro', kid, '1')
  return { ctx, mom, kid }
}
async function symptom(ctx: Ctx, person: string, extra: Record<string, unknown> = {}) {
  const id = newId()
  const at = new Date().toISOString()
  await ctx.store.write('symptom_record', {
    id,
    person_id: person,
    place_id: newId(),
    place_name: '배',
    severity: 3,
    severity_word: 'a3',
    started_at: at,
    created_at: at,
    local_date: todayIso(),
    entered_by: person,
    entered_via: 'self',
    ...extra,
  })
  return id
}

describe('대화방 시트', () => {
  it('UT-C5-01: ＋ → 더 하기에 메시지 적기 · 약 추가 · 몸 상태 · 물 · 잠 · 진료 한 장 · 달력 6줄', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(room(), ctx, me, me)
    await flush()
    await click(await screen.findByTestId('C1-plus'))
    const sheet = await screen.findByRole('dialog')
    for (const label of ['메시지 적기', '약 추가', '몸 상태', '물 · 잠', '진료 한 장', '달력'])
      expect(sheet.textContent).toContain(label)
  })
  it('UT-C9-01: 조금 있다가 → 10분 · 20분 · 30분 · 1시간 · 식사 뒤 · 직접(분) 시트', async () => {
    const pick = vi.fn()
    renderWith(<LaterSheet onPick={pick} onClose={vi.fn()} />)
    has('언제 다시 알려 드릴까요?', '미룬 시각에 다시 알려 드려요')
    for (const label of ['10분 뒤', '20분 뒤', '30분 뒤', '1시간 뒤', '식사 뒤', '직접'])
      expect(button(label)).toBeTruthy()
    await click(screen.getByTestId('C9-direct'))
    expect(screen.getByLabelText('직접(분)')).toBeTruthy()
  })
  it('UT-C10-01: 시각 고치기 → 지금 · 5분 전 · 10분 전 · 예정 시각 · 직접', async () => {
    const { ctx, me } = await selfCtx()
    const planned = `${todayIso()}T00:00:00`
    const dose = { id: 'd1', scheduleId: 's1', slot: null, plannedAt: planned, status: 'taken' } as unknown as Dose
    renderWith(<TakenTimeSheet dose={dose} onPick={vi.fn()} onClose={vi.fn()} />, ctx, me, me)
    await flush()
    has('언제 먹었어요?')
    for (const label of ['지금', '5분 전', '10분 전']) expect(button(label)).toBeTruthy()
    expect(button(/^예정 시각 /).textContent).toMatch(/\d{1,2}:\d\d|\d{1,2}시/)
    expect(screen.getByTestId('C10-direct').textContent).toContain('직접')
  })
})

describe('아이 폰', () => {
  const kidView = async (ctx: Ctx, kid: string) => {
    renderWith(<KidShell />, ctx, kid, kid)
    await flush()
  }
  const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
  it('UT-K7r-01: 30분 뒤 다시 묻기 → "배는 지금 어때요?" · 나아졌어요 · 그대로예요 · 더 아파요', async () => {
    const { ctx, kid } = await momAndKid()
    const t = new Date(Date.now() - 31 * 60_000).toISOString()
    await symptom(ctx, kid, { severity_word: 'c_much', started_at: t, created_at: t, entered_via: 'child_phone' })
    await kidView(ctx, kid)
    expect(text()).toMatch(/배는 ?지금 어때요\?/)
    has('나아졌어요', '그대로예요', '더 아파요', '누르면 엄마에게도 보여요')
  })
  it('UT-K8-01: 하루 안 새 응원 → "엄마가 응원을 보냈어요" · 응원 말 · 답하기 · 다음에 답할게요', async () => {
    const { ctx, mom, kid } = await momAndKid()
    const r = (await ctx.store.select('chat_room', { person_id: kid, kind: 'family' }))[0]
    await ctx.store.write('chat_message', {
      id: newId(),
      person_id: kid,
      room_id: r.id,
      sender_kind: 'guardian',
      sender_id: mom,
      kind: 'cheer',
      body: '잘했어요!',
      quiet: false,
      created_at: new Date().toISOString(),
    })
    await kidView(ctx, kid)
    expect(at()).toBe('K8')
    expect(text()).toMatch(/엄마가 ?응원을 보냈어요/)
    has('잘했어요!', '고마워요', '다른 말 적기')
    // 직접 적기를 끈 아이 폰은 그 자리에 "다음에 답할게요"
    cleanup()
    const [set] = await ctx.store.select('person_setting', { person_id: kid })
    await ctx.store.write('person_setting', { ...set, id: set?.id ?? newId(), person_id: kid, child_free_text: false })
    await kidView(ctx, kid)
    has('다음에 답할게요')
  })
  it('UT-K4p-01: 보낼 말 고르기 → "엄마에게 보낼 말" · 고마워요 등 기본 12개(세 묶음)', async () => {
    const { ctx, kid } = await momAndKid()
    await kidView(ctx, kid)
    await click(screen.getByTestId('K4-plus'))
    await flush()
    const sheet = screen.getByRole('dialog', { name: '엄마에게 보낼 말' })
    has('마음', '지금 나는', '누르면 바로 가요')
    const phrases = Array.from(sheet.querySelectorAll('.kid-group .grid button')).map((x) => x.textContent)
    expect(phrases).toContain('고마워요')
    expect(phrases).toHaveLength(12)
  })
})

describe('밤 정리 · 중요 증상 · 아플 때 카드', () => {
  it('UT-S8-01: 밤 정리 → "오늘 정리"(보호자는 "하늘 오늘 정리") · 오늘 약 · 오늘 몸 · 다 적었어요', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<NightClose onBack={vi.fn()} onDone={vi.fn()} />, ctx, me, me)
    await flush()
    has('오늘 정리', '1분이면 끝나요', '오늘 약 · 기록이 없는 것만 골라요', '아픈 곳')
    expect(button('다 적었어요')).toBeTruthy()
    cleanup()
    const fam = await momAndKid()
    renderWith(<NightClose onBack={vi.fn()} onDone={vi.fn()} />, fam.ctx, fam.mom, fam.kid)
    await flush()
    has('하늘 오늘 정리', '기록이 없는 것만')
  })
  const timer = async () => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('person', { id: me, guardian_phone: '010-0000-0000' })
    const at = new Date(Date.now() - 90_000).toISOString()
    const rec = await symptom(ctx, me, { severity: 5, severity_word: 'a5', started_at: at, timer_started_at: at })
    renderWith(<ImportantTimer recordId={rec} onDone={vi.fn()} />, ctx, me, me)
    await flush()
    return { ctx, rec }
  }
  it('UT-S3-01: "중요 증상 · 곳" · 흐르는 시간 · 시작 시각 · 가족에게 전화 · 끝났어요 · 119 안내', async () => {
    await timer()
    has('중요 증상 · 배', '숨쉬기 힘들거나 의식이 흐리면 바로 119에 전화하세요')
    expect(text()).toMatch(/1[:분] ?3\d|01:3\d/)
    expect(text()).toMatch(/시작 .*\d{1,2}(:\d\d|시)/)
    expect(screen.getByTestId('S3-call-family')).toBeTruthy()
    expect(screen.getByTestId('S3-done').textContent).toContain('끝났어요')
  })
  it('UT-S3-03: 폰 뒤로 → 앱만 뒤로(화면이 처리 안 함), 시간 재기는 끝나지 않고 계속', async () => {
    const { ctx, rec } = await timer()
    let handled = true
    await act(async () => void (handled = phoneBack()))
    expect(handled).toBe(false)
    expect((await ctx.store.select('symptom_record', { id: rec }))[0].duration_min ?? null).toBeNull()
    has('중요 증상 · 배')
  })
  it('UT-S10-01 · IT-R-060N: "아플 때 카드 · 곳" · 병원 안내 · 알릴 것 · 병원 전화 · 가족에게 전화 · 119 · 닫기', async () => {
    const { ctx, me } = await selfCtx()
    await ctx.store.write('person', { id: me, guardian_phone: '010-0000-0000', hospital_phone: '02-000-0000' })
    const close = vi.fn()
    renderWith(
      <SickCard
        place={{ id: 'p1', name: '배', sick_card: '물을 먼저 드세요', guide: '언제부터 아팠는지' }}
        person={me}
        onClose={close}
      />,
      ctx,
      me,
      me,
    )
    await flush()
    has(
      '아플 때 카드 · 배',
      '병원에서 알려 준 안내',
      '물을 먼저 드세요',
      '병원에 갈 때 알릴 것',
      '언제부터 아팠는지',
      '병원에 전화',
      '119',
    )
    expect(screen.getByTestId('S10-call-family').textContent).toContain('가족')
    await click(button('닫기'))
    expect(close).toHaveBeenCalled()
  })
})

describe('M8 필요할 때 약', () => {
  it('UT-M8-01: 약 · 하루 n번까지 · 간격 · 오늘 n번 · 마지막 시각 · 지금 먹었어요 · 먹은 시각 고르기', async () => {
    const { ctx, me } = await selfCtx()
    const m = newId()
    await ctx.store.write('medication', { id: m, person_id: me, bundle_id: 'b', name: '약A', is_prn: true })
    await ctx.store.write('prn_rule', {
      id: newId(),
      person_id: me,
      medication_id: m,
      max_per_day: 3,
      interval_hint_min: 240,
    })
    renderWith(<PrnTake onBack={vi.fn()} addPrn={vi.fn()} />, ctx, me, me)
    await flush()
    has(
      '필요할 때 약',
      '약A',
      '하루 3번까지 · 4시간 간격 · 의사가 정해 준 값',
      '오늘 0번',
      '지금 먹었어요',
      '먹은 시각 고르기',
    )
    await clickText('지금 먹었어요')
    await flush()
    has('오늘 1번')
    expect(text()).toMatch(/마지막 .*\d{1,2}(:\d\d|시)/)
  })
})
