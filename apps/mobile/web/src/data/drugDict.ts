/**
 * 약 이름 사전(허가 목록)으로 OCR 후보 이름 맞추기 — 폰 안에서만(사진에서 읽은 글은 서버로 보내지 않는다).
 * 사전은 서버 `GET /v1/drugs/dict`(주 1회 받기)의 모양 그대로: items = [item_seq, name_key, item_name, edi_code, canceled]
 * 근거: claude/다나_OCR약이름맞추기_비교안_v0.1.md(B안), claude/다나_약사전API_요청지시문_v0.1.md
 *
 * 맞추는 순서(앞에서 맞으면 멈춤):
 *  1. 처방전 보험 코드(9자리)가 사전에 있으면 그 약
 *  2. 이름 키(함량 포함)가 같은 약
 *  3. 함량 뺀 이름이 같은 약 — 함량이 여럿이면 OCR 함량과 같은 것, 모르면 맞추지 않음
 *  4. 잘린 이름: 사전 이름이 OCR 이름으로 시작하는 약이 하나뿐
 *  5. 한 글자 오인식: 자모 편집거리 비율 0.85 이상 중 가장 가까운 것(두 글자 조각 색인으로 후보만 비교)
 *  못 맞추면 이름은 그대로 두고 '확인 필요'
 *
 * 교정표(관리자 웹 A5, 사전 파일의 fix 칸 · 희성님 12/13 23:29): 맞추기 전에 '오인식 교정'(읽은 글 → 품목)이면 이름은
 * 그대로 두고 확인 필요 + '혹시 ○○?', 맞춘 품목이 '늘 확인'이면 이름은 바꾸되 확인 필요. 교정표가 없으면 예전과 같다.
 */
import type { Candidate, Envelope } from './envelope'

export type DictRow = [itemSeq: string, nameKey: string, itemName: string, edi: string | null, canceled: 0 | 1]

/** 교정표 항목: k misread(읽은 글 t → 품목 s, 제안만) · check(품목 s는 늘 확인). n은 사전 허가 이름 */
export interface FixItem {
  k: 'misread' | 'check'
  t?: string
  s: string
  n: string
}

export interface DictFile {
  v: number
  updated_at: string
  items: DictRow[]
  /** 교정표(없으면 예전과 같음). 모르는 k는 무시한다 */
  fix?: { v: number; items: FixItem[] }
}

export type MatchHow = 'code' | 'exact' | 'core' | 'prefix' | 'near' | 'fix'

export interface Match {
  itemSeq: string
  name: string
  how: MatchHow
  canceled: boolean
}

const UNITS: [RegExp, string][] = [
  [/밀리그램|밀리그람|㎎/g, 'mg'],
  [/마이크로그램|㎍/g, 'mcg'],
  [/밀리리터|㎖/g, 'ml'],
  [/그램/g, 'g'],
]

/** 서버 name_key와 같은 규칙(띄어쓰기·괄호·기호 빼기, 소문자) + 단위 표기 통일 */
export function key(s: string): string {
  let t = s.normalize('NFC').toLowerCase()
  t = t.replace(/\([^)]*\)?/g, '')
  for (const [re, v] of UNITS) t = t.replace(re, v)
  return t.replace(/[^0-9a-z가-힣ㄱ-ㅎ.]/g, '').replace(/\.(?!\d)/g, '')
}

const STRENGTH = /\d+(?:\.\d+)?(?:mg|mcg|ml|g|iu)(?:\/\d*(?:ml|g|정|캡슐))?/g

/** 함량을 뺀 이름 키 */
export function core(k: string): string {
  return k.replace(STRENGTH, '').replace(/\d+(?:\.\d+)?$/, '')
}

function strength(k: string): string | null {
  return k.match(STRENGTH)?.[0] ?? null
}

function jamo(s: string): string[] {
  return [...s.normalize('NFD')]
}

export function editRatio(a: string, b: string): number {
  const x = jamo(a)
  const y = jamo(b)
  const n = Math.max(x.length, y.length)
  if (!n) return 1
  const prev = Array.from({ length: y.length + 1 }, (_, i) => i)
  for (let i = 1; i <= x.length; i++) {
    let diag = prev[0]
    prev[0] = i
    for (let j = 1; j <= y.length; j++) {
      const tmp = prev[j]
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (x[i - 1] === y[j - 1] ? 0 : 1))
      diag = tmp
    }
  }
  return 1 - prev[y.length] / n
}

function grams(s: string): string[] {
  const out: string[] = []
  for (let i = 0; i + 1 < s.length; i++) out.push(s.slice(i, i + 2))
  return out
}

export const NEAR_MIN = 0.85

