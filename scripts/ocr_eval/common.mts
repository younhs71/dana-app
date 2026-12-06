// 다나 OCR 검증 — 참조 결과(정답)와 앱 결과가 같이 쓰는 모양과 비교 도구.
// 사진·결과 파일은 저장소에 넣지 않는다(이름이 들어 있음). 이 폴더에는 코드만.

export interface Med {
  name: string | null
  dose_amount: number | null
  dose_unit: string | null
  times_per_day: number | null
  days: number | null
  // 참조에만: 이 이름이 허가 목록 사전에 있어야 하는가(합성 묶음 2판의 expected_match)
  in_dict?: boolean
  // 앱에만(parse --dict): 사전 맞추기 결과
  item_seq?: string | null
  how?: string | null
  needs_check?: boolean
  suggest?: string | null
}

/** 사진 한 장의 결과. 참조(<사진>.ref.json)와 앱(<사진>.app.json)이 같은 모양 */
export interface Result {
  file: string
  kind?: '처방전' | '약봉투' | null
  meds: Med[]
  received: string | null
  hospital_kind?: string | null
  // 나눠 보기용(참조에만): 기종 · 사진 상태 · 개발/홀드아웃
  device?: string | null
  condition?: string | null
  split?: string | null
  // 읽기 어려운 칸: { "meds[1].days": "흐림" }. 참조에서 null인 칸은 채점에서 뺀다
  reasons?: Record<string, string>
  source?: string
}

const SUP: Record<string, string> = { '㎎': 'mg', '㎖': 'ml', '㎍': 'mcg', 밀리그램: 'mg', 밀리그람: 'mg', 마이크로그램: 'mcg' }

/**
 * 이름 비교용: 유니코드 NFC, 단위 표기 통일, '(약)'·약품 코드 머리말과 ( ) 안(성분명) 지우기,
 * [ ] 는 괄호만 지우기(처방전은 '[50mg]'처럼 함량을 넣는다), '/1정'·'1TAB' 같은 개수 표기 지우기, 공백 지우기, 소문자
 */
export function normName(s: string): string {
  let t = s.normalize('NFC')
  for (const [k, v] of Object.entries(SUP)) t = t.split(k).join(v)
  return t
    .replace(/^\s*(?:[A-Z]?\d{6,}\s*)?(?:\(\s*약\s*\)\s*)?/, '')
    .replace(/\([^()]*\)/g, '')
    .replace(/\([^()]*\)/g, '') // 괄호 안 괄호('이름(성분(염))')
    .replace(/\([^)]*$/, '')
    .replace(/\)/g, '')
    .replace(/[[\]]/g, '')
    .replace(/\/\s*1\s*(?:정|캡슐|tab|t)/gi, '')
    .replace(/1\s*tab/gi, '')
    .replace(/[\s_]+/g, '')
    .toLowerCase()
}

const STRENGTH_RE = /\d+(?:\.\d+)?(?:mg|mcg|ml|g|iu|%)(?:\/\d*(?:ml|g))?/g

/** 함량을 뺀 이름(제품명만) */
export function coreName(s: string): string {
  return normName(s).replace(STRENGTH_RE, '')
}

/** 한글을 자모로 풀어서 편집거리(글자 한 획 틀림을 작게 본다) */
export function jamo(s: string): string[] {
  return [...s.normalize('NFD')]
}

export function editDistance(a: string[], b: string[]): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = tmp
    }
  }
  return prev[b.length]
}

/** 0(완전히 다름) ~ 1(같음). 자모 단위 */
export function similarity(a: string, b: string): number {
  const x = jamo(a)
  const y = jamo(b)
  const n = Math.max(x.length, y.length)
  return n === 0 ? 1 : 1 - editDistance(x, y) / n
}

export function normUnit(u: string | null | undefined): string | null {
  if (!u) return null
  const t = u.trim().toLowerCase()
  if (/^(정|t|tab|알)$/.test(t)) return '정'
  if (/^(캡슐|c|cap)$/.test(t)) return '캡슐'
  if (/^(포|봉)$/.test(t)) return '포'
  if (/^(ml|㎖|cc)$/.test(t)) return 'mL'
  return u.trim()
}
