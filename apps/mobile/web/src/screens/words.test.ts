import { describe, expect, it } from 'vitest'

/**
 * 문구 점검(B5 6.3 · 테스트계획 3장): 화면 글에 쓰지 않는 말.
 * '안 먹었어요'는 사람이 직접 고르는 답 버튼(S8 밤 정리, Body.tsx)에서만 허용.
 */
const BANNED = ['놓친', '연속', '좋아졌', '나빠졌', '때문에', '효과', '달성', '안 먹었', '환자분', '입력']
const files = import.meta.glob('./*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('화면 문구', () => {
  for (const [f, raw] of Object.entries(files)) {
    it(`${f}에 쓰지 않는 말이 없다`, () => {
      const text = raw
        .split('\n')
        .filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*'))
        .join('\n')
      const allowed = f.endsWith('Body.tsx') ? text.replaceAll('안 먹었어요', '') : text
      for (const w of BANNED) expect(allowed.includes(w), `${f}: '${w}'`).toBe(false)
    })
  }
  it('화면 파일을 찾았다', () => expect(Object.keys(files).length).toBeGreaterThan(4))
})
