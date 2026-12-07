import { describe, expect, it, vi } from 'vitest'
import { readEnvelope, namesMissing } from './photoRead'
import { fromNano, mixNano } from './nano'

const L = (...t: string[]) => t.map((text) => ({ text }))
const TODAY = '2026-12-05'
const nanoText = JSON.stringify({
  received: '2026-12-04',
  meds: [
    { name: '약가나정', amount: 1, unit: '정', times: 3, days: 5 },
    { name: '약다라캡슐', amount: 1, unit: '캡슐', times: 2, days: 5 },
  ],
})

describe('약 이름을 못 찾을 때만 Nano로 한 번 더(12/7 결정)', () => {
  it('규칙이 약 이름을 찾으면 Nano를 부르지 않고 사진만 지운다', async () => {
    const askNano = vi.fn()
    const dropPhoto = vi.fn(async () => undefined)
    const r = await readEnvelope(L('약가나정 1 3 5'), TODAY, null, { askNano, dropPhoto })
    expect(askNano).not.toHaveBeenCalled()
    expect(dropPhoto).toHaveBeenCalled()
    expect(r.viaNano).toBe(false)
    expect(r.meds.map((m) => m.name)).toEqual(['약가나정'])
  })

  it('약을 하나도 못 찾으면 Nano 결과를 쓴다', async () => {
    const onNano = vi.fn()
    const r = await readEnvelope(L('흐린 글씨 조각', '1일 3회 5일분'), TODAY, null, {
      askNano: async () => ({ unavailable: false, text: '```json\n' + nanoText + '\n```' }),
      dropPhoto: async () => undefined,
      onNano,
    })
    expect(onNano).toHaveBeenCalled()
    expect(r.viaNano).toBe(true)
    expect(r.meds.map((m) => [m.name, m.times, m.days])).toEqual([
      ['약가나정', 3, 5],
      ['약다라캡슐', 2, 5],
    ])
  })

  it('Nano 없는 폰·옛 앱(askNano 없음)이면 규칙 결과 그대로', async () => {
    const r = await readEnvelope(L('흐린 글씨 조각'), TODAY, null, {
      askNano: async () => {
        throw new Error('not implemented')
      },
      dropPhoto: async () => undefined,
    })
    expect(r).toMatchObject({ viaNano: false, meds: [] })
  })

  it('조합: 약 목록은 Nano, 칸 값은 규칙(규칙이 못 읽은 칸만 Nano)', () => {
    const rule = {
      meds: [{ name: '약가나정', amount: 2, unit: '정', times: null, days: 7 }],
      received: null,
      days: null,
      timesPerDay: null,
      hospital: null,
      pharmacy: null,
    }
    const m = mixNano(rule, fromNano(nanoText))
    expect(m.meds.map((x) => [x.name, x.amount, x.times, x.days])).toEqual([
      ['약가나정', 2, 3, 7],
      ['약다라캡슐', 1, 2, 5],
    ])
    expect(m.received).toBe('2026-12-04')
  })

  it('깨진 Nano 답은 빈 결과(지어내지 않음)', () => {
    expect(fromNano('죄송해요, 읽을 수 없어요').meds).toEqual([])
    expect(namesMissing([], false)).toBe(true)
  })
})