export class DrugDict {
  readonly size: number
  private rows: DictRow[]
  private byCode = new Map<string, number>()
  private byKey = new Map<string, number[]>()
  private byCore = new Map<string, number[]>()
  private cores: string[] = []
  private gramIdx = new Map<string, number[]>()
  /** 교정표 판(없으면 0) */
  readonly fixVersion: number
  private misreads = new Map<string, FixItem>()
  private alwaysCheck = new Set<string>()

  constructor(file: DictFile) {
    this.rows = file.items
    this.size = file.items.length
    this.fixVersion = file.fix?.v ?? 0
    for (const f of file.fix?.items ?? []) {
      if (f.k === 'misread' && f.t) this.misreads.set(key(f.t), f)
      else if (f.k === 'check') this.alwaysCheck.add(f.s)
    }
    file.items.forEach((r, i) => {
      for (const c of (r[3] ?? '').split(/[,\s]+/)) if (/^\d{9}$/.test(c)) this.byCode.set(c, i)
      const k = key(r[2] || r[1])
      const c = core(k)
      this.cores[i] = c
      push(this.byKey, k, i)
      push(this.byCore, c, i)
      for (const g of new Set(grams(c))) push(this.gramIdx, g, i)
    })
  }

  private hit(i: number, how: MatchHow): Match {
    const r = this.rows[i]
    return { itemSeq: r[0], name: r[2], how, canceled: r[4] === 1 }
  }

  /** 교정표 '오인식 교정': 읽은 글(이름 키)이 교정표에 있으면 그 품목 */
  misread(name: string): Match | null {
    const f = this.misreads.get(key(name))
    return f ? { itemSeq: f.s, name: f.n, how: 'fix', canceled: false } : null
  }

  /** 교정표 '늘 확인' 품목인가 */
  mustCheck(itemSeq: string): boolean {
    return this.alwaysCheck.has(itemSeq)
  }

  /** 정상 품목을 만료·취하보다 앞에 */
  private pick(ids: number[]): number[] {
    const live = ids.filter((i) => this.rows[i][4] === 0)
    return live.length ? live : ids
  }

  /**
   * ER-16 함량 형제: 이름(함량 뺀 것)이 같은 정상 품목의 이름이 둘 이상이면 그 이름들(예 A약 50mg · 100mg).
   * 하나뿐이면 빈 배열(MN31 그대로), 둘 이상이면 MN32 노란 카드에서 함량을 고른다.
   * 읽은(맞춘) 함량의 이름을 맨 앞에 둔다(3개로 자를 때 읽은 함량이 빠지면 고를 수 없음 · D-B3-05)
   */
  siblings(name: string): string[] {
    const k = key(name)
    const ids = this.byCore.get(core(k))
    if (!ids) return []
    const names = [
      ...new Set(
        this.pick(ids)
          .filter((i) => this.rows[i][4] !== 1)
          .map((i) => this.rows[i][2]),
      ),
    ]
    if (names.length < 2) return []
    const st = strength(k)
    const first = names.findIndex((n) => key(n) === k || (st !== null && strength(key(n)) === st))
    if (first > 0) names.unshift(...names.splice(first, 1))
    return names.slice(0, 3)
  }

  /** ER-03 이름 후보: 앞부분이 맞는 정상 품목 이름 최대 n개(MNA1 직접 입력 · MN32 잘린 이름) */
  prefix(q: string, n = 3): Match[] {
    const c = core(key(q))
    if (c.length < 2) return []
    const out: Match[] = []
    const seen = new Set<string>()
    for (const g of [c.slice(0, 2)])
      for (const i of this.gramIdx.get(g) ?? []) {
        if (this.rows[i][4] === 1 || !this.cores[i].startsWith(c) || seen.has(this.rows[i][2])) continue
        seen.add(this.rows[i][2])
        out.push(this.hit(i, 'prefix'))
        if (out.length >= n) return out
      }
    return out
  }

