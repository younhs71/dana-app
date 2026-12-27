// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { setFor } from '../app/personKeys'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { KidShell } from '../screens/Kid'
import { Onboarding } from '../screens/Onboarding'
import { PersonAlarm } from '../screens/Settings'
import { makeCtx, renderWith } from './render'
import { settle } from './scenarioKit'

/** 시나리오 연결 7차(아이 폰 K3 · 보호자 GM8): 시험 제목에 시나리오 ID를 둔다 */
const flush = () => act(async () => void (await settle(60)))
const text = () => document.body.textContent ?? ''
const at = () => document.querySelector('[data-testid^="screen-"]')?.getAttribute('data-testid')?.slice(7)

async function momAndKid(kind: 'child' | 'own' = 'child') {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const mom = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = mom
  const kid = await people.createOther({ display_name: '하늘', birth_year: 2016, relation: 'child', phone_kind: kind })
  setFor('dana.kidIntro', kid, '1')
  return { ctx, mom, kid }
}

describe('K3 · GM8', () => {
  it('UT-K3-V01: 답한 직후 → "잘했어요!" · 먹은 약 줄 · 확인, 확인하면 아이 홈(K4)', async () => {
    const { ctx, kid } = await momAndKid()
    const b = newId()
    await ctx.store.write('med_bundle', { id: b, person_id: kid, kind: 'bundle', name: '묶음', status: 'active' })
    await ctx.store.write('dose_schedule', {
      id: newId(),
      person_id: kid,
      bundle_id: b,
      slot: 'morning',
      fixed_time: '00:00',
      starts_date: todayIso(),
      ends_date: null,
    })
    renderWith(<KidShell />, ctx, kid, kid)
    await flush()
    await act(async () => void fireEvent.click(screen.getByText('먹었어요')))
    await waitFor(() => expect(at()).toBe('K3'))
    expect(text()).toContain('잘했어요!')
    expect(text()).toMatch(/아침 약.*\d{1,2}(:\d\d|시).*먹었어요/)
    await act(async () => void fireEvent.click(screen.getByTestId('K3-ok')))
    await flush()
    expect(at()).toBe('K4')
  })
  it('UT-GM8-01: 사람별 알림 → 알림 받기 · 알림 방식 · 많이 아플 때 · 하루 요약 · 진료 · 약 끝나기 전', async () => {
    const { ctx, mom, kid } = await momAndKid('own')
    renderWith(<PersonAlarm onBack={vi.fn()} lifeTime={vi.fn()} />, ctx, mom, kid)
    await flush()
    for (const w of ['알림 받기', '알림 방식', '많이 아플 때', '하루 요약', '진료', '약 끝나기 전'])
      expect(text()).toContain(w)
  })
})

describe('O00 첫 화면', () => {
  it('UT-O00-01: 글자 로고 "다나" · CI 두 줄 · "가입 없이 바로 시작해요" · 시작하기', async () => {
    renderWith(<Onboarding onDone={vi.fn()} />)
    await flush()
    expect(screen.getByAltText('다나 DANA')).toBeTruthy()
    for (const w of ['약은 꼬박꼬박,', '몸 상태는 바로바로.', '매일 곁에서, 늘 함께', '가입 없이 바로 시작해요'])
      expect(text()).toContain(w)
    expect(screen.getByTestId('O00-next').textContent).toContain('시작하기')
  })
})
