// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { addDays } from '../app/time'
import { memoryPeople } from '../data/people'
import { unreadIn } from '../data/reads'
import { newId, todayIso } from '../data/store'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'
import { ask, click, med, room } from './scenarioH.kit'

/** 시나리오 연결 4차(대화방 C1 · 시나리오 카드 버튼): 시험 제목에 시나리오 ID를 둔다 */
describe('C1 답 안 한 물음 · 카드', () => {
  it('UT-C1-22: "답 안 한 물음 2" → 이어서 답하기 · 최근 물음부터 하나씩, 나중에', async () => {
    const { ctx, me } = await selfCtx()
    await med(ctx, me)
    await ask(ctx, me, 'SC07', '오늘 몸 상태를 적어 둘까요?')
    renderWith(room(), ctx, me, me)
    await settle()
    await click(await screen.findByRole('button', { name: /답 안 한 물음 2/ }))
    const foot = await screen.findByRole('group', { name: '이어서 답하기' })
    expect(foot.textContent).toContain('1/2')
    expect(within(foot).getByRole('button', { name: '나중에' })).toBeTruthy()
    await click(within(foot).getByRole('button', { name: '나중에' }))
    expect(screen.queryByRole('group', { name: '이어서 답하기' })).toBeNull()
  })
  it('UT-C1-23: SC12 "정확한 알람 켜기" → 권한 설정을 열고 카드가 닫힘', async () => {
    const { ctx, me } = await selfCtx()
    const id = await ask(ctx, me, 'SC12', '알림이 늦게 올 수 있어요', 'SC12:2026-12')
    ctx.store.alarmStatus = async () => ({ notifications: true, exactAlarm: false })
    const spy = vi.spyOn(ctx.store, 'requestPermission').mockResolvedValue(true as never)
    renderWith(room(), ctx, me, me)
    await settle()
    await click(await screen.findByRole('button', { name: '정확한 알람 켜기' }))
    await waitFor(() => expect(spy).toHaveBeenCalledWith('exactAlarm'))
    await waitFor(async () => expect((await ctx.store.select('chat_message', { id }))[0].state).toBe('answered'))
    expect(screen.queryByRole('button', { name: '정확한 알람 켜기' })).toBeNull()
  })
  it('D-758-03: 알림과 정확한 알람이 켜져 있으면 SC12 카드가 안 보임(꺼져 있으면 보임)', async () => {
    const { ctx, me } = await selfCtx()
    await ask(ctx, me, 'SC12', '알림이 늦게 올 수 있어요', 'SC12:2026-12')
    let exactAlarm = false
    ctx.store.alarmStatus = async () => ({ notifications: true, exactAlarm })
    renderWith(room(), ctx, me, me)
    await settle()
    expect(await screen.findByRole('button', { name: '정확한 알람 켜기' })).toBeTruthy()
    cleanup()
    exactAlarm = true // 폰 설정에서 켜고 돌아옴
    renderWith(room(), ctx, me, me)
    await settle()
    await waitFor(() => expect(screen.queryByRole('button', { name: '정확한 알람 켜기' })).toBeNull())
  })
  it('UT-C1-24: 위험 소식(alert:risk) 카드에 "아플 때 카드" 버튼이 보임', async () => {
    const { ctx, me } = await selfCtx()
    await ask(ctx, me, 'SC10', '배가 많이 아파요', 'alert:risk:p:rec1')
    renderWith(room(), ctx, me, me)
    await settle()
    expect(await screen.findByRole('button', { name: '아플 때 카드' })).toBeTruthy()
  })
  it('D-1226-11: 가족에게 간 위험 소식은 적은 어른 본인 방에 안 보이고, 가족 폰의 그 방에는 보임', async () => {
    const { ctx, me } = await selfCtx()
    const r = (await ctx.store.select('chat_room', { person_id: me, kind: 'yeonami' }))[0]
    await ctx.store.write('chat_message', {
      id: newId(),
      person_id: me,
      room_id: r.id,
      sender_kind: 'system',
      kind: 'news',
      subject_key: 'alert:risk:rec1:mom',
      body: '하늘이가 중요 증상을 기록했어요\n10:19',
      quiet: false,
      created_at: new Date().toISOString(),
    })
    const line = '하늘이가 중요 증상을 기록했어요'
    renderWith(room(), ctx, me, me)
    await settle()
    expect(document.body.textContent).not.toContain(line)
    cleanup()
    renderWith(room(), ctx, 'mom', me)
    await settle()
    expect(document.body.textContent).toContain(line)
  })
  it('D-1226-15: 보호자 4명에게 간 같은 위험 소식 · 기록 없음은 가족 방에 한 줄씩만', async () => {
    const { ctx, me } = await selfCtx()
    const r = (await ctx.store.select('chat_room', { person_id: me, kind: 'yeonami' }))[0]
    for (const g of ['g1', 'g2', 'mom', 'g4'])
      for (const [key, body] of [
        ['alert:risk:rec1', '하늘이가 중요 증상을 기록했어요'],
        ['alert:no_record:occ1', '하늘이의 아침 약 기록이 아직 없어요'],
      ])
        await ctx.store.write('chat_message', {
          id: newId(),
          person_id: me,
          room_id: r.id,
          sender_kind: 'system',
          kind: 'news',
          subject_key: `${key}:${g}`,
          body,
          quiet: false,
          created_at: new Date().toISOString(),
        })
    renderWith(room(), ctx, 'mom', me)
    await settle()
    expect(screen.getAllByText('하늘이가 중요 증상을 기록했어요')).toHaveLength(1)
    expect(screen.getAllByText('하늘이의 아침 약 기록이 아직 없어요')).toHaveLength(1)
  })
  it('UT-C1-25: 보호자 카드(SC03·SC06)는 본인 방에 안 보임', async () => {
    const { ctx, me } = await selfCtx()
    await ask(ctx, me, 'SC03', '가족 약이 늦었어요', 'SC03:x')
    await ask(ctx, me, 'SC06', '가족이 약을 안 먹었어요', 'SC06:x')
    renderWith(room(), ctx, me, me)
    await settle()
    expect(screen.queryByText('가족 약이 늦었어요')).toBeNull()
    expect(screen.queryByText('가족이 약을 안 먹었어요')).toBeNull()
  })
  it('UT-C1-29 · UT-SC14-V02: SC14 "볼게요" → 다음 진료의 보여 줄 한 장(X9), 진료가 없으면 진료로', async () => {
    const { ctx, me } = await selfCtx()
    const visit = newId()
    await ctx.store.write('visit', { id: visit, person_id: me, starts_at: `${addDays(todayIso(), 7)}T10:00:00+09:00` })
    await ask(ctx, me, 'SC14', '진료가 일주일 뒤예요', 'SC14:v')
    const openSheet = vi.fn()
    renderWith(room({ openSheet }), ctx, me, me)
    await settle()
    await click(await screen.findByRole('button', { name: '볼게요' }))
    expect(openSheet).toHaveBeenCalledWith(visit)
  })
  it('UT-C1-29: SC14 "볼게요" · 진료가 없으면 진료(visit)로', async () => {
    const { ctx, me } = await selfCtx()
    await ask(ctx, me, 'SC14', '진료가 일주일 뒤예요', 'SC14:v')
    const go = vi.fn()
    renderWith(room({ go }), ctx, me, me)
    await settle()
    await click(await screen.findByRole('button', { name: '볼게요' }))
    expect(go).toHaveBeenCalledWith('visit')
  })
  it('UT-SC14-V03: SC14 "나중에" → 카드가 닫힘(기록 없이)', async () => {
    const { ctx, me } = await selfCtx()
    const id = await ask(ctx, me, 'SC14', '진료가 일주일 뒤예요', 'SC14:v')
    const go = vi.fn()
    renderWith(room({ go }), ctx, me, me)
    await settle()
    await click(await screen.findByRole('button', { name: '나중에' }))
    await waitFor(async () => expect((await ctx.store.select('chat_message', { id }))[0].state).toBe('answered'))
    expect(go).not.toHaveBeenCalled()
  })
  it('UT-C1-33: SC02 "나아졌어요"/"그대로예요" → 카드 닫힘 · 다시 묻기 답(recheck_answer)을 적음', async () => {
    for (const label of ['나아졌어요', '그대로예요']) {
      const { ctx, me } = await selfCtx()
      const dose = newId()
      await ctx.store.write('prn_dose', { id: dose, person_id: me, taken_at: new Date().toISOString() })
      const id = await ask(ctx, me, 'SC02', '약 먹고 어때요?', `prn:${dose}`)
      renderWith(room(), ctx, me, me)
      await settle()
      await click(await screen.findByRole('button', { name: label }))
      await waitFor(async () =>
        expect((await ctx.store.select('prn_dose', { id: dose }))[0].recheck_answer).toBe(label),
      )
      expect((await ctx.store.select('chat_message', { id }))[0].state).toBe('answered')
      expect(screen.queryByRole('button', { name: label })).toBeNull() // 카드 글은 남고 버튼만 사라짐
      cleanup()
    }
  })
  it('UT-C1-33: SC02 "더 아파요"는 아플 때 흐름(symptom)으로', async () => {
    const { ctx, me } = await selfCtx()
    const dose = newId()
    await ctx.store.write('prn_dose', { id: dose, person_id: me, taken_at: new Date().toISOString() })
    await ask(ctx, me, 'SC02', '약 먹고 어때요?', `prn:${dose}`)
    const go = vi.fn()
    renderWith(room({ go }), ctx, me, me)
    await settle()
    await click(await screen.findByRole('button', { name: '더 아파요' }))
    expect(go).toHaveBeenCalledWith('symptom')
  })
})

