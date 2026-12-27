// @vitest-environment jsdom
import { cleanup, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { candidates, pick, type Facts, type ScenarioDef } from '../data/scenarios'
import { memoryPeople } from '../data/people'
import { newId } from '../data/store'
import { renderWith } from './render'
import { selfCtx, settle } from './scenarioKit'
import { ask, click, room } from './scenarioH.kit'

const CODES = ['SC01', 'SC02', 'SC07', 'SC12', 'SC14', 'SC15', 'SC16']
const defs: ScenarioDef[] = CODES.map((code, i) => ({
  code,
  priority: i + 1,
  enabled: true,
  bypass_quiet: false,
  text: '',
  buttons: [],
}))
const facts = (over: Partial<Facts> = {}): Facts => ({
  now: new Date('2026-12-05T14:00:00'),
  newMedStarts: ['2026-12-04'],
  takenToday: [new Date('2026-12-05T12:00:00').toISOString()],
  prnDoses: [{ id: 'p1', taken_at: new Date('2026-12-05T12:30:00').toISOString(), answered: false }],
  placeDays: {},
  lastRecordDate: '2026-12-03',
  firstRecordDate: '2026-12-01',
  justAddedBundle: null,
  alarmOk: false,
  visits: [{ id: 'v1', at: '2026-12-12T10:00' }],
  endings: [{ bundleId: 'b1', name: '약A', endsOn: '2026-12-08' }],
  prnOverlap: { days: 3, withSymptom: 2 },
  sentToday: 0,
  lastKey: {},
  ...over,
})

describe('대화방 시나리오 조건과 버튼 이동', () => {
  it('IT-R-037N: 조건이 맞을 때만 한 번 · 하루 3개 · 조용한 시간에는 보내지 않음', () => {
    const f = facts()
    expect(
      candidates(f)
        .map((c) => c.code)
        .sort(),
    ).toEqual(CODES)
    expect(
      candidates(
        facts({
          newMedStarts: [],
          prnDoses: [],
          lastRecordDate: '2026-12-05',
          alarmOk: true,
          visits: [],
          endings: [],
          prnOverlap: { days: 0, withSymptom: 0 },
        }),
      ),
    ).toEqual([])
    const first = pick(defs, f)
    expect(first.send.map((c) => c.code)).toEqual(['SC01', 'SC02', 'SC07'])
    expect(first.held).toHaveLength(4)
    expect(pick(defs, facts({ sentToday: 3 })).send).toEqual([])
    const lastKey = Object.fromEntries(candidates(f).map((c) => [c.code, c.key]))
    expect(pick(defs, facts({ lastKey }))).toEqual({ send: [], held: [] })
    expect(pick(defs, facts({ now: new Date('2026-12-05T23:00:00') })).send).toEqual([])
  })

  it('IT-R-037N: 카드 버튼이 정해진 화면으로 감(SC01 · SC07 · SC06 · SC13)', async () => {
    const cases: [string, string, string, boolean][] = [
      ['SC01', '불편해요', 'symptom', false],
      ['SC07', '지금 적기', 'night', false],
      ['SC06', '지난 기록', 'records', true],
      ['SC13', '코드 보기', 'invite', true],
    ]
    for (const [code, label, to, guardian] of cases) {
      const { ctx, me } = await selfCtx()
      if (code === 'SC06')
        await ctx.store.write('scenario_def', { id: newId(), code, buttons: JSON.stringify([label, '알았어요']) })
      // SC06 · SC13은 보호자에게 가는 카드라 내가 챙기는 아이 방에서 누른다
      let who = me
      if (guardian) {
        who = await memoryPeople(ctx.store, ctx.me).createOther({
          display_name: '하늘이',
          birth_year: 2016,
          relation: 'child',
          phone_kind: 'child',
        })
        if (!(await ctx.store.select('care_link', { person_id: who, guardian_id: me })).length)
          await ctx.store.write('care_link', { id: newId(), person_id: who, guardian_id: me, permission: 'manage' })
      }
      await ask(ctx, who, code, `${code} 물음`)
      const go = vi.fn()
      renderWith(room({ go }), ctx, me, who)
      await settle()
      await click(await screen.findByRole('button', { name: label }))
      await waitFor(() => expect(go).toHaveBeenCalledWith(to))
      cleanup()
    }
  })
})
