// @vitest-environment jsdom
import { act, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { Shell } from '../App'
import { memoryPeople } from '../data/people'
import { makeCtx, renderWith } from './render'
import { selfCtx } from './scenarioKit'

/** 밤 정리 알림(night)을 누르면 열리는 곳: 환자 폰 S8 · 보호자 폰 S8g(챙기는 사람) */
beforeEach(() => localStorage.clear())
const press = () => act(async () => void window.__danaOpen!('night'))

describe('D-0101-02 밤 정리 알림을 누르면', () => {
  it('UT-S8a-N1: 환자 폰은 내 밤 정리(S8)', async () => {
    const { ctx, me } = await selfCtx()
    renderWith(<Shell firstTime={false} />, ctx, me, me)
    await waitFor(() => expect(window.__danaOpen).toBeTruthy())
    await press()
    await waitFor(() => expect(screen.getByTestId('screen-S8').textContent).toContain('오늘 정리'))
    expect(screen.queryByTestId('screen-S8g')).toBeNull()
  })
  it.each(['none', 'child', 'own'] as const)(
    'UT-S8a-N2: 보호자 폰은 챙기는 사람(폰 %s)의 밤 정리(S8g)',
    async (kind) => {
      const ctx = makeCtx()
      const people = memoryPeople(ctx.store, ctx.me)
      const me = await people.createMe({ display_name: '서연', birth_year: null, relation: 'self', phone_kind: 'own' })
      ctx.me.id = me
      const kid = await people.createOther({
        display_name: '하늘이',
        birth_year: kind === 'child' ? 2018 : 1990,
        relation: 'child',
        phone_kind: kind,
        guardian_name: '엄마',
      })
      renderWith(<Shell firstTime={false} />, ctx, me, kid)
      await waitFor(() => expect(document.body.textContent).toContain('하늘이'))
      await press()
      await waitFor(() => expect(screen.getByTestId('screen-S8g').textContent).toContain('하늘이 오늘 정리'))
      expect(screen.queryByTestId('screen-S8')).toBeNull()
    },
  )
})
