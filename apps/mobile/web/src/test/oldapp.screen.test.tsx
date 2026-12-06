// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { localGet } from '../data/localPrefs'
import { RingSettings } from '../screens/Ring'
import { Display } from '../screens/Display'
import { EmergencyPhones, FamilyCallButton } from '../screens/Phones'
import { getLook, setLook } from '../ui/look'
import { makeCtx, renderWith } from './render'

/** 구앱 설정 반영(Q-45): X5a · X6 · X7a · 가족 부르기 — 가짜 번호만 */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const byId = (id: string) => screen.getByTestId(id)

async function me() {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const id = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = id
  return { ctx, id }
}

beforeEach(() => localStorage.clear())

describe('X5a 울리는 방식 · 간격', () => {
  it('고르면 이 폰에 저장, 미리 알림 끄기는 device_setting', async () => {
    const { ctx, id } = await me()
    renderWith(<RingSettings onBack={vi.fn()} />, ctx, id, id)
    await settle()
    expect(byId('X5a-ring-sv').getAttribute('aria-checked')).toBe('true')
    expect(byId('X5a-pre-off').getAttribute('aria-checked')).toBe('true')
    expect(byId('X5a-again-30').getAttribute('aria-checked')).toBe('true')
    fireEvent.click(byId('X5a-ring-v'))
    fireEvent.click(byId('X5a-again-60'))
    await settle()
    expect(await localGet('ring')).toBe('v')
    expect(await localGet('again_min')).toBe('60')
    fireEvent.click(byId('X5a-pre-15'))
    await settle()
    expect(await localGet('pre_min')).toBe('15')
    expect((await ctx.store.select('device_setting'))[0]?.pre_alarm).toBe(true)
    expect(byId('X5a-pre-15').getAttribute('aria-checked')).toBe('true')
    fireEvent.click(byId('X5a-pre-off'))
    await settle()
    expect((await ctx.store.select('device_setting'))[0]?.pre_alarm).toBe(false)
  })
})

describe('X6 보는 방식 · 화면 캡처 · 되돌리기', () => {
  it('캡처 막기 스위치는 이 폰에 저장, 되돌리기는 화면만', async () => {
    const { ctx, id } = await me()
    setLook({ pal: 'forest', large: true, lock: true, view: 'all' })
    renderWith(<Display onBack={vi.fn()} />, ctx, id, id)
    await settle()
    expect(byId('X6-capture').getAttribute('aria-checked')).toBe('false')
    fireEvent.click(byId('X6-capture'))
    await settle()
    expect(await localGet('capture_block')).toBe('1')
    fireEvent.click(byId('X6-chip-view-step'))
    expect(getLook().view).toBe('step')
    fireEvent.click(byId('X6-reset'))
    fireEvent.click(byId('X6-reset-yes'))
    await settle()
    expect(getLook().pal).toBe('apricot')
    expect(getLook().large).toBe(false)
    expect(getLook().lock).toBe(true)
    expect(getLook().view).toBe('step')
    expect(await localGet('capture_block')).toBe('1')
  })
})

describe('X7a 가족 번호 3명(이 폰에만)', () => {
  it('예전 번호는 첫 가족으로 옮기고 서버 칸을 비움, 3명이면 더하기 숨김', async () => {
    const { ctx, id } = await me()
    await ctx.store.write('person', { id, guardian_phone: '01000000001' })
    renderWith(<EmergencyPhones onBack={vi.fn()} />, ctx, id, id)
    await settle()
    await settle()
    expect(byId('X7a-family-0').textContent).toContain('010-0000-0001')
    expect((await ctx.store.select('person', { id }))[0].guardian_phone).toBeNull()
    for (const [n, t] of [
      ['아빠', '01000000002'],
      ['이모', '01000000003'],
    ]) {
      fireEvent.click(byId('X7a-add'))
      fireEvent.change(byId('X7a-name'), { target: { value: n } })
      fireEvent.change(byId('X7a-tel'), { target: { value: t } })
      fireEvent.click(byId('X7a-save'))
      await settle()
    }
    expect(byId('X7a-family-2').textContent).toContain('이모')
    expect(screen.queryByTestId('X7a-add')).toBeNull()
    expect(String(await localGet('family_phones'))).toContain('01000000003')
  })

  it('가족 부르기: 1명이면 바로 전화, 2명이면 고르는 시트', async () => {
    const { ctx, id } = await me()
    localStorage.setItem('dana.local.family_phones', JSON.stringify({ [id]: [{ name: '아빠', tel: '01000000002' }] }))
    const first = renderWith(<FamilyCallButton person={id} testId="call" />, ctx, id, id)
    await settle()
    expect(byId('call').getAttribute('href')).toBe('tel:01000000002')
    first.unmount()
    localStorage.setItem(
      'dana.local.family_phones',
      JSON.stringify({
        [id]: [
          { name: '아빠', tel: '01000000002' },
          { name: '이모', tel: '01000000003' },
        ],
      }),
    )
    renderWith(<FamilyCallButton person={id} testId="call" />, ctx, id, id)
    await settle()
    expect(byId('call').getAttribute('href')).toBeNull()
    fireEvent.click(byId('call'))
    expect(byId('call-family-1').getAttribute('href')).toBe('tel:01000000003')
  })
})