describe('C1 보호자 방 · 읽음', () => {
  it('UT-C1-35: 보호자가 관리하는 아이 방을 열면 엔진은 약·진료 준비(SC15·SC14)만 고름', async () => {
    // 조용한 시간(22~7시)에는 엔진이 말을 안 건다 → 낮 12시로 시계를 맞춘다
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(new Date().setHours(12, 0, 0, 0)) })
    const { ctx, me } = await selfCtx(1985, '엄마')
    const kid = await memoryPeople(ctx.store, ctx.me).createOther({
      display_name: '하늘',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    if (!(await ctx.store.select('care_link', { person_id: kid, guardian_id: me })).length)
      await ctx.store.write('care_link', { id: newId(), person_id: kid, guardian_id: me, permission: 'manage' })
    // 3일 뒤 끝나는 약(SC15 대상) + 아직 기록 없는 오늘(SC07 대상이 될 수 있는 상황)
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: kid, kind: 'bundle', name: '묶음', status: 'active' })
    await ctx.store.write('medication', {
      id: newId(),
      person_id: kid,
      bundle_id: b,
      name: '약A',
      source: 'manual',
      prescribed_date: addDays(todayIso(), -11),
      days_supply: 14,
      ends_date: addDays(todayIso(), 3),
    })
    for (const code of ['SC15', 'SC14', 'SC01', 'SC07', 'SC12'])
      await ctx.store.write('scenario_def', {
        id: newId(),
        code,
        text: `${code} 물음`,
        enabled: true,
        priority: 5,
        bypass_quiet: true,
        buttons: JSON.stringify(['알았어요']),
      })
    renderWith(room(), ctx, me, kid)
    await settle(400)
    const codes = (await ctx.store.select('chat_message', { person_id: kid }))
      .map((m) => String(m.scenario_code ?? ''))
      .filter(Boolean)
    expect(codes).toContain('SC15')
    for (const c of codes) expect(['SC15', 'SC14']).toContain(c)
    vi.useRealTimers()
  })
  it('UT-C1-36: 방을 열면 그 방을 읽음으로 표시 → 목록의 안 읽은 수가 0', async () => {
    const { ctx, me } = await selfCtx()
    const r = (await ctx.store.select('chat_room', { person_id: me, kind: 'yeonami' }))[0]
    await ctx.store.write('chat_message', {
      id: newId(),
      person_id: me,
      room_id: r.id,
      sender_kind: 'yeonami',
      kind: 'news',
      body: '새 소식',
      state: 'answered',
      created_at: new Date(Date.now() - 60_000).toISOString(),
    })
    expect(await unreadIn(ctx.store, r.id, me)).toBeGreaterThan(0)
    renderWith(room(), ctx, me, me)
    await settle(80)
    await waitFor(async () => expect(await unreadIn(ctx.store, r.id, me)).toBe(0))
  })
})

