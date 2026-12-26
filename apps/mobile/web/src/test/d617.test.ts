import { describe, expect, it } from 'vitest'
import { afterLines, answeredAtOf, byPlanned, countDone, earlierMissed, nextDose, todayState } from '../screens/Dose'
import { symptomLine } from '../screens/Body'
import type { Dose } from '../bridge/core'

/** 1회차 617 실기기 대화방 약 알림 반복 시험(결함대장 v4.20 D-617-03 · 04 · 08) */
const day = '2026-12-19'
const dose = (id: string, hm: string, status: Dose['status'] = null, moved: string | null = null): Dose => ({
  id,
  scheduleId: `s-${id}`,
  bundleId: `b-${id}`,
  slot: null,
  plannedAt: `${day}T${hm}:00`,
  quiet: false,
  status,
  movedAt: moved ? new Date(`${day}T${moved}:00`).toISOString() : null,
})

describe('D-617 대화방 오늘 요약 · 다음 · 지난 말', () => {
  it("D-617-08 · G-01: '오늘 n'은 먹었어요만 센다(안 먹어요는 세지 않음)", () => {
    const list = [dose('a', '00:45', 'taken'), dose('b', '00:55', 'not_taken'), dose('c', '01:05')]
    expect(countDone(list)).toBe('1/3')
    expect(countDone([])).toBe('0/0')
  })

  it('D-617-03: 다음은 가장 먼저 울릴 회차 — 미룬 회차(1:06)가 목록 앞에 있어도 1:05가 다음', () => {
    const list = [dose('a', '00:45', 'taken'), dose('b', '00:55', 'postponed', '01:06'), dose('c', '01:05')]
    expect(nextDose(list)?.id).toBe('c')
  })

  it('D-617-03: 오늘 펼침은 약 시각 순서 · 약 시각 표시, 미룬 것은 상태 칸에 따로', () => {
    const list = [dose('c', '01:05'), dose('b', '00:55', 'postponed', '01:06'), dose('a', '00:45', 'taken')]
    expect(byPlanned(list).map((d) => d.id)).toEqual(['a', 'b', 'c'])
    expect(todayState(list[1])).toBe('1:06에 다시')
    expect(todayState(list[2])).toBe('먹었어요')
    expect(todayState(dose('x', '02:00', 'not_taken'))).toBe('안 먹어요')
    expect(todayState(list[0])).toBe('아직')
  })

  it('D-617-04: 답한 회차 뒤 한 줄은 그 뒤 약 시각으로 고정 — 뒤 약을 미뤄도 바뀌지 않고, 앞 줄도 남는다', () => {
    const before = afterLines([dose('a', '00:45', 'taken'), dose('b', '00:55'), dose('c', '01:05')])
    const after = afterLines([
      dose('a', '00:45', 'taken'),
      dose('b', '00:55', 'not_taken'),
      dose('c', '01:05', 'postponed', '01:28'),
    ])
    expect(before.map((l) => [l.done.id, l.then?.plannedAt])).toEqual([['a', `${day}T00:55:00`]])
    expect(after.map((l) => [l.done.id, l.then?.plannedAt])).toEqual([
      ['a', `${day}T00:55:00`],
      ['b', `${day}T01:05:00`],
    ])
  })

  it("D-617-10: 1:51에 1:40 약을 답하면 이미 지난 1:50을 '알려 드릴게요'로 말하지 않는다", () => {
    const list = [dose('a', '01:40', 'taken'), dose('b', '01:50')]
    const at = answeredAtOf([{ id: 'a', taken_at: new Date(`${day}T01:51:00`).toISOString() }])
    expect(afterLines(list, at).map((l) => [l.done.id, l.then])).toEqual([['a', null]])
    // 1:45에 답했으면 1:50 알림을 말한다
    const early = answeredAtOf([{ id: 'a', updated_at: new Date(`${day}T01:45:00`).getTime() }])
    expect(afterLines(list, early)[0].then?.id).toBe('b')
  })

  it("D-617-09: 아픈 곳 기록 줄 '머리 · 심함 3/5 1:31 기록됨'(세기 모르면 곳만)", () => {
    const at = new Date(`${day}T01:31:00`).toISOString()
    expect(symptomLine({ id: 'r', place_name: '머리', severity_word: 'a3', created_at: at })).toBe(
      '아픈 곳 기록 · 머리 · 심함 3/5 1:31 기록됨',
    )
    expect(symptomLine({ id: 'r', place_name: '배', severity_word: 'c_much', created_at: at })).toBe(
      '아픈 곳 기록 · 배 · 많이 1:31 기록됨',
    )
    expect(symptomLine({ id: 'r', place_name: '머리', severity_word: null, created_at: at })).toBe(
      '아픈 곳 기록 · 머리 1:31 기록됨',
    )
  })

  it("G-05: 앞 약(1:40)이 답 없이 지났고 뒤 약(1:50)도 시각이 되면 '앞 약 기록이 아직 없어요' 한 줄 대상", () => {
    const list = [dose('a', '01:40'), dose('b', '01:50'), dose('c', '03:00')]
    const at = (hm: string) => new Date(`${day}T${hm}:00`).getTime()
    expect(earlierMissed(list, at('01:45'))).toBeNull()
    const m = earlierMissed(list, at('01:51'))
    expect([m?.earlier.id, m?.later.id]).toEqual(['a', 'b'])
    expect(earlierMissed([dose('a', '01:40', 'not_taken'), dose('b', '01:50')], at('01:51'))).toBeNull()
  })
})
