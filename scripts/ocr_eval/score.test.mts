// node --experimental-strip-types --test scripts/ocr_eval/  (가명·가상 약만)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { coreName, normName, similarity } from './common.mts'
import { scorePhoto, summarize } from './score.mts'
import { parseEnvelope } from '../../apps/mobile/web/src/data/envelope.ts'

const med = (name: string, a: number, u: string, t: number | null, d: number | null) => ({
  name,
  dose_amount: a,
  dose_unit: u,
  times_per_day: t,
  days: d,
})

test('이름 정규화: 공백·괄호·단위 표기', () => {
  assert.equal(normName('약A정 10 ㎎ (성분)'), '약a정10mg')
  assert.equal(coreName('약A정 10밀리그램'), '약a정')
  // 처방전 표기: 약품 코드·(약)·[함량]·/1정
  assert.equal(normName('123456789 (약) 약B 정 [10mg/1정]'), normName('약B정 10mg'))
  assert.equal(normName('약C정 [1TAB]'), '약c정')
  assert.ok(similarity('약가나정', '약가니정') > 0.85)
})

test('모두 맞으면 고칠 칸 0', () => {
  const ref = { file: 'p1', kind: '약봉투' as const, meds: [med('약A정 10mg', 1, '정', 3, 5)], received: '2026-12-04' }
  const s = scorePhoto(ref, { ...ref })
  assert.equal(s.cellsToFix, 0)
  assert.equal(s.allOk, true)
})

test('누락·가짜·일수 틀림을 센다', () => {
  const ref = {
    file: 'p2',
    meds: [med('약A정 10mg', 1, '정', 3, 5), med('약B캡슐', 0.5, '캡슐', 2, 5)],
    received: '2026-12-04',
  }
  const app = { file: 'p2', meds: [med('약A정 10mg', 1, '정', 3, 7), med('복약안내정', 1, '정', 3, 7)], received: null }
  const s = scorePhoto(ref, app)
  const types = s.diffs.map((d) => d.type).sort()
  assert.deepEqual(types, ['가짜 약 후보', '약 누락', '일수 틀림', '조제일 못 읽음'])
  // 약B 누락: 이름 + 4칸, 약A 일수 1, 가짜 1, 조제일 1
  assert.equal(s.cellsToFix, 8)
  const m = summarize([s])
  assert.equal(m.nameExact, 50)
  assert.equal(m.field.days, 0)
})

test('앱 해석 결과를 그대로 채점에 넣을 수 있다', () => {
  const e = parseEnvelope(
    ['조제일자 2026.12.04', '약A정 10mg 1 3 5', '1일 3회 5일분'].map((text) => ({ text })),
    '2026-12-05',
  )
  const app = {
    file: 'p3',
    meds: e.meds.map((m) => med(m.name, m.amount, m.unit, e.timesPerDay, e.days)),
    received: e.received,
  }
  const s = scorePhoto({ file: 'p3', meds: [med('약A정 10mg', 1, '정', 3, 5)], received: '2026-12-04' }, app)
  assert.equal(s.cellsToFix, 0)
})

test('사전 맞추기 채점: 있는 이름은 바르게·다르게·확인 필요, 없는 이름은 맞춰 버림·확인 필요', () => {
  const n = (name: string) => ({ ...med(name, 1, '정', null, null), dose_amount: null, dose_unit: null })
  const ref = {
    file: 'p9',
    meds: [
      { ...n('약가정 10mg'), in_dict: true },
      { ...n('약나정'), in_dict: true },
      { ...n('약다정'), in_dict: true },
      { ...n('가상라정'), in_dict: false },
      { ...n('가상마정'), in_dict: false },
    ],
    received: null,
  }
  const app = {
    file: 'p9',
    meds: [
      { ...n('약가정10밀리그램'), how: 'exact', needs_check: false },
      { ...n('약나정'), how: 'exact', needs_check: false },
      { ...n('약다정'), how: null, needs_check: true },
      { ...n('가상라정'), how: null, needs_check: true, suggest: '약라정' },
      { ...n('가상마정'), how: 'near', needs_check: false },
    ],
    received: null,
  }
  const d = summarize([scorePhoto(ref, app)]).dict
  assert.deepEqual(
    { ...d },
    { realTotal: 3, realOk: 2, realWrong: 0, realCheck: 1, realMissing: 0, fakeTotal: 2, fakeMatched: 1, fakeCheck: 1, fakeMissing: 0, fakeSuggest: 1 },
  )
  // 사전 없이 해석한 결과(needs_check 없음)는 사전 채점을 하지 않는다
  assert.equal(scorePhoto(ref, { ...app, meds: app.meds.map(({ how, needs_check, suggest, ...m }) => m) }).dict, null)
})

test('약 완전 일치: 이름과 정답 있는 칸이 모두 같아야', () => {
  const ref = { file: 'p10', meds: [med('약가정 10mg', 1, '정', 3, 5), med('약나정', 1, '정', 2, 5)], received: null }
  const app = { file: 'p10', meds: [med('약가정 10mg', 1, '정', 3, 5), med('약나정', 1, '정', 3, 5)], received: null }
  assert.equal(summarize([scorePhoto(ref, app)]).medFull, 50)
})
