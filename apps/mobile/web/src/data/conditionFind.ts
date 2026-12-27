import type { CondItem, ConditionList } from './conditionList'

/**
 * 병 이름 찾기 규칙 여섯 단계(APP-CMN-COM-8, 명세 v4.109). 위 단계에서 하나라도 나오면 아래는 보지 않는다.
 * ① 이름 같음 ② 찾는 말 같음(넓은 말이면 이어진 이름 모두) ③ 앞부분 ④ 안에 듦 ⑤ 초성 ⑥ 한두 글자 틀림.
 * 한글을 적는 도중(천시 → 천식)에도 나오게 ③ · ④는 낱자(자모)로 견준다.
 */
export type Hit = {
  item: CondItem
  /** 이름이 아니라 이 찾는 말로 찾았다 */
  via?: string
  step: 1 | 2 | 3 | 4 | 5 | 6
}

const CHO = [...'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ']
const JUNG = 'ㅏ ㅐ ㅑ ㅒ ㅓ ㅔ ㅕ ㅖ ㅗ ㅗㅏ ㅗㅐ ㅗㅣ ㅛ ㅜ ㅜㅓ ㅜㅔ ㅜㅣ ㅠ ㅡ ㅡㅣ ㅣ'.split(' ')
const JONG =
  ' ㄱ ㄲ ㄱㅅ ㄴ ㄴㅈ ㄴㅎ ㄷ ㄹ ㄹㄱ ㄹㅁ ㄹㅂ ㄹㅅ ㄹㅌ ㄹㅍ ㄹㅎ ㅁ ㅂ ㅂㅅ ㅅ ㅆ ㅇ ㅈ ㅊ ㅋ ㅌ ㅍ ㅎ'.split(' ')

/** 견줄 때 쓰는 글(서버 community/filter.py의 key와 같은 뜻): 띄어쓰기 · 가운뎃점 · 괄호 · 기호 · 대소문자를 없앤다 */
export const findKey = (s: string) =>
  s
    .replace(/[ㄱ-ㅣ]/g, (c) => ` ${c} `) // NFKC가 낱자를 옛 자모로 바꾸지 않게 따로 둔다
    .split(' ')
    .map((p) => (/^[ㄱ-ㅣ]$/.test(p) ? p : p.normalize('NFKC').toLowerCase()))
    .join('')
    .replace(/[^\p{L}\p{N}]/gu, '')

const code = (ch: string) => ch.charCodeAt(0) - 0xac00
const isSyllable = (ch: string) => code(ch) >= 0 && code(ch) < 11172
function jamo(ch: string): string {
  if (!isSyllable(ch)) return ch
  const n = code(ch)
  return CHO[Math.floor(n / 588)] + JUNG[Math.floor((n % 588) / 28)] + JONG[n % 28]
}
const initials = (s: string) => [...s].map((ch) => (isSyllable(ch) ? CHO[Math.floor(code(ch) / 588)] : ch)).join('')

type Entry = {
  item: CondItem
  /** 찾는 말이면 그 말(이름이면 없음) */
  via?: string
  key: string
  jamo: string
  /** 글자마다 낱자가 시작하는 자리 */
  starts: number[]
  initials: string
}

function entry(item: CondItem, text: string, via?: string): Entry {
  const key = findKey(text)
  const starts: number[] = []
  let j = ''
  for (const ch of key) {
    starts.push(j.length)
    j += jamo(ch)
  }
  return { item, via, key, jamo: j, starts, initials: initials(key) }
}

const cache = new WeakMap<ConditionList, Entry[]>()
function entries(list: ConditionList): Entry[] {
  let all = cache.get(list)
  if (!all) {
    all = list.conditions.flatMap((c) => {
      const parts = c.name.split(/[·()]/).map((p) => p.trim())
      const inner = parts.length > 1 ? parts.filter((p) => findKey(p).length >= 2) : []
      return [
        entry(c, c.name),
        // '가 · 나' '가(나)' 같은 이름은 나뉜 낱말로도 찾는다. 화면에는 이름 그대로
        ...inner.map((p) => entry(c, p)),
        ...[...c.aliases, ...c.broad].map((a) => entry(c, a, a)),
      ]
    })
    cache.set(list, all)
  }
  return all
}

/** 낱자를 몇 개 고치면 같아지는지. cap을 넘으면 cap + 1 */
function distance(a: string, b: string, cap: number): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++)
      row.push(Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)))
    if (Math.min(...row) > cap) return cap + 1
    prev = row
  }
  return prev[b.length]
}

/** within: 이 병들 안에서만(CMD2 '이 묶음에서 찾기') */
export function findConditions(list: ConditionList, typed: string, within?: string[]): Hit[] {
  const q = findKey(typed)
  if (!q) return []
  const only = within && new Set(within)
  const all = only ? entries(list).filter((e) => only.has(e.item.id)) : entries(list)
  /** 병마다 가장 가까운 하나. rank가 작을수록 먼저, 같으면 이름으로 찾은 것 · 짧은 이름 먼저 */
  const pick = (step: Hit['step'], rank: (e: Entry) => number | null): Hit[] => {
    const best = new Map<CondItem, { e: Entry; r: number }>()
    for (const e of all) {
      const near = rank(e)
      if (near === null) continue
      const r = near * 2 + (e.via ? 1 : 0)
      const was = best.get(e.item)
      if (!was || r < was.r) best.set(e.item, { e, r })
    }
    return [...best.values()]
      .sort((a, b) => a.r - b.r || a.e.item.name.length - b.e.item.name.length)
      .map(({ e }) => ({ item: e.item, ...(e.via ? { via: e.via } : {}), step }))
  }
  if ([...q].every((ch) => CHO.includes(ch)))
    return q.length < 2 ? [] : pick(5, (e) => (e.initials === q ? 0 : e.initials.startsWith(q) ? 1 : null))
  const j = [...q].map(jamo).join('')
  const steps: (() => Hit[])[] = [
    () => pick(1, (e) => (!e.via && e.key === q ? 0 : null)),
    () => pick(2, (e) => (e.via && e.key === q ? 0 : null)),
    () => pick(3, (e) => (e.key.startsWith(q) ? 0 : e.jamo.startsWith(j) ? 1 : null)),
    () => pick(4, (e) => (e.key.includes(q) ? 0 : e.starts.some((at) => e.jamo.startsWith(j, at)) ? 1 : null)),
    () => {
      // 두 글자 낱말은 견주지 않는다(다른 병으로 잘못 잇지 않게)
      if (q.length < 3) return []
      const cap = j.length <= 8 ? 1 : 2
      return pick(6, (e) => {
        const d = e.key.length < 3 ? cap + 1 : distance(j, e.jamo, cap)
        return d <= cap ? d : null
      })
    },
  ]
  for (const step of steps) {
    const hits = step()
    if (hits.length) return hits
  }
  return []
}

/** 적은 이름이 목록의 하나와 똑같이 맞으면 그 병(여럿이면 없음) */
export function sameCondition(list: ConditionList, typed: string): CondItem | null {
  const hits = findConditions(list, typed)
  return hits.length === 1 && hits[0].step <= 2 && hits[0].item.id ? hits[0].item : null
}
