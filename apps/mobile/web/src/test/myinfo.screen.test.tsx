// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CONSENT_TEXT_VERSION, memoryPeople } from '../data/people'
import { newId } from '../data/store'
import { MyInfo } from '../screens/Settings'
import { makeCtx, phoneBack, renderWith } from './render'

/** I-001: 내 정보(X7) — B-4 미저장 확인, D-029 새 동의 문구. other = 챙기는 사람 정보(번호 칸은 여기에만) */
async function myInfo(consentVersion: string | null, other = false) {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  const who = other
    ? await people.createOther({ display_name: '하늘이', birth_year: 2016, relation: 'child', phone_kind: 'child' })
    : me
  if (consentVersion)
    await ctx.store.write('consent', {
      id: newId(),
      person_id: who,
      given_by: me,
      kind: 'sensitive',
      granted: true,
      method: 'screen_check',
      text_version: consentVersion,
      at: new Date().toISOString(),
    })
  const onBack = vi.fn()
  renderWith(<MyInfo onBack={onBack} />, ctx, me, who)
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30))
  })
  return { onBack, ctx, me, who }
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
    await myInfo(CONSENT_TEXT_VERSION, true)
    expect((screen.getByLabelText('이 사람 전화번호') as HTMLInputElement).disabled).toBe(false)
    expect(document.getElementById('consent-renew')).toBeNull()
  })

  it('D-029: 예전 문구 동의면 번호 칸을 막고 새 문구 동의를 권한다', async () => {
    const { ctx, me, who } = await myInfo('dana-0.9-2026-12-05', true)
    expect((screen.getByLabelText('이 사람 전화번호') as HTMLInputElement).disabled).toBe(true)
    expect(document.getElementById('consent-renew')).toBeTruthy()
    // 명세 v4.57: 동의는 따로 화면(X7s), 동의하고 돌아오면 번호 칸이 풀린다
    cleanup()
    renderWith(<MyInfo focus="consent" onBack={vi.fn()} />, ctx, me, who)
    await act(() => new Promise((r) => setTimeout(r, 30)))
    await act(async () => {
      fireEvent.click(screen.getByText('새 문구 동의'))
    })
    // 창에 새 문구가 보이고, 동의하면 새 판으로 기록
    expect(screen.getByTestId('X7s-sheet').textContent).toContain('전화번호')
    await act(async () => {
      fireEvent.click(screen.getByText('동의해요'))
      await new Promise((r) => setTimeout(r, 30))
    })
    const rows = await ctx.store.select('consent', { person_id: who }, 'at desc')
    expect(rows.some((r) => r.text_version === CONSENT_TEXT_VERSION && r.granted)).toBe(true)
    cleanup()
    renderWith(<MyInfo onBack={vi.fn()} />, ctx, me, who)
    await waitFor(() => expect((screen.getByLabelText('이 사람 전화번호') as HTMLInputElement).disabled).toBe(false))
  })

  it('희성님 12/27: 내 정보에는 전화번호 칸이 없고, 전에 적은 번호는 저장해도 그대로 남는다', async () => {
    const { ctx, me } = await myInfo(CONSENT_TEXT_VERSION)
    cleanup()
    await ctx.store.write('person', { id: me, phone: '01012345678' })
    renderWith(<MyInfo onBack={vi.fn()} />, ctx, me)
    await waitFor(() => expect((screen.getByLabelText('부르는 이름') as HTMLInputElement).value).toBe('엄마'))
    expect(screen.queryByLabelText(/전화번호/)).toBeNull()
    expect(document.body.textContent).not.toContain('전화번호는')
    await act(async () => {
      fireEvent.change(screen.getByLabelText('부르는 이름'), { target: { value: '엄마2' } })
    })
    await act(async () => {
      fireEvent.click(screen.getByText('고친 대로 저장'))
      await new Promise((r) => setTimeout(r, 30))
    })
    const [row] = await ctx.store.select('person', { id: me })
    expect([row.display_name, row.phone]).toEqual(['엄마2', '01012345678'])
  })

  it('UT-X7-23: 프로필에서 연 화면은 그 항목만 있다', async () => {
    const { ctx, me } = await myInfo(CONSENT_TEXT_VERSION)
    const sections = () => [...document.querySelectorAll('.section')].map((n) => n.textContent)
    expect(screen.queryByText('표(CSV)')).toBeNull()
    expect(screen.queryByText('내 기록 모두 지우기')).toBeNull()
    expect(sections()).not.toContain('다른 항목')
    for (const [focus, title, has] of [
      ['cond', '병 이름', '병 이름 더하기'],
      ['consent', '동의 다시 보기', '동의 취소'],
      ['export', '내 기록 내보내기', '표(CSV)'],
    ] as const) {
      cleanup()
      renderWith(<MyInfo focus={focus} onBack={vi.fn()} />, ctx, me)
      await act(() => new Promise((r) => setTimeout(r, 30)))
      expect(screen.getByRole('heading', { name: title })).toBeTruthy()
      expect(screen.getAllByText(has).length).toBeGreaterThan(0)
      expect(screen.queryByText('고친 대로 저장')).toBeNull()
      expect(screen.queryByLabelText('부르는 이름')).toBeNull()
    }
  })

  it('UT-X7-24: 프로필을 거치지 않으면 항목 줄로 각 화면에 간다', async () => {
    const { ctx, me } = await myInfo(CONSENT_TEXT_VERSION)
    cleanup()
    const openPart = vi.fn()
    renderWith(<MyInfo onBack={vi.fn()} openPart={openPart} />, ctx, me)
    await act(() => new Promise((r) => setTimeout(r, 30)))
    for (const f of ['cond', 'consent', 'export', 'erase']) {
      fireEvent.click(screen.getByTestId(`X7-${f}`))
      expect(openPart).toHaveBeenLastCalledWith(me, f)
    }
  })
})