  match(name: string, code?: string): Match | null {
    if (code) {
      // 글자 인식이 첫 숫자를 영문으로 읽은 것('D73400340')은 숫자만으로도 찾아본다
      const digits = code.replace(/^[A-Z]/, '')
      for (const c of [code, digits, `6${digits.slice(-8)}`]) {
        const i = this.byCode.get(c)
        if (i !== undefined) return this.hit(i, 'code')
      }
    }
    const k = key(name)
    const c = core(k)
    if (c.length < 2) return null
    const exact = this.byKey.get(k)
    if (exact?.length) return this.hit(this.pick(exact)[0], 'exact')
    const st = strength(k)
    const sameCore = this.byCore.get(c)
    if (sameCore?.length) {
      const ids = this.pick(sameCore)
      const withSt = st ? ids.filter((i) => strength(key(this.rows[i][2])) === st) : []
      if (withSt.length) return this.hit(withSt[0], 'core')
      const strengths = new Set(ids.map((i) => strength(key(this.rows[i][2]))))
      if (strengths.size === 1) return this.hit(ids[0], 'core')
      return null // 함량이 여럿인데 어느 것인지 모름 → 사람이 고름
    }
    // 두 글자 조각을 많이 나눈 사전 이름만 후보로
    const score = new Map<number, number>()
    for (const g of new Set(grams(c))) for (const i of this.gramIdx.get(g) ?? []) score.set(i, (score.get(i) ?? 0) + 1)
    const cands = [...score]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 60)
      .map(([i]) => i)
    // 잘린 이름: 사전 이름(함량 뺀 것)이 OCR 이름으로 시작하는 것이 한 이름뿐
    if (c.length >= 4) {
      const pre = this.pick(cands.filter((i) => this.cores[i].startsWith(c)))
      if (pre.length && new Set(pre.map((i) => this.cores[i])).size === 1) return this.hit(pre[0], 'prefix')
    }
    let best = -1
    let bestR = 0
    for (const i of cands) {
      const r = editRatio(c, this.cores[i])
      if (r > bestR || (r === bestR && best >= 0 && this.rows[i][4] < this.rows[best][4])) {
        best = i
        bestR = r
      }
    }
    return best >= 0 && bestR >= NEAR_MIN ? this.hit(best, 'near') : null
  }
}

function push(m: Map<string, number[]>, k: string, i: number) {
  const a = m.get(k)
  if (a) a.push(i)
  else m.set(k, [i])
}

export interface Checked extends Candidate {
  // 사전에서 찾은 품목(없으면 사람이 확인해야 함)
  itemSeq?: string
  how?: MatchHow
  needsCheck: boolean
  // 확실하지 않을 때 이름은 읽은 그대로 두고 '혹시 이 약?'으로만 보여 줄 사전 이름
  suggest?: string
  /**
   * ER-16 함량 확정: 사전에서 찾은 품목(보험 코드 또는 함량 뺀 이름으로 맞춤)의 함량이 사진에서 읽은 함량과 같음.
   * 이때는 함량 형제가 있어도 다시 묻지 않는다(희성님 12/18 코드 · 12/19 이름: 함량 뺀 이름만 맞으면 읽은 함량 그대로).
   * 함량을 못 읽었거나, 코드로 찾은 품목의 함량이 읽은 함량과 다르면 지금처럼 묻는다
   */
  strengthSure?: boolean
}

/** 코드로 찾은 약 이름이 읽은 이름과 이만큼은 비슷해야 믿는다(코드 숫자 오인식으로 다른 약이 되는 것 막기) */
export const CODE_NAME_MIN = 0.5

/**
 * 후보마다 사전에 맞춘다(실물 측정 v0.4: 비슷한 이름으로 바꾸면 사전에 없는 약을 다른 약으로 바꾸는 일이 있었음).
 * - 코드·이름·함량 뺀 이름·잘린 이름으로 맞으면 허가 이름으로 바꾼다(만료·취하 품목은 확인 필요)
 * - 한 글자 오인식(near)·읽은 이름과 동떨어진 코드는 이름을 그대로 두고 확인 필요 + '혹시 ○○?'
 * - 못 맞추면 이름 그대로 + 확인 필요
 * - 교정표: 오인식 교정 글이면 이름 그대로 + 확인 필요 + 제안, 늘 확인 품목이면 허가 이름 + 확인 필요
 */
export function checkNames(e: Envelope, dict: DrugDict | null): Checked[] {
  return e.meds.map((m) => {
    if (!dict) return { ...m, needsCheck: false }
    const fix = dict.misread(m.name)
    if (fix) return { ...m, needsCheck: true, suggest: fix.name, itemSeq: fix.itemSeq, how: fix.how }
    const hit = dict.match(m.name, m.code)
    if (!hit) return { ...m, needsCheck: true }
    const far = hit.how === 'code' && editRatio(core(key(m.name)), core(key(hit.name))) < CODE_NAME_MIN
    if (hit.how === 'near' || far)
      return { ...m, needsCheck: true, suggest: hit.name, itemSeq: hit.itemSeq, how: hit.how }
    const must = dict.mustCheck(hit.itemSeq)
    const readSt = strength(key(m.name))
    const sure = readSt !== null && readSt === strength(key(hit.name))
    return {
      ...m,
      ...(sure ? { strengthSure: true } : {}),
      name: hit.name,
      itemSeq: hit.itemSeq,
      how: hit.how,
      needsCheck: hit.canceled || must,
      ...(must ? { suggest: hit.name } : {}),
    }
  })
}
