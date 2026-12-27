/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import postcss, { type Rule } from 'postcss'
import { describe, expect, it } from 'vitest'

/** NFR-ACC-001(개발표준: 누르는 곳 48px 이상 · 대비 4.5:1 이상). 색 · 높이는 CSS 토큰 값으로 잰다 */
const css = (f: string) => postcss.parse(readFileSync(join(process.cwd(), 'src/ui', f), 'utf8'))
const files = [css('dana-b4.css'), css('theme.css')]

function decls(selector: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const root of files)
    root.walkRules((r: Rule) => {
      if (r.parent?.type !== 'root' || !r.selectors.includes(selector)) return
      r.walkDecls((d) => {
        out[d.prop] = d.value
      })
    })
  return out
}
const base = decls(':root')
const PALETTES = ['', 'record', 'forest', 'ocean', 'lavender', 'rose']
const palette = (p: string) => ({ ...base, ...(p ? decls(`:root[data-pal='${p}']`) : {}) })
const value = (t: Record<string, string>, name: string): string => {
  const v = t[name]
  const ref = /^var\((--[\w-]+)\)$/.exec(v ?? '')
  return ref ? value(t, ref[1]) : v
}
const lum = (hex: string) => {
  expect(hex, '색 값').toMatch(/^#[0-9a-f]{6}$/i)
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

describe('대비 · 버튼 높이', () => {
  it('UT-COM-16: 본문 · 보조 글과 주 버튼 글은 색 6종 · 야간 모두 4.5:1 이상', () => {
    const themes = [...PALETTES.map(palette), { ...base, ...decls(':root[data-night]') }]
    for (const t of themes) {
      for (const text of ['--text', '--text-sub', '--text-faint'])
        for (const bg of ['--bg', '--bg-sunken', '--surface'])
          expect(ratio(value(t, text), value(t, bg)), `${text} / ${bg}`).toBeGreaterThanOrEqual(4.5)
      expect(ratio(value(t, '--on-primary'), value(t, '--primary'))).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('UT-COM-16: 버튼 높이는 48px 이상, 아래 주 버튼 64px, 크게 보기 주 버튼 68px', () => {
    const px = (name: string) => parseFloat(value(base, name))
    expect(px('--h-tap')).toBeGreaterThanOrEqual(48)
    expect(px('--h-btn-s')).toBeGreaterThanOrEqual(48)
    expect(px('--h-btn-m')).toBeGreaterThanOrEqual(48)
    expect(px('--h-btn-l')).toBeGreaterThanOrEqual(64)
    expect(decls('.btn.l').height).toBe('var(--h-btn-l)')
    expect(decls(':root[data-large] .btn.primary')['min-height']).toBe('68px')
  })
})
