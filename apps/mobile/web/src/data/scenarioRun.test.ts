import { describe, expect, it } from 'vitest'
import { endsOnOf, runScenarios } from './scenarioRun'
import { memoryStore } from './store'

/** W3: 등록 직후(서버가 ends_date을 계산해 돌려주기 전)에도 약 끝나는 날 안내(SC15)가 3일 전·하루 전·당일에 나온다 */
describe('약 끝나는 날(SC15)', () => {
  it('ends_date이 없으면 처방일 + 며칠분 − 1', () => {
    expect(endsOnOf({ prescribed_date: '2026-12-05', days_supply: 3 })).toBe('2026-12-07')
    expect(endsOnOf({ ends_date: '2026-12-10', prescribed_date: '2026-12-05', days_supply: 3 })).toBe('2026-12-10')
    expect(endsOnOf({ prescribed_date: '2026-12-05', days_supply: null })).toBeNull()
  })

  for (const [day, when] of [
    ['2026-12-04', '3일 뒤'],
    ['2026-12-06', '내일'],
    ['2026-12-07', '오늘'],
  ] as const) {
    it(`${day} → ${when}`, async () => {
      const s = memoryStore('me', () => new Date(`${day}T08:30:00`))
      await s.write('scenario_def', {
        id: 'd15',
        code: 'SC15',
        priority: 4,
        enabled: true,
        bypass_quiet: false,
        text: '{name} 약이 {when} 끝나요',
        buttons: ['새 약 넣기', '그만 먹어요'],
      })
      await s.write('chat_room', { id: 'room', person_id: 'me', kind: 'yeonami' })
      await s.write('med_bundle', { id: 'b1', person_id: 'me', name: '12/5 약', status: 'active', kind: 'single' })
      await s.write('medication', {
        id: 'm1',
        person_id: 'me',
        bundle_id: 'b1',
        name: '약A',
        prescribed_date: '2026-12-05',
        days_supply: 3,
        remind_before_end: true,
        is_prn: false,
      })
      const n = await runScenarios(s, 'me', { now: new Date(`${day}T08:30:00`) })
      expect(n).toBe(1)
      const msgs = await s.select('chat_message', { person_id: 'me' })
      expect(msgs[0].scenario_code).toBe('SC15')
      expect(String(msgs[0].body)).toContain(when)
    })
  }

  it('보호자가 챙기는 사람 방: only로 고른 코드만(W3)', async () => {
    const day = '2026-12-06'
    const s = memoryStore('mom', () => new Date(`${day}T08:30:00`))
    for (const [code, text] of [
      ['SC15', '{name} 약이 {when} 끝나요'],
      ['SC12', '알림이 늦게 올 수 있어요'],
    ])
      await s.write('scenario_def', {
        id: code,
        code,
        priority: 4,
        enabled: true,
        bypass_quiet: false,
        text,
        buttons: [],
      })
    await s.write('chat_room', { id: 'room', person_id: 'kid', kind: 'yeonami' })
    await s.write('med_bundle', { id: 'b1', person_id: 'kid', name: '12/5 약', status: 'active', kind: 'single' })
    await s.write('medication', {
      id: 'm1',
      person_id: 'kid',
      bundle_id: 'b1',
      name: '약A',
      prescribed_date: '2026-12-05',
      days_supply: 3,
      is_prn: false,
    })
    const n = await runScenarios(s, 'kid', { now: new Date(`${day}T08:30:00`), alarmOk: false }, ['SC15'])
    expect(n).toBe(1)
    const msgs = await s.select('chat_message', { person_id: 'kid' })
    expect(msgs.map((m) => m.scenario_code)).toEqual(['SC15'])
  })
})
