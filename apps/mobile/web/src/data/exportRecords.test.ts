import { describe, expect, it } from 'vitest'
import { collect, toCsv, toJson } from './exportRecords'
import { memoryStore } from './store'

describe('UT-COM-13 내 기록 내보내기(X7)', () => {
  it('한 사람 기록만, CSV는 BOM·수식 막기·따옴표', async () => {
    const s = memoryStore('me', () => new Date('2026-12-05T09:00:00'))
    await s.write('symptom_record', {
      id: 'r1',
      person_id: 'me',
      place_name: '머리',
      severity: 3,
      started_at: '2026-12-05T00:10:00Z',
      local_date: '2026-12-05',
      memo: '=1+1, "점심"',
      entered_via: 'self',
    })
    await s.write('symptom_record', { id: 'r2', person_id: 'other', place_name: '배', local_date: '2026-12-05' })
    await s.write('health_log', { id: 'h1', person_id: 'me', kind: 'water', value: '3', local_date: '2026-12-05' })
    const data = await collect(s, 'me')
    expect(data.symptom_record).toHaveLength(1)
    const csv = toCsv(data)
    expect(csv.startsWith('﻿날,시각,종류,내용,누가')).toBe(true)
    expect(csv).toContain('물(잔),3')
    expect(csv).toContain('"머리 · 세기 심함 3/5 · =1+1, ""점심"""')
    expect(JSON.parse(toJson(data)).tables.symptom_record[0].id).toBe('r1')
  })
  it('수식으로 시작하는 칸은 앞에 따옴표', () => {
    const csv = toCsv({ health_log: [{ local_date: '2026-12-05', kind: 'body', value: '=cmd', entered_via: 'self' }] })
    expect(csv).toContain("'=cmd")
  })
})
