/**
 * CI-01 디자인 검사 ①~③ (개발계획서 v4.0 B0, 개발지시문 v4.0 D-5, 디자인퍼블리싱가이드 v1.3 6-2). 실패하면 병합 금지.
 * ④ 화면 캡처 비교는 tests/visual(Playwright)에서 한다. 시나리오 UT-ALL-DSN01.
 *
 * ① 디자인 값: src/**\/*.tsx 에 색 직접 값(#hex · rgb()) 0개. style={{ }} 는 기준 46개(B2 84→67, B5 아이 폰 → 46)에서 늘면 실패(줄이기만).
 *    줄 끝에 `// design-ok: 이유` 가 있으면 그 줄은 예외(움직이는 값: 진행 % · 위치 계산).
 * ② CSS 단계: ui/*.css 의 :root 밖 font-size · border-radius · height · min-height 의 px 값이 단계 목록 안.
 *    단계 목록 = dana-b4.css 의 토큰 값 + dana-b4.css 가 쓰는 값(값의 기준은 그 파일 하나).
 *    theme.css 의 옛 값 25개(B5에서 27→25)(B0 정리 뒤, 화면 묶음 B1~B6에서 부품으로 옮길 것)는 늘면 실패(줄이기만).
 * ③ 중복 선택자: 같은 선택자를 theme.css 와 dana-b4.css 두 곳에 두면 실패. 한 파일 안에서 두 번 정의해도 실패.
 *    dana-b4.css(디자인 원본)는 같은 선택자 안 같은 속성을 두 번 정할 때만 실패.
 *    :where(선택자) 보완 규칙은 dana-b4.css 의 같은 선택자와 속성이 겹치면 실패.
 */
/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import postcss, { type Rule } from 'postcss'
import { describe, expect, it } from 'vitest'

/** 인라인 스타일 기준(12/12 main). 줄이면 이 숫자도 같이 줄인다 */
const STYLE_LIMIT = 46
/** theme.css 의 단계 밖 px 기준(B0 정리 뒤). 줄이면 이 숫자도 같이 줄인다 */
const THEME_OFF_SCALE_LIMIT = 25

