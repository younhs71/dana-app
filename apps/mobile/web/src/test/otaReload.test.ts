import { afterEach, describe, expect, it, vi } from 'vitest'
import { isReload } from '../app/otaLive'

/** D-1226-59: 화면 안에서 다시 연 것은 '새 판이 떴다'고 알리지 않는다 */
describe('isReload', () => {
  afterEach(() => vi.restoreAllMocks())
  const nav = (type: string) =>
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type } as unknown as PerformanceEntry])

  it('다시 열기(reload)만 참', () => {
    nav('reload')
    expect(isReload()).toBe(true)
    nav('navigate')
    expect(isReload()).toBe(false)
  })
})
