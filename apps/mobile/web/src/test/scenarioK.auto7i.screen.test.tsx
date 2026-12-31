// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { ImportantTimer } from '../screens/Body'
import { EmergencyPhones } from '../screens/Phones'
import { SickCard } from '../screens/SickCard'
import { makeCtx, renderWith } from './render'

const wait = () => act(async () => new Promise((r) => setTimeout(r, 40)))

describe('가족 전화번호', () => {
  it('UT-X7-07: 급할 때 걸 번호를 저장하면 아플 때 카드와 S3 전화 버튼에 그 번호', async () => {
    const ctx = makeCtx()
    const me = await memoryPeople(ctx.store, ctx.me).createMe({
      display_name: '하늘이',
      birth_year: 1990,
      relation: 'self',
      phone_kind: 'own',
    })
    ctx.me.id = me
    renderWith(<EmergencyPhones onBack={vi.fn()} />, ctx, me)
    await wait()
    fireEvent.click(screen.getByTestId('X7a-add'))
    expect(document.activeElement).toBe(document.querySelector('[data-testid="X7a-name"]')) // 화면명세 2.6: 열리면 바로 커서
    fireEvent.change(screen.getByTestId('X7a-name'), { target: { value: '엄마' } })
    fireEvent.change(screen.getByTestId('X7a-tel'), { target: { value: '010-0000-0000' } })
    await act(async () => {
      fireEvent.click(screen.getByTestId('X7a-save'))
    })
    await waitFor(() => expect(screen.getByTestId('X7a-family-0')).toBeTruthy())
    cleanup()

    const rec = newId()
    await ctx.store.write('symptom_record', {
      id: rec,
      person_id: me,
      place_id: newId(),
      place_name: '머리',
      severity: 5,
      severity_word: 'a5',
      started_at: new Date().toISOString(),
      timer_started_at: new Date().toISOString(),
      local_date: todayIso(),
      entered_by: me,
      entered_via: 'self',
    })
    renderWith(<ImportantTimer recordId={rec} onDone={vi.fn()} />, ctx, me)
    await wait()
    expect(screen.getByTestId('S3-call-family').getAttribute('href')).toBe('tel:01000000000')
    cleanup()

    renderWith(
      <SickCard place={{ id: newId(), name: '머리', sick_card: true } as never} person={me} onClose={vi.fn()} />,
      ctx,
      me,
    )
    await wait()
    expect(screen.getByTestId('S10-call-family').getAttribute('href')).toBe('tel:01000000000')
  })
})
