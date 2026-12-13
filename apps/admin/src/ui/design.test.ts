/**
 * CI-ADM-01 디자인 검사 ①~③(관리자 개발 계획서 v4.0 8장, ADM-CMN-06). 앱 web의 design.test.ts와 같은 규칙. 실패하면 병합 금지.
 * ④ 화면 캡처 비교(1280×900)는 tests/visual에서 한다.
 *
 * ① tsx에 색 직접 값(#hex · rgb() · hsl()) 0개, style={{ }} 0개(관리자 화면은 처음부터 0 — 늘리기 금지).
 * ② CSS 단계: ui/*.css의 :root 밖 font-size · border-radius · height · min-height px 값이 dana-admin.css 토큰 값 안.
 *    색도 :root 밖에서는 직접 값 금지(var(--a-…)만).
 * ③ 중복 선택자: 같은 선택자를 한 파일에서 두 번, 또는 dana-admin.css와 다른 CSS 두 곳에 두면 실패.
 */
/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import postcss, { type Rule } from 'postcss'
import { describe, expect, it } from 'vitest'

const STYLE_LIMIT = 0

const tsx = import.meta.glob('../**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const UI = join(process.cwd(), 'src/ui')
const css = Object.fromEntries(
  readdirSync(UI)
    .filter((f) => f.endsWith('.css'))
    .map((f) => [`./${f}`, readFileSync(join(UI, f), 'utf8')]),
)
const DESIGN = './dana-admin.css'
if (!css[DESIGN]?.includes('--a-t-body')) throw new Error('dana-admin.css를 읽지 못함')
const parsed = Object.fromEntries(Object.entries(css).map(([f, s]) => [f, postcss.parse(s, { from: f })]))
const isRoot = (r: Rule) => r.selectors.every((s) => /^:root\b/.test(s.trim()))
const COLOR = /#[0-9a-fA-F]{3,8}\b(?![-\w])|\brgba?\(|\bhsla?\(/

const codeLines = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .split('\n')
    .map((l, i) => ({ n: i + 1, code: l.replace(/\/\/.*$/, '') }))

describe('① 디자인 값 (tsx)', () => {
  it('색 직접 값 0개', () => {
    const found: string[] = []
    expect(Object.keys(tsx).length).toBeGreaterThan(1)
    for (const [f, src] of Object.entries(tsx)) {
      if (f.endsWith('.test.tsx')) continue
      for (const l of codeLines(src)) if (COLOR.test(l.code)) found.push(`${f}:${l.n} ${l.code.trim()}`)
    }
    expect(found).toEqual([])
  })
  it(`style={{ }} ${STYLE_LIMIT}개 이하`, () => {
    let n = 0
    for (const [f, src] of Object.entries(tsx)) {
      if (f.endsWith('.test.tsx')) continue
      for (const l of codeLines(src)) n += (l.code.match(/style=\{\{/g) ?? []).length
    }
    expect(n).toBeLessThanOrEqual(STYLE_LIMIT)
  })
})

describe('② CSS 단계 · 색 토큰', () => {
  const PROPS = /^(font-size|border-radius|height|min-height)$/
  const pxOf = (v: string) => [...v.matchAll(/(-?\d*\.?\d+)px/g)].map((m) => Number(m[1]))
  const scale = new Set<number>([0])
  parsed[DESIGN].walkDecls((d) => {
    if (/^--a-(t-|r|h-)/.test(d.prop)) pxOf(d.value).forEach((x) => scale.add(x))
  })
  it('단계 밖 px 0개', () => {
    const out: string[] = []
    for (const f of Object.keys(parsed))
      parsed[f].walkDecls((d) => {
        const r = d.parent as Rule
        if (r.type !== 'rule' || isRoot(r) || !PROPS.test(d.prop)) return
        for (const x of pxOf(d.value))
          if (!scale.has(x)) out.push(`${f}:${d.source?.start?.line} ${d.prop}: ${d.value}`)
      })
    expect(out).toEqual([])
  })
  it(':root 밖 색 직접 값 0개(토큰만)', () => {
    const out: string[] = []
    for (const f of Object.keys(parsed))
      parsed[f].walkDecls((d) => {
        const r = d.parent as Rule
        if (r.type === 'rule' && !isRoot(r) && COLOR.test(d.value)) out.push(`${f}:${d.source?.start?.line} ${d.prop}`)
      })
    expect(out).toEqual([])
  })
})

describe('③ 중복 선택자', () => {
  it('같은 선택자 두 번 0(한 파일 안 · 파일 사이)', () => {
    const seen = new Map<string, string[]>()
    for (const [f, root] of Object.entries(parsed))
      root.walkRules((r) => {
        if (r.parent?.type === 'atrule' && /keyframes/.test((r.parent as postcss.AtRule).name)) return
        for (const s of r.selectors) {
          const k = s.replace(/\s+/g, ' ').trim()
          seen.set(k, [...(seen.get(k) ?? []), `${f}:${r.source?.start?.line}`])
        }
      })
    const dup = [...seen].filter(([, v]) => v.length > 1).map(([k, v]) => `${k} (${v.join(', ')})`)
    expect(dup).toEqual([])
  })
})
