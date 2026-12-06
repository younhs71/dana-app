// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CONSENT_TEXT_VERSION, memoryPeople } from '../data/people'
import { newId } from '../data/store'
import { MyInfo } from '../screens/Settings'
import { makeCtx, phoneBack, renderWith } from './render'

/** I-001: 내 정보(X7) — B-4 미저장 확인, D-029 새 동의 문구 */
async function myInfo(consentVersion: string | null) {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  if (consentVersion)
    await ctx.store.write('consent', {
      id: newId(),
      person_id: me,
      given_by: me,
      kind: 'sensitive',
      granted: true,
      method: 'screen_check',
      text_version: consentVersion,
      at: new Date().toISOString(),
    })
  const onBack = vi.fn()
  renderWith(<MyInfo onBack={onBack} />, ctx, me)
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30))
  })
  return { onBack, ctx, me }
}

describe('X7 내 정보', () => {
  it('B-4: 고친 것이 없으면 뒤로 바로 나감', async () => {
    const { onBack } = await myInfo(CONSENT_TEXT_VERSION)
    await act(async () => {
      phoneBack()
    })
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('B-4: 이름을 고치고 뒤로 → 나가기 전에 묻고, 계속 적기면 머문다', async () => {
    const { onBack } = await myInfo(CONSENT_TEXT_VERSION)
    await act(async () => {
      fireEvent.change(screen.getByLabelText('부르는 이름'), { target: { value: '엄마2' } })
    })
    await act(async () => {
      fireEvent.click(screen.getByTestId('X7-back'))
    })
    expect(onBack).not.toHaveBeenCalled()
    expect(screen.getByTestId('X7-sheet')).toBeTruthy()
    await act(async () => {
      phoneBack() // 창부터 닫힘
    })
    expect(onBack).not.toHaveBeenCalled()
    expect(screen.queryByTestId('X7-sheet')).toBeNull()
  })

  it('B-4: 저장하지 않고 나가기', async () => {
    const { onBack } = await myInfo(CONSENT_TEXT_VERSION)
    await act(async () => {
      fireEvent.change(screen.getByLabelText('부르는 이름'), { target: { value: '엄마2' } })
    })
    await act(async () => {
      fireEvent.click(screen.getByTestId('X7-back'))
    })
    await act(async () => {
      fireEvent.click(screen.getByText('저장하지 않고 나가기'))
    })
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('D-029: 새 문구에 동의했으면 전화번호를 적을 수 있다', async () => {
    await myInfo(CONSENT_TEXT_VERSION)
    expect((screen.getByLabelText('내 전화번호') as HTMLInputElement).disabled).toBe(false)
    expect(document.getElementById('consent-renew')).toBeNull()
  })

  it('D-029: 예전 문구 동의면 번호 칸을 막고 새 문구 동의를 권한다', async () => {
    const { ctx, me } = await myInfo('dana-0.9-2026-12-05')
    expect((screen.getByLabelText('내 전화번호') as HTMLInputElement).disabled).toBe(true)
    expect(document.getElementById('consent-renew')).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByText('새 문구 동의'))
    })
    // 창에 새 문구가 보이고, 동의하면 새 판으로 기록
    expect(screen.getByTestId('X7-sheet').textContent).toContain('전화번호')
    await act(async () => {
      fireEvent.click(screen.getByText('동의해요'))
      await new Promise((r) => setTimeout(r, 30))
    })
    const rows = await ctx.store.select('consent', { person_id: me }, 'at desc')
    expect(rows.some((r) => r.text_version === CONSENT_TEXT_VERSION && r.granted)).toBe(true)
    expect((screen.getByLabelText('내 전화번호') as HTMLInputElement).disabled).toBe(false)
  })
})
