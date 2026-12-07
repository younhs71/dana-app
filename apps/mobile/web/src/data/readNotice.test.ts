import { describe, expect, it } from 'vitest'
import { readNotice } from './readNotice'

const env = (over = {}) => ({
  meds: [],
  received: '2026-12-04',
  days: null,
  timesPerDay: null,
  hospital: null,
  pharmacy: null,
  ...over,
})

describe('사진 읽기 안내(일부만 읽힘)', () => {
  it('다 읽었으면 안내 없음', () => {
    const n = readNotice(env(), [{ times: 3, days: 5 }])
    expect(n.lines).toEqual([])
  })

  it('이름 확인·횟수 일수 못 읽음·받은 날 못 읽음을 따로 알린다', () => {
    const n = readNotice(env({ received: null }), [
      { times: 3, days: 5, needsCheck: true },
      { times: null, days: null },
    ])
    expect(n).toMatchObject({ checkNames: 1, noSchedule: 1, noReceived: true })
    expect(n.lines).toHaveLength(3)
    expect(n.lines[1]).toContain('1개는')
  })

  it('약마다 없어도 사진 전체 값(1일 3회 5일분)이 있으면 읽은 것으로 본다', () => {
    const n = readNotice(env({ timesPerDay: 3, days: 5 }), [{ times: null, days: null }])
    expect(n.noSchedule).toBe(0)
  })

  it('모두 못 읽었으면 개수 없이 한 문장', () => {
    const n = readNotice(env(), [
      { times: null, days: null },
      { times: null, days: null },
    ])
    expect(n.lines[0]).toBe('하루 몇 번·며칠분은 읽지 못했어요. 다음 화면에서 골라 주세요.')
  })
})
