/**
 * 약봉투 사진에서 읽은 글(폰 안 글자 인식 결과)을 약 후보로 정리한다(MA2a → MA2, FR-MED-001·005).
 * 사진과 글은 폰 밖으로 나가지 않는다. 여기서 고른 것은 '후보'이고, 사람이 MA2에서 확인·고친다.
 *
 * 약봉투는 약국마다 모양이 달라서 규칙은 너그럽게, 틀리면 빼기 쉽게:
 * - 약 이름: 제형 끝말(정·캡슐·시럽·산·액·과립·현탁액…) 또는 함량(mg·mL)이 붙은 줄의 앞부분
 * - 한 번 양: 이름 뒤의 수(1, 0.5, 1/2, ½) + 단위
 * - 받은 날: 조제일·교부일 근처 날짜(없으면 가장 최근 날짜)
 * - 며칠분: 'N일분' · '투약일수 N'
 * - 하루 몇 번: '1일 N회' · '하루 N번'
 * - 병원·약국: '의원·병원·소아과·클리닉' / '약국'이 든 줄
 */
export interface OcrLine {
  text: string
  // 사진 안 자리(폰 글자 인식이 준 것). 표의 칸이 따로 읽혀도 같은 줄로 다시 묶는 데 쓴다
  x?: number
  y?: number
  h?: number
}

/** 세로 가운데가 가까운 조각을 한 줄로(왼쪽부터). 자리가 없으면 받은 순서 그대로 */
export function toRows(lines: OcrLine[]): OcrLine[] {
  if (!lines.every((l) => l.y !== undefined && l.h !== undefined)) return lines
  const items = [...lines].sort((a, b) => a.y! + a.h! / 2 - (b.y! + b.h! / 2))
  const rows: OcrLine[][] = []
  for (const it of items) {
    const c = it.y! + it.h! / 2
    const row = rows[rows.length - 1]
    const rc = row ? row.reduce((s, r) => s + r.y! + r.h! / 2, 0) / row.length : NaN
    const rh = row ? Math.max(...row.map((r) => r.h!)) : 0
    if (row && Math.abs(c - rc) < rh * 0.6) row.push(it)
    else rows.push([it])
  }
  return rows.map((r) => ({
    text: r
      .sort((a, b) => (a.x ?? 0) - (b.x ?? 0))
      .map((x) => x.text)
      .join(' '),
  }))
}

export interface Candidate {
  name: string
  amount: number
  unit: string
}

export interface Envelope {
  meds: Candidate[]
  received: string | null
  days: number | null
  timesPerDay: number | null
  hospital: string | null
  pharmacy: string | null
}

const FORMS = [
  '연질캡슐',
  '서방정',
  '장용정',
  '필름코팅정',
  '건조시럽',
  '현탁액',
  '시럽',
  '캡슐',
  '과립',
  '주사',
  '연고',
  '크림',
  '패취',
  '정',
  '산',
  '액',
]
const SKIP =
  /(약품명|약 ?이름|복약|안내|주의|부작용|조제|교부|환자|성명|나이|처방|보관|약국|의원|병원|전화|주소|투약|용법|합계|금액|본인|부담|영수|날짜|일자|번호|면허|약사|확인|효능|모양|색)/
const NAME = new RegExp(`^([가-힣A-Za-z][가-힣A-Za-z0-9·\\-+/()\\[\\] ]{0,30}?(?:${FORMS.join('|')}))(?=[\\s\\d(]|$)`)
const STRENGTH = /(\d+(?:\.\d+)?)\s*(mg|밀리그램|mcg|㎎|g|mL|ml|㎖)/i
const AMOUNT = /(?:^|\s)(½|1\/2|1\/4|\d+(?:\.\d+)?)\s*(정|캡슐|포|mL|ml|㎖|알|T|C)?(?=\s|$)/

/** 약품 코드(예: D12345678)와 '(약)' 같은 머리말은 이름에서 뺀다 */
const PREFIX = /^\s*(?:[A-Z]?\d{6,}\s*)?(?:\(\s*약\s*\)\s*)?/

function normName(raw: string): string {
  return raw
    .replace(PREFIX, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s(]+$/, '')
    .trim()
}

