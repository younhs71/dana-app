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
import { takeAmount, type Candidate, type Envelope } from './envelope'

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
  /** 아픈 곳 고르기(스위치 place_pick이 켜진 폰에만 온다). 읽는 곳은 places.ts */
  places?: PlaceFile
}

/** 말 사전 · 병에 이은 말 · 약의 말(명세 v4.110). 누구에게나 같은 자료 */
export interface PlaceFile {
  v: number
  /** [번호, 말, 아이 말, 미리 안 고르는 까닭, 기본 차례, 채우는 차례, 켜짐, 비슷한 말…] */
  words: (string | number | null)[][]
  /** [[병 번호…], [이름 열쇠…], [바로 이은 말…], [[나이대, 말…]…]] */
  cond: [string[], string[], string[], string[][]][]
  /** 말 묶음: 말 차례 × 2 + (흔하다고 적힘 1) */
  sets: number[][]
  /** items와 같은 차례의 묶음 번호(없으면 -1) */
  of: number[]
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

/**
 * 폰 글자 인식이 자주 헷갈리는 자모 짝(같은 자리: 첫소리끼리 · 가운데 소리끼리 · 받침끼리).
 * 실기기 12/19: '애니펜정' → '해디펜정'(ㅇ↔ㅎ · ㄴ↔ㄷ), '슈다페드정' → '슈타파드정'(ㄷ↔ㅌ · ㅔ↔ㅏ)
 */
const CONFUSE_PAIRS = [
  'ㅇㅎ',
  'ㄴㄷ',
  'ㄷㅌ',
  'ㄷㄹ',
  'ㄱㅋ',
  'ㅈㅊ',
  'ㅅㅈ',
  'ㅁㅂ',
  'ㅂㅍ',
  'ㅌㅍ',
  'ㅏㅑ',
  'ㅓㅕ',
  'ㅗㅛ',
  'ㅜㅠ',
  'ㅐㅔ',
  'ㅏㅐ',
  'ㅓㅔ',
  'ㅏㅔ',
  'ㅗㅜ',
  'ㅡㅜ',
  'ㅡㅗ',
  'ㅣㅏ',
]
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'
const JONG = 'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'
/** 조합형 자모 → [자리, 낱자]. 한글 자모가 아니면 null */
function jamoKind(c: string): [string, string] | null {
  const u = c.charCodeAt(0)
  if (u >= 0x1100 && u <= 0x1112) return ['c', CHO[u - 0x1100]]
  if (u >= 0x1161 && u <= 0x1175) return ['v', JUNG[u - 0x1161]]
  if (u >= 0x11a8 && u <= 0x11c2) return ['f', JONG[u - 0x11a8]]
  return null
}
const CONFUSE = new Set(CONFUSE_PAIRS.flatMap((p) => [p, p[1] + p[0]]))
export const CONFUSE_COST = 0.5

/** 두 자모를 바꾸는 값: 같으면 0, 같은 자리의 헷갈리는 짝이면 0.5, 아니면 1 */
function subCost(a: string, b: string): number {
  if (a === b) return 0
  const x = jamoKind(a)
  const y = jamoKind(b)
  return x && y && x[0] === y[0] && CONFUSE.has(x[1] + y[1]) ? CONFUSE_COST : 1
}

/** 자모 편집거리 비율(1 = 같음). 글자 인식이 자주 헷갈리는 자모 짝은 반만 다르게 센다 */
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
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + subCost(x[i - 1], y[j - 1]))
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
  /** 아픈 곳 말 사전(없는 판이면 null) */
  readonly places: PlaceFile | null
  private bySeq: Map<string, number> | null = null

  constructor(file: DictFile) {
    this.rows = file.items
    this.places = file.places ?? null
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

  /** 적어 둔 약의 자리(items 차례, 없으면 -1). 품목 번호가 먼저이고, 비슷하기만 한 이름은 다른 약일 수 있어 뺀다 */
  rowOf(name: string, itemSeq: string | null): number {
    this.bySeq ??= new Map(this.rows.map((r, i) => [r[0], i]))
    const i = itemSeq ? this.bySeq.get(itemSeq) : undefined
    if (i !== undefined) return i
    const m = this.match(name)
    return m && m.how !== 'near' ? (this.bySeq.get(m.itemSeq) ?? -1) : -1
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
  /** 사진에서 함량을 못 읽음(사전 이름으로 바뀌기 전 읽은 이름 기준) — 알약은 그때 묻지 않는다(희성님 12/19) */
  noStrength?: boolean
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
  return e.meds.map((c) => {
    const m: Candidate & { noStrength?: boolean } = strength(key(c.name)) === null ? { ...c, noStrength: true } : c
    if (!dict) return { ...m, needsCheck: false }
    const fix = dict.misread(m.name)
    if (fix) return { ...m, needsCheck: true, suggest: fix.name, itemSeq: fix.itemSeq, how: fix.how }
    const hit = dict.match(m.name, m.code)
    // 사전에 없는 약: 표와 약 설명 칸에서 따로 읽은 이름이 글자까지 같고 하루 횟수를 읽었으면 믿는다(12/19 희성님)
    if (!hit) return { ...m, needsCheck: !(m.readTwice && m.times !== null) }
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

/** 한 사진에서 같은 약이 두 번 나온 것으로 볼 이름 가까움(함량 뺀 이름의 자모 비율) */
export const ECHO_MIN = 0.8

/** 표에서 읽은 값이 없는 약(값이 아예 없거나, 아래 복용법 줄에서 빌려 온 값) */
const bare = (m: Checked) => (m.times === null && m.days === null) || Boolean(m.borrowed)
const sureHit = (m: Checked) => Boolean(m.itemSeq) && !m.needsCheck

/** 두 이름이 같은 약을 다르게 읽은 것인가(가까움 점수, 아니면 0) */
function echoScore(a: Checked, b: Checked): number {
  const ka = key(a.name)
  const kb = key(b.name)
  const sa = strength(ka)
  const sb = strength(kb)
  if (sa && sb && sa !== sb) return 0
  // 사전에서 둘 다 확실히 찾았는데 다른 품목이면 다른 약
  if (sureHit(a) && sureHit(b)) return a.itemSeq === b.itemSeq ? 1 : 0
  const x = core(ka)
  const y = core(kb)
  if (x === y) return 1
  // 사전이 '혹시 ○○?'로 가리킨 이름이 다른 쪽 이름이면 같은 약
  if ((a.suggest && key(a.suggest) === kb) || (b.suggest && key(b.suggest) === ka)) return 0.99
  const [s, l] = x.length <= y.length ? [x, y] : [y, x]
  // 영수증 표가 잘라 찍은 이름('…메부' ↔ '…메부틴정')
  if (s.length >= 4 && l.startsWith(s)) return 0.95
  if (s.length < 3) return 0
  const r = editRatio(x, y)
  return r >= ECHO_MIN ? r : 0
}

/**
 * 같은 약 두 번 읽기(12/19 실기기 약봉투): 약봉투는 오른쪽 영수증 표와 왼쪽 약 설명 칸에 같은 약 이름을 두 번 찍는다.
 * 글자 인식이 두 곳을 조금 다르게 읽으면('애니펜정' · '해디펜정') 다른 약 두 개가 되고, 설명 칸 쪽은 하루 횟수·일수가 없어
 * '아직 몰라요'로 남아 [다음]이 막혔다.
 * - 횟수·일수가 없는 약(설명 칸)이 이름이 가까운 다른 약과 같은 약이면 하나로 합친다(값은 표 쪽, 이름은 사전에서 확실히 찾은 쪽)
 * - 두 곳에서 따로 읽은 이름이 서로 맞으면 그 이름은 믿을 만하다: 한쪽이 사전에서 확실하면 그 품목으로 확정
 * - 둘 다 값이 있는 약(처방전의 같은 약 여러 줄)은 여기서 합치지 않는다(medDraft.mergeSame)
 * - 가까운 약이 둘 이상이면(어느 쪽인지 모름) 합치지 않는다
 */
export function mergeEchoes(meds: Checked[]): Checked[] {
  const out = meds.map((m) => ({ ...m }))
  const gone = new Set<number>()
  // 값이 둘 다 표에서 읽은 것이면(같은 약 여러 줄 · 다른 약) 여기서 합치지 않는다
  const score = (i: number, j: number) =>
    j === i || gone.has(j) || (!bare(out[i]) && !bare(out[j])) ? 0 : echoScore(out[i], out[j])
  for (let i = 0; i < out.length; i++) {
    if (gone.has(i) || !bare(out[i])) continue
    const scored = out
      .map((_, j) => ({ j, s: score(i, j) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || Number(bare(out[a.j])) - Number(bare(out[b.j])))
    if (!scored.length) continue
    if (scored.length > 1 && scored[1].s === scored[0].s && bare(out[scored[0].j]) === bare(out[scored[1].j])) continue
    const j = scored[0].j
    // 값이 있는 쪽에 합친다. 둘 다 같으면(둘 다 값 없음 · 둘 다 값 있음) 먼저 나온 쪽에(약 순서 그대로)
    const keepI = bare(out[j]) === bare(out[i]) ? i < j : bare(out[j])
    const [k, d] = keepI ? [i, j] : [j, i]
    const [keep, drop] = [out[k], out[d]]
    takeAmount(keep, drop)
    keep.times = keep.times ?? drop.times
    keep.days = keep.days ?? drop.days
    if (!drop.borrowed) delete keep.borrowed
    if (!keep.code && drop.code) keep.code = drop.code
    if (core(key(keep.name)) === core(key(drop.name))) {
      keep.readTwice = true
      // 사전에 없는 이름도 두 곳이 글자까지 같으면 믿는다(checkNames와 같은 규칙)
      if (!keep.itemSeq && !keep.suggest && keep.times !== null) keep.needsCheck = false
    }
    if (!keep.when && drop.when) keep.when = drop.when
    if (!sureHit(keep) && sureHit(drop)) {
      keep.name = drop.name
      keep.itemSeq = drop.itemSeq
      keep.how = drop.how
      keep.needsCheck = false
      keep.suggest = drop.suggest
      if (drop.strengthSure) keep.strengthSure = true
      else delete keep.strengthSure
    } else if (!sureHit(keep) && keep.suggest && core(key(keep.suggest)) === core(key(drop.name))) {
      // 사전이 '혹시 ○○?'로 가리킨 이름이 다른 곳에서 읽은 이름이면 그 이름(이쪽이 오인식)
      keep.name = drop.name
      keep.needsCheck = drop.needsCheck
      keep.suggest = drop.suggest
    }
    if (drop.noStrength === undefined) delete keep.noStrength
    gone.add(d)
    if (k === i) i-- // 이 약이 남았으니 다른 짝이 더 있는지 다시 본다
  }
  return out.filter((_, i) => !gone.has(i))
}
