// @vitest-environment jsdom
import { act, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId, todayIso } from '../data/store'
import { ImportantTimer } from '../screens/Body'
import { makeCtx, renderWith } from './render'

/** D-039 S3 중요 증상 시간 재기: 끝났어요는 경고색 큰 면, 가족 번호가 있으면 전화 버튼, 없으면 번호 적기 길 */
async function timer(phone: string | null) {
  const ctx = makeCtx()
  const people = memoryPeople(ctx.store, ctx.me)
  const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
  ctx.me.id = me
  if (phone) await ctx.store.write('person', { id: me, guardian_phone: phone })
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
  const openInfo = vi.fn()
  renderWith(<ImportantTimer recordId={rec} onDone={vi.fn()} openInfo={openInfo} />, ctx, me)
  await act(async () => {
    await new Promise((r) => setTimeout(r, 40))
  })
  return openInfo
}

describe('D-039 S3', () => {
  it('번호가 있으면 가족에게 전화', async () => {
    await timer('010-0000-0000')
    expect(screen.getByTestId('S3-call-family').getAttribute('href')).toMatch(/^tel:/)
    expect(screen.queryByTestId('S3-add-phone')).toBeNull()
    expect(screen.getByTestId('S3-done').className).toContain('warn')
  })

  it('UT-S3-05: 번호가 없으면 와이어프레임 안내 글 + 내 정보에서 번호 적기', async () => {
    const openInfo = await timer(null)
    expect(screen.queryByTestId('S3-call-family')).toBeNull()
    expect(screen.getByText('급할 때 걸 번호의 가족에게 바로 전화해요')).toBeTruthy()
    await act(async () => {
      screen.getByTestId('S3-add-phone').click()
    })
    expect(openInfo).toHaveBeenCalled()
  })
})
