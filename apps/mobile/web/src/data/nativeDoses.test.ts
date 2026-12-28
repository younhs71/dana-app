import { describe, expect, it, vi } from 'vitest'

// 네이티브가 답하지 않은 약의 status·movedAt을 빼고 보내는 모양 그대로
const made: { at: string | null } = { at: null }
const calls: { name: string; first?: boolean }[] = []
vi.mock('../bridge/core', () => ({
  DanaCore: {
    dbSelect: async (o: { first?: boolean }) => {
      calls.push({ name: 'dbSelect', first: o.first })
      return { rows: made.at ? [{ id: 's', created_at: made.at }] : [] }
    },
    dbWrite: async () => ({ id: 'x' }),
    doseAnswer: async (o: { first?: boolean }) => {
      calls.push({ name: 'doseAnswer', first: o.first })
      return { ok: true }
    },
    doses: async (o: { first?: boolean }) => {
      calls.push({ name: 'doses', first: o.first })
      return {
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
      }
    },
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

describe('D-1226-87 약 알람 화면이 바로 열리게', () => {
  const asked = () => calls.filter((c) => c.name === 'doses').length

  it('읽는 중인 같은 날은 함께 쓰고, 그 사이 적으면 다시 읽는다', async () => {
    const { nativeStore } = await import('./store')
    calls.length = 0
    await Promise.all([1, 2, 3].map(() => nativeStore.doses('2026-12-06', 'p')))
    expect(asked()).toBe(1)
    const before = nativeStore.doses('2026-12-06', 'p')
    void nativeStore.write('dose_occurrence', { id: 'o1' })
    await Promise.all([before, nativeStore.doses('2026-12-06', 'p')])
    expect(asked()).toBe(3)
    await nativeStore.doses('2026-12-06', 'p')
    expect(asked()).toBe(4)
  })

  it('알람 화면의 읽기 · 답은 모두 다른 줄로 가고, 뒤 화면의 읽기를 함께 쓰지 않는다', async () => {
    const { nativeStore } = await import('./store')
    calls.length = 0
    const behind = nativeStore.doses('2026-12-06', 'p')
    const from = calls.length
    const mine = nativeStore.first!.doses('2026-12-06', 'p')
    // 알람 화면은 하나씩 기다리지 않고 한꺼번에 묻는다
    expect(calls.slice(from)).toEqual(
      ['doses', 'dbSelect', 'dbSelect', 'dbSelect'].map((name) => ({ name, first: true })),
    )
    await Promise.all([behind, mine])
    calls.length = 0
    await nativeStore.first!.doses('2026-12-06', 'p')
    await nativeStore.first!.answer('o1', 'taken', { personId: 'p' })
    expect(calls.length).toBeGreaterThan(2)
    expect(calls.every((c) => c.first)).toBe(true)
  })
  it('알람으로 열렸는지 묻는 동안과 알람 화면이 뜰 때까지 뒤 화면의 읽기만 세운다', async () => {
    const { nativeStore } = await import('./store')
    const { holdBehind, releaseBehind } = await import('../app/alarmGate')
    const settle = () => new Promise((r) => setTimeout(r, 0))
    // 알람: 두 번 물어 한 번만 회차를 받아도(폰은 한 번만 건넨다) 뜰 때까지 세운다
    calls.length = 0
    holdBehind(Promise.resolve('o1'))
    holdBehind(Promise.resolve(null))
    const behind = nativeStore.doses('2026-12-06', 'p')
    await nativeStore.first!.doses('2026-12-06', 'p')
    await settle()
    expect(calls.every((c) => c.first)).toBe(true)
    releaseBehind()
    await behind
    expect(calls.some((c) => !c.first)).toBe(true)
    // 알람이 아니면 답을 받자마자 푼다
    calls.length = 0
    holdBehind(Promise.resolve(null))
    await nativeStore.select('person')
    expect(calls).toHaveLength(1)
  })

  it('알람 화면이 끝내 안 떠도 5초 뒤에는 푼다', async () => {
    const { nativeStore } = await import('./store')
    const { holdBehind } = await import('../app/alarmGate')
    vi.useFakeTimers()
    calls.length = 0
    holdBehind(Promise.resolve('o1'))
    const read = nativeStore.select('person')
    await vi.advanceTimersByTimeAsync(4_900)
    expect(calls).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(200)
    await read
    expect(calls).toHaveLength(1)
    vi.useRealTimers()
  })
})
