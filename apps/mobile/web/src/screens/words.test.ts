import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 문구 점검(B5 6.3 · 테스트계획 3장): 화면 글에 쓰지 않는 말.
 * '안 먹었어요'는 사람이 직접 고르는 답 버튼(S8)에서만 허용 → 화면 파일에는 아직 없음.
 */
const BANNED = ['놓친', '연속', '좋아졌', '나빠졌', '때문에', '효과', '달성', '안 먹었', '환자분', '입력']

describe('화면 문구', () => {
  const dir = join(__dirname)
  const files = readdirSync(dir).filter((f) => f.endsWith('.tsx'))
  for (const f of files) {
    it(`${f}에 쓰지 않는 말이 없다`, () => {
      const text = readFileSync(join(dir, f), 'utf8')
        .split('\n')
        .filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*'))
        .join('\n')
      for (const w of BANNED) expect(text.includes(w), `${f}: '${w}'`).toBe(false)
    })
  }
})
