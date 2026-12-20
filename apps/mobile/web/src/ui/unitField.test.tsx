// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Field } from './kit'

// D-1221-01(D-828-03 재발): 며칠분 · 기간 칸 입력에 붙던 글자 수 클래스 n2가 전체화면 알람 .n2(position:fixed)와
// 이름이 겹쳐 두 자리 숫자가 화면 왼쪽 밖에 그려졌다
describe('D-1221-01 단위 칸 글자 수 클래스', () => {
  it('UT-MN321-UNIT-01: 두 자리 숫자 입력은 unit-w2, 알람 클래스와 겹치지 않음', () => {
    const { container } = render(<Field unit="일" value="15" onChange={() => {}} />)
    const input = container.querySelector('input')!
    expect(input.className).toBe('unit-w2')
  })
  it('UT-MN321-UNIT-02: 화면 CSS에 한 단어 .n1~.n4 전역 규칙이 없다(다른 부품 클래스와 겹침 방지)', () => {
    for (const f of ['med.css', 'theme.css']) {
      const css = readFileSync(join(process.cwd(), 'src/ui', f), 'utf8')
      expect(css).not.toMatch(/(^|\}|\s)\.n[1-4]\s*\{/m)
    }
  })
})