describe('SC15 · SC16 카드 버튼 이동', () => {
  const closed = async (ctx: Awaited<ReturnType<typeof selfCtx>>['ctx'], id: string) =>
    waitFor(async () => expect((await ctx.store.select('chat_message', { id }))[0].state).toBe('answered'))
  it('UT-SC15-V02 · IT-R-015N: "새 약 넣기" → 약 추가(MN1)로', async () => {
    const { ctx, me } = await selfCtx()
    await ask(ctx, me, 'SC15', '약이 곧 끝나요', 'bundle:b1')
    const go = vi.fn()
    renderWith(room({ go }), ctx, me, me)
    await settle()
    await click(await screen.findByRole('button', { name: '새 약 넣기' }))
    expect(go).toHaveBeenCalledWith('add')
  })
  it('UT-SC15-V03: "그만 먹어요" → 그 묶음 고치기(M9 그만 먹기)로', async () => {
    const { ctx, me } = await selfCtx()
    const b = await med(ctx, me, '23:59')
    await ask(ctx, me, 'SC15', '약이 곧 끝나요', `bundle:${b}`)
    const openBundle = vi.fn()
    renderWith(room({ openBundle }), ctx, me, me)
    await settle()
    await click(await screen.findByRole('button', { name: '그만 먹어요' }))
    expect(openBundle).toHaveBeenCalledWith(b)
  })
  it('UT-SC15-V04: "알았어요" → 카드가 닫힘(C2)', async () => {
    const { ctx, me } = await selfCtx()
    const id = await ask(ctx, me, 'SC15', '약이 곧 끝나요', 'bundle:b1')
    const go = vi.fn()
    renderWith(room({ go }), ctx, me, me)
    await settle()
    await click(await screen.findByRole('button', { name: '알았어요' }))
    await closed(ctx, id)
    expect(go).not.toHaveBeenCalled()
  })
  it('UT-SC16-V02: "진료 한 장에 넣기" → 진료 한 장(X9)으로', async () => {
    const { ctx, me } = await selfCtx()
    await ask(ctx, me, 'SC16', '필요할 때 약을 자주 드셨어요', 'SC16:x')
    const openSheet = vi.fn()
    renderWith(room({ openSheet }), ctx, me, me)
    await settle()
    await click(await screen.findByRole('button', { name: '진료 한 장에 넣기' }))
    await waitFor(() => expect(openSheet).toHaveBeenCalledWith())
  })
  it('UT-SC16-V04: 진료 한 장에 넣기 → 필요할 때 약을 먹은 날의 아픈 곳 기록만 다음 한 장에 넣고 한 장(X9)을 엶', async () => {
    const { ctx, me } = await selfCtx()
    const rec = async (date: string) => {
      const id = newId()
      await ctx.store.write('symptom_record', {
        id,
        person_id: me,
        place_id: 'p',
        place_name: '머리',
        severity: 3,
        started_at: `${date}T10:00:00`,
        local_date: date,
      })
      return id
    }
    const hit = await rec(addDays(todayIso(), -2))
    await rec(addDays(todayIso(), -3)) // 약을 안 먹은 날
    await rec(addDays(todayIso(), -20)) // 14일보다 앞
    for (const d of [-2, -20])
      await ctx.store.write('prn_dose', {
        id: newId(),
        person_id: me,
        medication_id: 'm',
        taken_at: `${addDays(todayIso(), d)}T11:00:00`,
      })
    await ask(ctx, me, 'SC16', '필요할 때 약을 자주 드셨어요', 'SC16:x')
    const openSheet = vi.fn()
    renderWith(room({ openSheet }), ctx, me, me)
    await settle()
    await click(await screen.findByRole('button', { name: '진료 한 장에 넣기' }))
    await waitFor(() => expect(openSheet).toHaveBeenCalledWith())
    expect((await ctx.store.select('visit_sheet_record', { person_id: me })).map((p) => p.record_id)).toEqual([hit])
  })
  it('UT-SC05-V04: 넣어 둘게요 → 그 곳의 최근 사흘 기록만 넣음', async () => {
    const { ctx, me } = await selfCtx()
    const rec = async (place: string, back: number) => {
      const id = newId()
      const date = addDays(todayIso(), -back)
      await ctx.store.write('symptom_record', {
        id,
        person_id: me,
        place_id: place,
        place_name: place,
        severity: 3,
        started_at: `${date}T10:00:00`,
        local_date: date,
      })
      return id
    }
    const want = [await rec('머리', 0), await rec('머리', 2)]
    await rec('머리', 3)
    await rec('배', 0)
    await ask(ctx, me, 'SC05', '머리가 자주 아프네요', 'scenario:SC05:머리:2026-12-20')
    const openSheet = vi.fn()
    renderWith(room({ openSheet }), ctx, me, me)
    await settle()
    await click(await screen.findByRole('button', { name: '넣어 둘게요' }))
    await waitFor(() => expect(openSheet).toHaveBeenCalled())
    const got = (await ctx.store.select('visit_sheet_record', { person_id: me })).map((p) => String(p.record_id))
    expect(got.sort()).toEqual(want.sort())
  })
  it('UT-SC16-V03: "괜찮아요" → 카드가 닫힘(C2)', async () => {
    const { ctx, me } = await selfCtx()
    const id = await ask(ctx, me, 'SC16', '필요할 때 약을 자주 드셨어요', 'SC16:x')
    const go = vi.fn()
    renderWith(room({ go }), ctx, me, me)
    await settle()
    await click(await screen.findByRole('button', { name: '괜찮아요' }))
    await closed(ctx, id)
    expect(go).not.toHaveBeenCalled()
  })
})
