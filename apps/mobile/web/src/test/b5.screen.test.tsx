// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { callTo } from '../app/josa'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { KidRoom, painWord } from '../screens/KidRoom'
import { Home } from '../screens/Home'
import { WhoRecord } from '../screens/GuardianHome'
import { cheerDefaults, KidPhoneSettings, PhraseEdit } from '../screens/KidSettings'
import { makeCtx, renderWith } from './render'

/** B5 보호자 · 아이 방(F3 · F3b · F4 · S5): 와이어프레임 B4 v4.5 */
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)
const tap = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id))
  })
}
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20))
  })

async function guardianRoom(opts: { dose?: boolean; risk?: boolean } = {}) {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const mom = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = mom
  const kid = await people.createOther({
    display_name: '하늘이',
    birth_year: 2016,
    relation: 'child',
    phone_kind: 'child',
  })
  if (opts.dose) {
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
  if (opts.risk) {
    const place = newId()
    await ctx.store.write('symptom_place', { id: place, person_id: kid, name: '배', visible: true, sort_order: 0 })
    const rec = newId()
    await ctx.store.write('symptom_record', {
      id: rec,
      person_id: kid,
      place_id: place,
      place_name: '배',
      severity_word: 'c_very',
      started_at: new Date().toISOString(),
      local_date: todayIso(),
      entered_by: kid,
      entered_via: 'child_phone',
    })
    await ctx.store.write('chat_message', {
      id: newId(),
      person_id: kid,
      sender_kind: 'system',
      kind: 'news',
      subject_key: `alert:risk:${rec}`,
      state: 'open',
      body: '아주 많이 아프대요',
      created_at: new Date().toISOString(),
    })
  }
  renderWith(<KidRoom onBack={() => undefined} settings={() => undefined} phrases={() => undefined} />, ctx, mom, kid)
  await settle()
  return { ctx, kid, mom }
}

afterEach(cleanup)

describe('B5 보호자 · 아이 방', () => {
  it('F3: 요약 띠와 [상태기록 | 대화하기], 상태기록은 대신으로 남는다는 안내', async () => {
    await guardianRoom()
    expect(at()).toBe('F3')
    expect(screen.getByTestId('F3-band').textContent).toContain('아픈 곳 0')
    expect(screen.getByTestId('F3-record').textContent).toBe('하늘이 상태기록')
    expect(document.querySelector('.foot-note')?.textContent).toMatch(/엄마가 대신.으로 남아요/)
  })

  it('UT-F3b-01N: F3b: 먹였어요 → 보호자 입력(guardian)으로 기록되고 대화에 ✓ 먹였어요', async () => {
    const { ctx, kid } = await guardianRoom({ dose: true })
    await tap('F3-record')
    expect(screen.getByTestId('screen-F3b')).toBeTruthy()
    await tap('F3b-taken')
    await settle()
    const occ = await ctx.store.select('dose_occurrence', { person_id: kid })
    expect(occ[0]?.entered_via).toBe('guardian')
    expect(screen.getByText('✓ 먹였어요')).toBeTruthy()
  })

  it('F4: 응원 문구를 골라 보내면 아이 가족 방에 응원 한 줄', async () => {
    const { ctx, kid } = await guardianRoom()
    await tap('F3-talk')
    expect(screen.getByTestId('screen-F4')).toBeTruthy()
    expect(screen.getByTestId('F4-cheer-1').textContent).toBe('엄마가 금방 갈게')
    await tap('F4-cheer-0')
    await tap('F4-send')
    const msgs = await ctx.store.select('chat_message', { person_id: kid, kind: 'cheer' })
    expect(msgs.map((m) => m.body)).toContain('잘했어요!')
  })

  it('S5: 아주 많이 아프면 위험 카드 · 확인했어요를 누르면 F3로', async () => {
    await guardianRoom({ risk: true })
    expect(['S5', 'S6']).toContain(at())
    expect(screen.getByRole('alert').textContent).toContain('아주 많이')
    await tap('F3-ack')
    await settle()
    expect(at()).toBe('F3')
  })

  it('응원 기본 문구는 부르는 이름을 넣는다', () => {
    expect(callTo('하늘이')).toBe('하늘아')
    expect(callTo('지우')).toBe('지우야')
    expect(callTo('민준')).toBe('민준아')
    expect(cheerDefaults('엄마', '하늘이')).toEqual(['잘했어요!', '엄마가 금방 갈게', '오늘도 힘내자', '사랑해 하늘아'])
  })

  it('F5: 설정 보이기 줄 없음(F-05) · 여남이 목소리 · 답장 문구는 reply', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const mom = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = mom
    const kid = await people.createOther({
      display_name: '하늘이',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    const kinds: string[] = []
    renderWith(<KidPhoneSettings onBack={() => undefined} phrases={(k) => kinds.push(k)} />, ctx, mom, kid)
    await settle()
    expect(screen.queryByText(/설정 보이기/)).toBeNull()
    await tap('F5-voice-vibrate')
    const ps = await ctx.store.select('person_setting', { person_id: kid })
    expect(ps[0]?.child_voice).toBe('vibrate')
    await tap('F5-reply')
    expect(kinds).toEqual(['reply'])
  })

  it('F6b: 답장 문구는 4개까지(다 차면 더하기 꺼짐)', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const mom = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = mom
    const kid = await people.createOther({
      display_name: '하늘이',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    renderWith(<PhraseEdit kind="reply" person={kid} onDone={() => undefined} />, ctx, mom, kid)
    await settle()
    expect(at()).toBe('F6b')
    expect((screen.getByLabelText('더할 말') as HTMLInputElement).disabled).toBe(true)
  })

  // 설계 v4.1 R-02: 보호자 1명은 환자 1명(MVP) — GM2는 MVP 숨김(확산 단계에서 되살림)
  it.skip('GM2: 여러 명을 챙기는 보호자의 사람 탭 홈 · 지난 회차는 대신 적기(F3b)', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const mom = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = mom
    const kid = await people.createOther({
      display_name: '하늘이',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    await people.createOther({ display_name: '어머님', birth_year: 1950, relation: 'parent', phone_kind: 'none' })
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
    renderWith(
      <Home tab={() => undefined} addMed={() => undefined} openRoom={() => undefined} go={() => undefined} />,
      ctx,
      mom,
      kid,
    )
    await settle()
    expect(at()).toBe('GM2')
    expect(screen.getByTestId('GM2-phone')).toBeTruthy()
    await tap('GM2-proxy')
    expect(screen.getByTestId('screen-F3b')).toBeTruthy()
  })

  it('GR1: ＋기록은 누구 기록인지 먼저 · 다른 사람은 상태기록 시트', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const mom = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = mom
    const kid = await people.createOther({
      display_name: '하늘이',
      birth_year: 2016,
      relation: 'child',
      phone_kind: 'child',
    })
    let pain = 0
    renderWith(<WhoRecord onClose={() => undefined} symptom={() => (pain += 1)} />, ctx, mom, mom)
    await settle()
    expect(screen.getByTestId('screen-GR1')).toBeTruthy()
    await tap(`GR1-${kid}`)
    await settle()
    expect(screen.getByTestId('screen-F3b')).toBeTruthy()
    await tap('F3b-pain')
    expect(pain).toBe(1)
  })
})

describe('D-1226-11 위험 카드의 말', () => {
  it('아이 · 어르신 · 어른 · 세기 없는 중요 증상', () => {
    const w = (r: object) => painWord({ id: 'r', ...r })
    expect(w({ severity: 5, severity_word: 'c_very' })).toBe('아주 많이')
    expect(w({ severity: 5, severity_word: 'e_much' })).toBe('많이')
    expect(w({ severity: 5, severity_word: 'a5' })).toBe('극심 5/5')
    expect(w({ severity: null, severity_word: null, timer_started_at: '2026-12-26T01:19:00Z' })).toBe('중요 증상')
  })
})
