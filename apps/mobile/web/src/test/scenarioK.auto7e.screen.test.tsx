// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { readShots } from '../data/photoShots'
import { todayIso } from '../data/store'

/** 시나리오 연결 7차(약 읽기 실패): 읽기는 1번만 자동으로 다시 한다. 시험 제목에 시나리오 ID를 둔다 */
const read = vi.hoisted(() => vi.fn())
vi.mock('../bridge/core', async (original) => {
  const real = await original<typeof import('../bridge/core')>()
  return { ...real, DanaCore: { readImage: read, dropPhoto: async () => undefined } }
})

describe('MN2 읽기 실패', () => {
  it('UT-MN2-V03: 읽기 실패 → 1번만 자동으로 다시 해 보고 그래도 안 되면 던짐(화면은 MN2e, ER-14)', async () => {
    read.mockRejectedValue(new Error('server'))
    HTMLImageElement.prototype.decode = async () => undefined
    HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,AA=='
    await expect(readShots(['data:image/jpeg;base64,AA=='], todayIso(), null, vi.fn(), () => true)).rejects.toThrow(
      'server',
    )
    expect(read).toHaveBeenCalledTimes(2)
  })
})
