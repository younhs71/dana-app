import { describe, expect, it } from 'vitest'

/** UT-ICON-V01(워딩 기준 12장): 화면 글에 색 그림글자를 쓰지 않는다 — 선 아이콘(ui/icons.tsx)만. */
const files = import.meta.glob(['../screens/*.tsx', '../ui/**/*.tsx', '../app/*.{ts,tsx}', '../data/*.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const EMOJI = /[\u{1F300}-\u{1FAFF}]|\u{2601}|\u{FE0F}|\u{270F}/u

describe('UT-ICON-V01 색 그림글자 없음', () => {
  it('화면 · 문구 파일에 그림글자가 없다', () => {
    const hit = Object.entries(files)
      .filter(([f]) => !f.includes('.test.'))
      .filter(([, t]) => EMOJI.test(t))
      .map(([f]) => f)
    expect(Object.keys(files).length).toBeGreaterThan(40)
    expect(hit).toEqual([])
  })
})
