import { describe, expect, it, vi } from 'vitest'
import { hasTrace, shareTrace, traceShot, traceStart, traceText } from './ocrTrace'

describe('읽은 줄 기록(D-617-11 재현용)', () => {
  it('새로 읽으면 지난 줄을 지우고, 좌표를 그대로 파일로 낸다', async () => {
    traceStart()
    traceShot({ shot: 0, viaNano: false, lines: [{ text: '옛 줄', x: 1, y: 2 }] })
    traceStart()
    expect(hasTrace()).toBe(false)
    traceShot({ shot: 0, viaNano: false, lines: [{ text: 'A약 1정', x: 10, y: 20, w: 30, h: 8, a: 1.2, p: 1 }] })
    const out = JSON.parse(traceText(657))
    expect(out.web).toBe(657)
    expect(out.shots).toHaveLength(1)
    expect(out.shots[0].lines[0]).toMatchObject({ text: 'A약 1정', x: 10, y: 20, a: 1.2 })
    const shareFile = vi.fn().mockResolvedValue(undefined)
    await shareTrace({ appInfo: async () => ({ web: 657 }), shareFile })
    expect(shareFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'dana-ocr-lines.json' }))
  })

  it('읽은 게 없으면 공유 창을 열지 않는다', async () => {
    traceStart()
    const shareFile = vi.fn()
    await shareTrace({ appInfo: async () => ({ web: 1 }), shareFile })
    expect(shareFile).not.toHaveBeenCalled()
  })
})
