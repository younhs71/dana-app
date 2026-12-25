/**
 * 처방 약 읽기 용법 보강(희성님 12/25 지시문 · 카드 '허가 상세 받아 용법 칸 추가').
 *
 * 사진에서 용법 글 없이 '하루 1회'만 읽은 약은 아침 기본 칸 + 노란 확인(D-1220-OCR1)이다.
 * 그 약만 서버 약품 DB(drug_usage · GET /v1/drugs/usage)에서 허가 용법용량을 찾아,
 * 글에 취침 · 아침 · 점심 · 저녁 중 하나만 있으면 그 칸으로 바꾼다. 노란 확인은 어느 경우든 그대로 둔다.
 * 기존 읽기(envelope · medDraft fromRead)는 바꾸지 않고 그 뒤에 붙는 단계다. 조회 실패 · 못 찾음은 아침 그대로.
 */
import type { Slot } from './planner'
import type { Draft, DraftMed } from './medDraft'

/** 서버가 주는 후보(식약처 필드 이름 그대로) */
export interface UsageHit {
  ITEM_NAME: string
  ITEM_SEQ: string
  UD_DOC_DATA: string
  CANCEL_NAME: string
}

export type UsageLookup = (base: string) => Promise<UsageHit[] | null>

/** 약 이름에서 본 이름만: 뒤 괄호와 함량('10mg' · '2.5밀리그램' · '1g/5mL')을 뗀다 */
export function usageBase(name: string): string {
  const noParen = name.replace(/\s*[(（[].*$/, '')
  const m = noParen.match(
    /^(.*?)(\s*\d[\d.,/]*\s*(?:mg|g|ml|mcg|µg|μg|㎎|㎖|㎍|밀리그램|그램|밀리리터|마이크로그램|iu|단위|%).*)?$/i,
  )
  return (m?.[1] ?? noParen).trim()
}

/** 같은 단위를 한 글자로(mg↔밀리그램↔㎎ · g↔그램 · ml↔밀리리터↔㎖ · mcg↔마이크로그램↔㎍) */
export const UNIT_ALIAS: Record<string, string> = {
  mg: 'mg',
  밀리그램: 'mg',
  '㎎': 'mg',
  g: 'g',
  그램: 'g',
  ml: 'ml',
  밀리리터: 'ml',
  '㎖': 'ml',
  mcg: 'mcg',
  µg: 'mcg',
  μg: 'mcg',
  '㎍': 'mcg',
  마이크로그램: 'mcg',
}
const STRENGTH = /(\d+(?:\.\d+)?)\s*(mg|g|ml|mcg|µg|μg|㎎|㎖|㎍|밀리그램|그램|밀리리터|마이크로그램)/gi

/** 이름 속 함량들을 '10mg' 꼴로(여러 성분이면 여러 개) */
export function strengths(name: string): string[] {
  return [...name.matchAll(STRENGTH)].map((m) => `${Number(m[1])}${UNIT_ALIAS[m[2].toLowerCase()] ?? m[2]}`)
}

const key = (s: string) => s.replace(/[^0-9a-zA-Z가-힣]/g, '').toLowerCase()
const canceled = (h: UsageHit) => /취소|취하/.test(h.CANCEL_NAME || '')

/**
 * 후보 고르기: 허가 취소 · 취하는 뺀다 → 품목 코드가 같으면 그것 → 함량이 같은 것 → 본 이름이 같은 것 중 짧은 이름.
 * 읽은 함량이 있는데 같은 함량 품목이 없으면 고르지 않는다(다른 약일 수 있음)
 */
export function pickBest(hits: UsageHit[], ocrName: string, itemSeq?: string): UsageHit | null {
  const live = hits.filter((h) => !canceled(h))
  if (itemSeq) {
    const same = live.find((h) => h.ITEM_SEQ === itemSeq)
    if (same) return same
  }
  const base = key(usageBase(ocrName))
  const named = live.filter((h) => key(usageBase(h.ITEM_NAME)) === base)
  if (!named.length) return null
  const want = strengths(ocrName)
  if (!want.length) return [...named].sort((a, b) => a.ITEM_NAME.length - b.ITEM_NAME.length)[0]
  const wantKey = want.join('+')
  return named.find((h) => strengths(h.ITEM_NAME).join('+') === wantKey) ?? null
}

/** 용법 글의 복용 때: 취침(자기 전 · 잠자기 전) · 아침 · 점심 · 저녁 중 하나만 나오면 그 칸, 없거나 둘 이상이면 null */
export function usageSlot(text: string): Slot | null {
  const t = text.replace(/<[^>]+>/g, ' ')
  const found = new Set<Slot>()
  if (/취침|자기\s*전|잠자기|잠들기/.test(t)) found.add('bedtime')
  if (/아침/.test(t)) found.add('morning')
  if (/점심/.test(t)) found.add('lunch')
  if (/저녁/.test(t)) found.add('dinner')
  return found.size === 1 ? [...found][0] : null
}

export type UsageResult = 'db' | 'db_none' | 'not_found' | 'failed'

/** 보강 대상: 용법 글 없이 하루 1회로 정한 약(아침 한 칸 + 노란 확인, 필요할 때 약 · 합친 약 아님) */
const target = (m: DraftMed) =>
  Boolean(m.slotCheck) && !m.prn && m.lines.length === 1 && m.lines[0].slot === 'morning' && !m.lines[0].days

/** 지시문 기본(onlyOnceDaily)대로 1일 1회 약만 조회. 실패해도 멈추지 않고 그 약은 아침 그대로 */
export async function enrichUsage(
  draft: Draft,
  lookup: UsageLookup | undefined,
  timeoutMs = 4000,
): Promise<{ draft: Draft; results: Record<string, UsageResult> }> {
  const results: Record<string, UsageResult> = {}
  if (!lookup) return { draft, results }
  const meds = await Promise.all(
    draft.meds.map(async (m): Promise<DraftMed> => {
      if (!target(m)) return m
      const base = usageBase(m.name)
      if (base.replace(/\s/g, '').length < 2) {
        results[m.id] = 'not_found'
        return m
      }
      let hits: UsageHit[] | null
      try {
        hits = await Promise.race([lookup(base), new Promise<null>((ok) => setTimeout(() => ok(null), timeoutMs))])
      } catch {
        hits = null
      }
      if (hits === null) {
        results[m.id] = 'failed'
        return m
      }
      const best = pickBest(hits, m.name, m.registry)
      if (!best) {
        results[m.id] = 'not_found'
        return m
      }
      const slot = usageSlot(best.UD_DOC_DATA || '')
      if (!slot) {
        results[m.id] = 'db_none'
        return m
      }
      results[m.id] = 'db'
      return { ...m, lines: [{ ...m.lines[0], slot }] }
    }),
  )
  return { draft: { ...draft, meds }, results }
}