const tsx = import.meta.glob('../**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
// CSS는 vitest가 빈 글로 바꿔 읽으므로(css 처리 끔) 파일을 바로 읽는다
const UI = join(process.cwd(), 'src/ui')
const css = Object.fromEntries(
  readdirSync(UI)
    .filter((f) => f.endsWith('.css'))
    .map((f) => [`./${f}`, readFileSync(join(UI, f), 'utf8')]),
)
const DESIGN = './dana-b4.css'
const appCss = Object.keys(css).filter((f) => f !== DESIGN)

const codeLines = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')) // 주석은 화면 값이 아니다(줄 번호는 유지)
    .split('\n')
    .map((l, i) => ({ n: i + 1, raw: src.split('\n')[i] ?? '', code: l.replace(/\/\/.*$/, '') }))
    .filter((l) => !/\/\/\s*design-ok:/.test(l.raw))

describe('① 디자인 값 (tsx)', () => {
  it('색 직접 값(#hex · rgb()) 0개', () => {
    const found: string[] = []
    expect(Object.keys(tsx).length).toBeGreaterThan(20)
    for (const [f, src] of Object.entries(tsx)) {
      if (f.endsWith('.test.tsx')) continue
      for (const l of codeLines(src))
        if (/#[0-9a-fA-F]{3,8}\b(?![-\w])|\brgba?\(|\bhsla?\(/.test(l.code)) found.push(`${f}:${l.n} ${l.code.trim()}`)
    }
    expect(found).toEqual([])
  })
  it(`style={{ }} ${STYLE_LIMIT}개 이하(늘리기 금지)`, () => {
    let n = 0
    for (const [f, src] of Object.entries(tsx)) {
      if (f.endsWith('.test.tsx')) continue
      for (const l of codeLines(src)) n += (l.code.match(/style=\{\{/g) ?? []).length
    }
    expect(n).toBeLessThanOrEqual(STYLE_LIMIT)
  })
})

// ── CSS 공통 ────────────────────────────────────────────────
const inKeyframes = (r: Rule) => r.parent?.type === 'atrule' && /keyframes/.test((r.parent as postcss.AtRule).name)
const context = (r: Rule) => {
  const at: string[] = []
  for (let p: postcss.Node | undefined = r.parent; p && p.type !== 'root'; p = p.parent)
    if (p.type === 'atrule') at.unshift(`@${(p as postcss.AtRule).name} ${(p as postcss.AtRule).params}`)
  return at.join(' ')
}
const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
const isRoot = (r: Rule) => r.selectors.every((s) => /^:root\b/.test(s.trim()))
if (!css[DESIGN]?.includes('--t-body')) throw new Error('dana-b4.css를 읽지 못함')
const parsed = Object.fromEntries(Object.entries(css).map(([f, s]) => [f, postcss.parse(s, { from: f })]))

describe('② CSS 단계 (font-size · border-radius · height px)', () => {
  const PROPS = /^(font-size|border-radius|height|min-height)$/
  const pxOf = (v: string) => [...v.matchAll(/(-?\d*\.?\d+)px/g)].map((m) => Number(m[1]))
  // 단계 목록: dana-b4.css 의 :root 토큰 값과, dana-b4.css 규칙이 쓰는 값
  const scale = new Set<number>([0])
  const TOKEN = /^--(t-|r-|radius$|h-|face)/ // 글자 · 모서리 · 높이 토큰만(간격 토큰은 아님)
  parsed[DESIGN].walkDecls((d) => {
    if (TOKEN.test(d.prop) || PROPS.test(d.prop)) pxOf(d.value).forEach((x) => scale.add(x))
  })
  const offScale = (f: string) => {
    const out: string[] = []
    parsed[f].walkDecls((d) => {
      const r = d.parent as Rule
      if (r.type !== 'rule' || isRoot(r) || !PROPS.test(d.prop) || /design-ok:/.test(String(d.raws.value?.raw ?? '')))
        return
      const next = d.next()
      if (next?.type === 'comment' && /design-ok:/.test(next.text)) return
      for (const x of pxOf(d.value)) if (!scale.has(x)) out.push(`${f}:${d.source?.start?.line} ${d.prop}: ${d.value}`)
    })
    return out
  }
  it('theme.css 밖의 앱 CSS는 단계 밖 값 0개', () => {
    expect(appCss.filter((f) => f !== './theme.css').flatMap(offScale)).toEqual([])
  })
  it(`theme.css 단계 밖 값 ${THEME_OFF_SCALE_LIMIT}개 이하(늘리기 금지)`, () => {
    const off = offScale('./theme.css')
    expect(off.length, off.join('\n')).toBeLessThanOrEqual(THEME_OFF_SCALE_LIMIT)
  })
})

describe('③ 중복 선택자', () => {
  type Seen = Map<string, { file: string; line: number; props: Set<string> }[]>
  const collect = (f: string, unwrapWhere: boolean) => {
    const seen: Seen = new Map()
    parsed[f].walkRules((r) => {
      if (inKeyframes(r)) return
      const props = new Set<string>()
      r.walkDecls((d) => void props.add(d.prop))
      for (const s0 of r.selectors) {
        const s = unwrapWhere ? norm(s0).replace(/^:where\((.*)\)$/, '$1') : norm(s0)
        const k = `${context(r)}|${s}`
        seen.set(k, [...(seen.get(k) ?? []), { file: f, line: r.source?.start?.line ?? 0, props }])
      }
    })
    return seen
  }
  const design = collect(DESIGN, false)

  it('앱 CSS 한 파일 안에서 같은 선택자 두 번 0', () => {
    const found: string[] = []
    for (const f of appCss)
      for (const [k, v] of collect(f, false))
        if (v.length > 1 && !k.endsWith('|:root')) found.push(`${f} ${k} (${v.map((x) => x.line).join(', ')}줄)`)
    expect(found).toEqual([])
  })
  it('dana-b4.css 안에서 같은 선택자 · 같은 속성 두 번 0', () => {
    const found: string[] = []
    for (const [k, v] of design) {
      if (v.length < 2) continue
      const all = v.flatMap((x) => [...x.props])
      const twice = all.filter((p, i) => all.indexOf(p) !== i)
      if (twice.length) found.push(`${k}: ${[...new Set(twice)].join(', ')}`)
    }
    expect(found).toEqual([])
  })
  it('앱 CSS와 dana-b4.css에 같은 선택자 0 (:where 보완은 속성이 겹치지 않을 때만)', () => {
    const found: string[] = []
    for (const f of appCss) {
      parsed[f].walkRules((r) => {
        if (inKeyframes(r)) return
        for (const s0 of r.selectors) {
          const s = norm(s0)
          const where = /^:where\((.*)\)$/.exec(s)
          const k = `${context(r)}|${where ? where[1] : s}`
          const d = design.get(k)
          if (!d) continue
          if (!where) {
            // :root 는 토큰 자리. 같은 토큰(--이름)을 두 곳에서 정하면 실패
            if (isRoot(r)) {
              const mine = r.nodes.filter((n) => n.type === 'decl').map((n) => (n as postcss.Declaration).prop)
              const dup = mine.filter((p) => d.some((x) => x.props.has(p)))
              if (dup.length) found.push(`${f}:${r.source?.start?.line} ${s} 토큰 ${dup.join(', ')}`)
            } else found.push(`${f}:${r.source?.start?.line} ${s}`)
            continue
          }
          const props: string[] = []
          r.walkDecls((x) => void props.push(x.prop))
          const clash = props.filter((p) => d.some((x) => x.props.has(p)))
          if (clash.length) found.push(`${f}:${r.source?.start?.line} ${s} 속성 ${clash.join(', ')}`)
        }
      })
    }
    expect(found).toEqual([])
  })
})

/** F-09 작은 화면(가이드 v1.5 12장): 최소 폭 300(가이드 v2.2 11-7) · N2 알람은 안에서 스크롤 · 앱은 세로 고정 */
describe('F-09 작은 화면 규칙', () => {
  it('body 최소 폭 300px(R-0101-01)', () => {
    expect(css['./theme.css']).toMatch(/:where\(body\)\s*\{[^}]*min-width:\s*300px/)
  })
  it('N2 전체화면 알람은 내용이 길면 안에서 스크롤(R-08)', () => {
    expect(css['./med.css']).toMatch(/\.n2-screen\s*\{[^}]*overflow-y:\s*auto/)
  })
  it('Manifest 세로 고정', () => {
    const m = readFileSync(join(process.cwd(), '../android/app/src/main/AndroidManifest.xml'), 'utf8')
    expect(m).toContain('android:screenOrientation="portrait"')
  })
})
