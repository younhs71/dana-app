// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** D-0102-02: '.check'는 동그라미 체크 부품이면서 노란 확인 표시(.chip.check · .stepper.check)로도 쓴다 */
describe('동그라미 체크 모양', () => {
  it('노란 확인 칩과 1회 양 추정 칸에는 닿지 않는다', () => {
    const css = readFileSync('src/ui/theme.css', 'utf8')
    const rule = css.match(/^(\.check[^{\n]*) \{\n {2}flex: none;/m)![1]
    document.body.innerHTML = '<i class="check"></i><i class="chip s check"></i><i class="stepper check"></i>'
    expect([...document.querySelectorAll(rule)].map((e) => e.className)).toEqual(['check'])
  })
})
