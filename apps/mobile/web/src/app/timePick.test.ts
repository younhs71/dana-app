import { expect, it } from 'vitest'
import { ampmIn } from './timePick'

it('D-1226-66: 글 속의 시각에 오전 · 오후를 붙이고, 이미 붙은 것과 날짜는 그대로 둔다', () => {
  expect(ampmIn('약 2개 등록 · 18:51')).toBe('약 2개 등록 · 오후 6:51')
  expect(ampmIn('점심 약 12:30 → 13:00 · 8:05 바뀜')).toBe('점심 약 오후 12:30 → 오후 1:00 · 오전 8:05 바뀜')
  expect(ampmIn('오후 6:30에 알려 드릴게요 · 12/27부터 · 4/5')).toBe('오후 6:30에 알려 드릴게요 · 12/27부터 · 4/5')
})
