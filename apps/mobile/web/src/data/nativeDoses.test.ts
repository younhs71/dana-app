import { describe, expect, it, vi } from 'vitest'

// 네이티브가 답하지 않은 약의 status·movedAt을 빼고 보내는 모양 그대로
const made: { at: string | null } = { at: null }
vi.mock('../bridge/core', () => ({
  DanaCore: {
    dbSelect: async () => ({ rows: made.at ? [{ id: 's', created_at: made.at }] : [] }),
    doses: async () => ({
      doses: [
        { id: 'o1', scheduleId: 's', bundleId: 'b', slot: 'morning', plannedAt: '2026-12-06T08:00', quiet: false },
        {
          id: 'o2',
          scheduleId: 's',
          bundleId: 'b',
          slot: 'dinner',
          plannedAt: '2026-12-06T19:00',
          quiet: false,
          status: 'taken',
          movedAt: null,
        },
      ],
    }),
  },
}))

describe('K2 아이 폰 약 물음 — 네이티브 회차', () => {
  it('status가 빠진 회차는 null(답 없음)로 받는다', async () => {
    const { nativeStore } = await import('./store')
    const ds = await nativeStore.doses('2026-12-06', 'p')
    expect(ds[0].status).toBeNull()
    expect(ds[0].movedAt).toBeNull()
    expect(ds[1].status).toBe('taken')
  })

  it('I-030: 약을 등록한 때보다 앞선 오늘 회차(답 없음)는 묻지 않는다 · 답한 회차는 그대로', async () => {
    const { nativeStore } = await import('./store')
    made.at = new Date('2026-12-06T12:45:00').toISOString()
    const ds = await nativeStore.doses('2026-12-06', 'p')
    made.at = null
    expect(ds.map((d) => d.id)).toEqual(['o2'])
  })
})