const LIQUID = /(시럽|현탁액|액)$/
const POWDER = /(산|과립)$/

/** 단위가 안 적혔으면 제형으로 */
function unitOf(name: string, u: string): string {
  if (/캡슐|C/.test(u)) return '캡슐'
  if (/포/.test(u)) return '포'
  if (/m[lL]|㎖/.test(u)) return 'mL'
  if (/정|T|알/.test(u)) return '정'
  return name.endsWith('캡슐') ? '캡슐' : LIQUID.test(name) ? 'mL' : POWDER.test(name) ? '포' : '정'
}

function parseAmount(name: string, s: string): { amount: number; unit: string } | null {
  const rest = s.replace(STRENGTH, ' ')
  const m = rest.match(AMOUNT)
  if (!m) return null
  const v = m[1] === '½' || m[1] === '1/2' ? 0.5 : m[1] === '1/4' ? 0.25 : Number(m[1])
  if (!(v > 0 && v <= 10)) return null
  return { amount: v, unit: unitOf(name, m[2] ?? '') }
}

function isoDate(y: string, m: string, d: string): string | null {
  const yy = Number(y.length === 2 ? `20${y}` : y)
  const mm = Number(m)
  const dd = Number(d)
  if (yy < 2000 || yy > 2100 || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null
  return `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
}

const DATE = /(\d{4}|\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?/g

export function parseEnvelope(lines: OcrLine[], today: string): Envelope {
  const texts = toRows(lines)
    .map((l) => l.text.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  const meds: Candidate[] = []
  const seen = new Set<string>()
  let received: string | null = null
  let latest: string | null = null
  let days: number | null = null
  let times: number | null = null
  let hospital: string | null = null
  let pharmacy: string | null = null

  for (const t of texts) {
    for (const m of t.matchAll(DATE)) {
      const d = isoDate(m[1], m[2], m[3])
      if (!d || d > today) continue
      if (/조제|교부|처방/.test(t)) received = received ?? d
      if (!latest || d > latest) latest = d
    }
    const dm = t.match(/(\d{1,3})\s*일\s*분/) ?? t.match(/투약\s*일수\s*:?\s*(\d{1,3})/)
    if (dm && !days) days = Number(dm[1])
    const tm = t.match(/(?:1일|하루)\s*(\d)\s*(?:회|번)/)
    if (tm && !times) times = Number(tm[1])
    if (!hospital && /(의원|병원|소아과|클리닉)/.test(t) && !/약국/.test(t))
      hospital = t.replace(/^(병원|의료기관)\s*(명|이름)?\s*:?\s*/, '').slice(0, 40)
    if (!pharmacy && /약국/.test(t)) pharmacy = t.replace(/^약국\s*(명|이름)?\s*:?\s*/, '').slice(0, 40)

    const body = t.replace(PREFIX, '')
    const nm = body.match(NAME)
    const head = nm ? nm[1] : null
    if (!head || SKIP.test(head)) continue
    const name = normName(head)
    if (name.length < 2 || seen.has(name)) continue
    const after = body.slice(nm![0].length)
    const strength = after.match(STRENGTH)
    // 물약은 'N mL'이 한 번 양, 알약은 함량(이름에 붙인다)
    const liquidDose = LIQUID.test(name) && strength && /m[lL]|㎖/.test(strength[2])
    const full = strength && !liquidDose ? `${name} ${strength[1]}${strength[2]}` : name
    const amt = liquidDose
      ? { amount: Number(strength[1]), unit: 'mL' }
      : (parseAmount(name, after) ?? { amount: 1, unit: unitOf(name, '') })
    seen.add(name)
    meds.push({ name: full, ...amt })
  }
  return { meds, received: received ?? latest, days, timesPerDay: times, hospital, pharmacy }
}

/** 하루 몇 번 → 처음 고를 때(사람이 MA4·MA5에서 바꿈) */
export function slotsFor(times: number | null): ('morning' | 'lunch' | 'dinner' | 'bedtime')[] {
  if (times === 1) return ['morning']
  if (times === 2) return ['morning', 'dinner']
  if (times === 3) return ['morning', 'lunch', 'dinner']
  if (times === 4) return ['morning', 'lunch', 'dinner', 'bedtime']
  return []
}
