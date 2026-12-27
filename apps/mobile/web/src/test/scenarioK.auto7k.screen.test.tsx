// @vitest-environment jsdom
import { cleanup, screen, waitFor } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { todayIso } from '../data/store'
import { DayRecords } from '../screens/Body'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'
import { click, room } from './scenarioH.kit'

const tz = process.env.TZ
beforeAll(() => {
  process.env.TZ = 'Asia/Seoul'
})
afterAll(() => {
  process.env.TZ = tz
})
afterEach(() => vi.useRealTimers())

describe('R1 지난 기록 · 물 · 잠 · 몸 상태', () => {
  it('IT-R-063N · IT-S-002E: 새벽(UTC로는 전날)에 적은 물 · 잠 · 몸 상태가 오늘 날짜에 합쳐져 R1에 보임', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T00:30:00+09:00') })
    const { ctx, me } = await selfCtx()
    expect(todayIso()).toBe('2026-12-27')
    expect(new Date().toISOString().slice(0, 10)).toBe('2026-12-26')
    renderWith(room(), ctx, me, me)
    await settle()
    const rows = async (kind: string) => ctx.store.select('health_log', { person_id: me, kind })
    const plus = async (item: string) => {
      await click(await screen.findByTestId('C1-plus'))
      await click(await screen.findByText(item))
    }
    for (const [cup, total] of [
      ['2잔', 2],
      ['1잔', 3],
    ] as const) {
      await plus('물 · 잠 기록')
      await click(await screen.findByRole('button', { name: cup }))
      await waitFor(async () => expect(Number((await rows('water'))[0]?.value)).toBe(total))
    }
    await plus('물 · 잠 기록')
    await click(await screen.findByRole('tab', { name: '잠' }))
    await click(screen.getByRole('button', { name: '7시간' }))
    await click(screen.getByTestId('C5-sleep-save'))
    await plus('몸 상태')
    await click(await screen.findByTestId('S4-good'))
    await waitFor(async () => expect(await rows('body')).toHaveLength(1))
    for (const kind of ['water', 'sleep', 'body']) {
      const r = await rows(kind)
      expect(r).toHaveLength(1)
      expect(r[0].local_date).toBe('2026-12-27')
    }
    cleanup()
    renderWith(<DayRecords onBack={vi.fn()} />, ctx, me, me)
    await settle(120)
    const text = document.body.textContent ?? ''
    expect(text).toContain('물 3잔')
    expect(text).toContain('잠 7시간')
    expect(text).toContain('오늘 몸 · ')
  })
})
