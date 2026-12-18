// @vitest-environment jsdom
import { setFor } from '../app/personKeys'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { KidShell } from '../screens/Kid'
import { makeCtx, renderWith } from './render'
import { settle } from './scenarioKit'

/** 시나리오 단위 자동 시험(아이 폰 K2 · K4 · K6 · K7r) */
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}

async function kidSetup(opts: { dueNow?: boolean; hurtMinAgo?: number } = {}) {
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
  if (opts.dueNow) {
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: kid, kind: 'bundle', name: '묶음', status: 'active' })
    await ctx.store.write('dose_schedule', {
      id: newId(),
      person_id: kid,
      bundle_id: b,
      slot: null,
      fixed_time: '00:00',
      starts_date: todayIso(),
      ends_date: null,
    })
  }
  if (opts.hurtMinAgo) {
    const t = new Date(Date.now() - opts.hurtMinAgo * 60_000).toISOString()
    await ctx.store.write('symptom_record', {
      id: newId(),
      person_id: kid,
      place_id: newId(),
      place_name: '배',
      severity: 3,
      severity_word: 'c_much',
      started_at: t,
      created_at: t,
      local_date: todayIso(),
      entered_by: kid,
      entered_via: 'child_phone',
    })
  }
  renderWith(<KidShell />, ctx, kid)
  await act(async () => {
    await settle(40)
  })
  return { ctx, kid }
}

describe('K4 대화창', () => {
  it('UT-K4-05: "배고파" 적기 → 보내기 → 내 쪽 말풍선, 가족 방에 한 줄이 쌓인다', async () => {
    const { ctx, kid } = await kidSetup()
    await act(async () => {
      fireEvent.change(screen.getByTestId('K4-write'), { target: { value: '배고파' } })
    })
    await tap('K4-send')
    await waitFor(() => expect(document.querySelector('.kid-msg.mine .kid-say.me')?.textContent).toBe('배고파'))
    const lines = await ctx.store.select('chat_message', { person_id: kid })
    const sent = lines.find((m) => m.body === '배고파')
    expect(sent?.sender_id).toBe(kid)
    expect(sent?.room_id).toBeTruthy()
  })
})

describe('K2 묻는 순간', () => {
  it('UT-K2-04: 먹었어요 → K3 "잘했어요", 약 기록(taken)이 남는다', async () => {
    const { ctx, kid } = await kidSetup({ dueNow: true })
    expect(at()).toBe('K2')
    await tap('K2-took')
    await waitFor(() => expect(at()).toBe('K3'))
    const d = (await ctx.store.doses(todayIso(), kid))[0]
    expect(d.status).toBe('taken')
  })
  it('UT-K2-05: 조금 뒤에 → 미뤄 두고(기본 30분) 다시 묻는다', async () => {
    const { ctx, kid } = await kidSetup({ dueNow: true })
    await tap('K2-later')
    await waitFor(async () => expect((await ctx.store.doses(todayIso(), kid))[0].status).toBe('postponed'))
    const d = (await ctx.store.doses(todayIso(), kid))[0]
    const minutes = (Date.parse(String(d.movedAt)) - Date.now()) / 60_000
    expect(minutes).toBeGreaterThan(28)
    expect(minutes).toBeLessThanOrEqual(31)
  })
})

describe('K6 얼마나 · K7r 다시 묻기', () => {
  it('UT-K6-02: 아주 많이 → 확인 → 5점 기록, 알렸어요(K7)', async () => {
    const { ctx, kid } = await kidSetup()
    await tap('K4-hurt')
    await act(async () => {
      fireEvent.click(document.querySelector('[data-testid^="K5-place-"]') as HTMLElement)
    })
    await tap('K6-level-c_very')
    await act(async () => {
      fireEvent.click(screen.getByTestId('K6-ok'))
      await settle(30)
    })
    expect(at()).toBe('K7')
    const rec = (await ctx.store.select('symptom_record', { person_id: kid }))[0]
    expect(rec.severity).toBe(5)
    expect(rec.entered_via).toBe('child_phone')
  })
  it('UT-K7r-02: 다시 물을 때 나아졌어요 → 가족 방에 "배 · 지금은 나아졌어요", 끝', async () => {
    const { ctx, kid } = await kidSetup({ hurtMinAgo: 40 })
    expect(at()).toBe('K2r')
    await act(async () => {
      fireEvent.click(screen.getByText('나아졌어요'))
      await settle(30)
    })
    const lines = await ctx.store.select('chat_message', { person_id: kid })
    expect(lines.some((m) => m.body === '배 · 지금은 나아졌어요' && String(m.subject_key).endsWith(':done'))).toBe(true)
    await waitFor(() => expect(at()).toBe('K4'))
  })
  it('UT-K7r-04: 다시 물을 때 더 아파요 → 기록 후 K6(세기 고르기)로', async () => {
    const { ctx, kid } = await kidSetup({ hurtMinAgo: 40 })
    await act(async () => {
      fireEvent.click(screen.getByText('더 아파요'))
      await settle(30)
    })
    await waitFor(() => expect(at()).toBe('K6'))
    const lines = await ctx.store.select('chat_message', { person_id: kid })
    expect(lines.some((m) => m.body === '배 · 지금은 더 아파요')).toBe(true)
  })
})
