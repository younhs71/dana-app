/**
 * 약봉투·처방전 사진에서 읽은 글(폰 안 글자 인식 결과)을 약 후보로 정리한다(MA2a → MA2, FR-MED-001·005).
 * 사진과 글은 폰 밖으로 나가지 않는다. 여기서 고른 것은 '후보'이고, 사람이 MA2에서 확인·고친다.
 *
 * 약봉투는 약국마다 모양이 달라서 규칙은 너그럽게, 틀리면 빼기 쉽게(OCR 검증 v0.2, scripts/ocr_eval로 잰다):
 * - 줄 묶기: 세로 가운데가 가까운 조각을 한 줄로. 키 큰 조각(표 한 칸이 세로로 붙어 읽힘)은 줄마다 나눈다.
 *   사진이 기울거나 거꾸로·옆으로 찍혔으면 조각 자리를 여러 각도로 돌려 보고 약 줄이 가장 잘 나오는 각도로 묶는다
 *   (글자 인식은 각도를 주지 않으므로 자리만으로 고른다).
 * - 약 이름: 줄 어디에서든 제형 끝말(정·캡슐·시럽·산·액·과립…)로 끝나는 말(+함량)
 * - 약마다 1회 양·하루 횟수·일수: 같은 줄의 '1회 N'·'하루 N회'·'N일(분)'·'1정씩2회7일분',
 *   표 머리말(1회 투약량·1일 투여횟수·총 투약일수)이 있으면 그 칸 자리의 숫자, 없으면 이름 뒤 숫자 순서(양·횟수·일수)
 * - 받은 날: 조제일·교부일·발행일 근처 날짜(없으면 가장 최근 날짜)
 * - 사진 전체 며칠분·하루 몇 번: 약마다 값이 없을 때 쓰는 값('N일분'·'1일 N회' 등)
 * - 병원·약국: '의원·병원·소아과·클리닉' / '약국'이 든 줄
 */
export interface OcrLine {
  text: string
  // 사진 안 자리(폰 글자 인식이 준 것). 표의 칸이 따로 읽혀도 같은 줄로 다시 묶는 데 쓴다
  x?: number
  y?: number
  h?: number
  // 폭·기운 각도(도)·확신(0~1)·몇 번째 읽기(1 원본, 2 잘라 키우기, 3 대비). 없을 수 있음
  w?: number
  a?: number
  c?: number
  p?: number
}

/**
 * 여러 번 읽은 것 합치기: 원본(1)을 그대로 두고, 다시 읽은 것(2·3)은 그 자리에 아무것도 없을 때만 더한다
 * (표 칸의 숫자 한 자처럼 원본에서 빠진 것만 채운다)
 */
export function mergePasses(lines: OcrLine[]): OcrLine[] {
  const base = lines.filter((l) => (l.p ?? 1) === 1)
  const extra = lines.filter((l) => (l.p ?? 1) > 1).sort((a, b) => a.p! - b.p!)
  if (!extra.length || !lines.every((l) => l.x !== undefined && l.y !== undefined && l.h !== undefined)) return base
  const out = [...base]
  // 옆으로 찍힌 사진(D-1220-OCR1): 글줄 상자의 h가 글줄 길이라 숫자 한 자('1')는 h가 3~6뿐이다. 그 h로 재면
  // 다시 읽은 같은 '1'이 몇 픽셀만 어긋나도 다른 조각으로 보여 두 번 더해졌다 → 글줄 방향으로 돌린 자리에서 잰다
  const turn = sidewaysTurn(lines)
  const frame = new Map<OcrLine, OcrLine>()
  if (turn) rotate(lines, turn).forEach((t, i) => frame.set(lines[i], t))
  const overlaps = (a0: OcrLine, b0: OcrLine) => {
    const a = frame.get(a0) ?? a0
    const b = frame.get(b0) ?? b0
    const ha = Math.max(a.h!, b.h!)
    if (Math.abs(a.y! + a.h! / 2 - (b.y! + b.h! / 2)) > ha * 0.6) return false
    const aw = a.w ?? a.h! * Math.max(1, a.text.length)
    const bw = b.w ?? b.h! * Math.max(1, b.text.length)
    // 돌린 자리에서는 글자 상자 폭이 몇 픽셀 어긋나도 같은 글자로(숫자 한 자 '1'은 폭이 3~6뿐)
    const pad = turn ? ha * 0.5 : 0
    return a.x! < b.x! + bw + pad && b.x! < a.x! + aw + pad
  }
  // D-617-11(실기기 664 줄 기록): 원본이 머리말과 첫 줄 숫자를 세로 한 조각('일 3', 키가 보통 줄의 4배)으로 읽으면
  // 그 조각이 다시 읽은 정상 크기 '3'을 가려 첫 약 며칠분이 비었다. 키 큰 원본 조각은 가리지 않고,
  // 다시 읽은 조각이 그 안에 들어오면 키 큰 조각은 버린다(같은 글을 두 번 세지 않게)
  const mh = median(base.map((l) => l.h!))
  const tall = (l: OcrLine) => mh > 0 && l.h! > mh * 2.5
  const added: OcrLine[] = []
  for (const e of extra)
    if (!out.some((o) => !tall(o) && overlaps(o, e))) {
      out.push(e)
      added.push(e)
    }
  const inside = (t: OcrLine, e: OcrLine) =>
    e.y! >= t.y! - mh / 2 &&
    e.y! + e.h! <= t.y! + t.h! + mh / 2 &&
    e.x! < t.x! + (t.w ?? t.h!) &&
    t.x! < e.x! + (e.w ?? e.h!)
  return out.filter((o) => !(tall(o) && (o.p ?? 1) === 1 && added.some((e) => !tall(e) && inside(o, e))))
}

export interface Candidate {
  name: string
  amount: number
  unit: string
  // 이 약의 하루 횟수·일수(약마다 다를 수 있음). 못 읽으면 null → Envelope의 사진 전체 값을 쓴다
  times: number | null
  days: number | null
  // 처방전 이름 앞에 찍힌 보험 코드(9자리). 있으면 약 이름 사전에서 정확히 찾는다(drugDict.ts)
  code?: string
  // 용법 글('1일 2회, 점심, 저녁' · '취침전' · '증상 발현시')에서 읽은 칸 · 식전 칸 · 필요할 때(D-B3-05)
  when?: Usage
  /** 한 사진의 다른 곳(영수증 표 · 약 설명 칸)에서 함량 뺀 이름이 글자까지 똑같이 한 번 더 읽힘(12/19 희성님) */
  readTwice?: boolean
  /** 약 줄 아래 따로 찍힌 복용법 줄('1일 3회 4일분')에서 가져온 횟수 · 일수(약 설명 칸 이름에 붙기도 함) */
  borrowed?: boolean
  /** 용법 칸의 날짜 범위('1-23일' · '매월 1~23일') = 매달 N~M일만(희성님 12/20 D-828-04, 노랑 확인) */
  monthDays?: { from: number; to: number }
  /** 처방전에서 읽은 총량('103 TAB' · '206정'). 며칠분 × 하루 횟수 × 1회 양과 맞으면 90일 넘어도 노랑 확인 안 함(희성님 12/20) */
  total?: number
  /** 1회 양을 못 읽었거나(표의 숫자가 빠짐) 어느 칸 숫자인지 모름: amount는 어림값이고 화면은 노란 '추정'(ER-07, D-0102-03) */
  amountUnsure?: boolean
  /** 영수증 표 이름 칸에서 끝이 잘린 이름(제형 없음)이고 사진의 다른 곳에서 같은 약을 못 찾음(D-1221-03, 이름 확인) */
  cut?: boolean
}

export type UsageSlot = 'before_breakfast' | 'morning' | 'lunch' | 'dinner' | 'bedtime'
export interface Usage {
  /** 읽은 칸(시각 순서). 하루 횟수와 개수가 다르면 비움 */
  slots: UsageSlot[]
  /** 점심 · 저녁 '식전'으로 읽은 칸(ER-08: 시각을 사람이 확인) */
  before: UsageSlot[]
  /** '증상 발현시' · '필요시' · '통증시' 같은 필요할 때 약 */
  prn: boolean
  /** 칸 이름 없이 '식전'(식사 전 N분)만 적힘: 하루 횟수대로 놓은 칸을 모두 식전으로(희성님 12/20, 아침은 아침 식전 칸) */
  allBefore?: boolean
}

const PRN_WORDS = /(증상\s*발현|필요\s*시|필요할\s*때|통증\s*시|아플\s*때|발열\s*시|열\s*날\s*때|PRN)/i

/**
 * 용법 글 → 칸(D-B3-05 · 희성님 12/18 '약 하나로 합치기': 같은 약 줄을 합치려면 줄마다 칸을 알아야 함).
 * 아침(식사) 전 · 공복 · 기상 → 아침 식전, 취침 · 자기 전 → 자기 전, 아침 · 점심 · 저녁 → 식후 칸.
 * 하루 횟수를 알면 읽은 칸 수가 같을 때만 믿는다(설명 글의 '아침'이 섞이는 것 막기)
 */
export function readUsage(text: string, times: number | null): Usage | undefined {
  const t = text.replace(/\s+/g, ' ')
  const prn = PRN_WORDS.test(t)
  const found: { slot: UsageSlot; at: number; before: boolean }[] = []
  const take = (re: RegExp, slot: UsageSlot, before = false) => {
    const m = t.match(re)
    if (m && !found.some((f) => f.slot === slot)) found.push({ slot, at: m.index!, before })
  }
  take(/(취침\s*전|취침|자기\s*전|잠자기\s*전)/, 'bedtime')
  take(/(아침\s*(?:식사\s*)?(?:\d+\s*분\s*)?(?:식전|전)|공복|기상)/, 'before_breakfast')
  if (!found.some((f) => f.slot === 'before_breakfast')) take(/아침/, 'morning')
  const meal = (word: string, slot: UsageSlot) => {
    const m = t.match(new RegExp(`${word}\\s*(?:식사\\s*)?(?:\\d+\\s*분\\s*)?(식전|전)?`))
    if (m) found.push({ slot, at: m.index!, before: Boolean(m[1]) })
    return m
  }
  const lunch = meal('(?:점심|정심|점십)', 'lunch') // '정심' · '점십' 오인식(D-828-02)
  const dinner = meal('저녁', 'dinner')
  // '점심, 저녁 식사 30분 전'처럼 식전이 뒤에 한 번만 적힌 것: 사이에 다른 말이 없으면 점심도 식전
  const l = found.find((f) => f.slot === 'lunch')
  const d = found.find((f) => f.slot === 'dinner')
  if (lunch && dinner && l && d && d.before && !/[가-힣]/.test(t.slice(l.at + 2, d.at))) l.before = true
  if (!found.length && !prn) {
    return /(?:식전|식사\s*(?:\d+\s*분\s*)?전)/.test(t) && !/식\s*후/.test(t)
      ? { slots: [], before: [], prn: false, allBefore: true }
      : undefined
  }
  const order: UsageSlot[] = ['before_breakfast', 'morning', 'lunch', 'dinner', 'bedtime']
  let slots = found.map((f) => f.slot).sort((a, b) => order.indexOf(a) - order.indexOf(b))
  if (times !== null && slots.length !== times) slots = []
  const before = slots.filter((s) => found.find((f) => f.slot === s)?.before)
  return { slots, before, prn }
}

export interface Envelope {
  meds: Candidate[]
  received: string | null
  days: number | null
  timesPerDay: number | null
  hospital: string | null
  pharmacy: string | null
}

interface Row {
  text: string
  pieces: OcrLine[]
}

const NUM_ONLY = /^\s*(½|1\/2|1\/4|\d+(?:\.\d+)?)\s*$/

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : 0
}

/**
 * 글자 인식이 준 줄 각도(a) 대부분이 옆·거꾸로(90° 단위, ±30° 안)면 그 90° 단위 각도, 아니면 0.
 * 자리·크기가 모두 있어야 돌릴 수 있다
 */
function sidewaysTurn(lines: OcrLine[]): number {
  if (!lines.length || !lines.every((l) => l.x !== undefined && l.y !== undefined && l.h !== undefined)) return 0
  const as = lines.filter((l) => l.a !== undefined && l.text.length >= 3).map((l) => l.a!)
  if (as.length < 3) return 0
  const turn = (Math.round(median(as) / 90) * 90) % 360
  if (turn === 0) return 0
  const near = as.filter((a) => Math.abs(((((a - turn) % 360) + 540) % 360) - 180) <= 30)
  return near.length > as.length / 2 ? turn : 0
}

/** 표 한 칸이 세로로 붙어 한 조각으로 읽힌 것('일 3 5 7', 키가 보통 줄의 몇 배)을 줄마다 나눈다 */
function splitTall(lines: OcrLine[]): OcrLine[] {
  const mh = median(lines.map((l) => l.h!))
  // 사진 전체가 옆으로 찍혔으면(글줄 대부분이 옆 각도) 글줄 상자가 모두 세로로 길다 → 한글이 한 자라도 있는 줄은
  // 나누지 않는다('코드 (약) 약이름 정 [50mg]'을 나누면 약 이름이 사라짐)
  const side = (a: number) => Math.abs((((a % 180) + 180) % 180) - 90) < 45
  const as = lines.filter((l) => l.a !== undefined && l.text.length >= 3).map((l) => l.a!)
  const sideways = as.length >= 3 && as.filter(side).length > as.length / 2
  const out: OcrLine[] = []
  for (const l of lines) {
    const nums = l.text.match(/\d+(?:\.\d+)?/g) ?? []
    // 옆으로 찍혀 상자가 긴 약 이름 줄('약이름정10/5밀리그램')은 나누지 않는다
    if (mh > 0 && l.h! > mh * 2.5 && nums.length >= 2 && !(sideways ? /[가-힣]/ : /[가-힣]{3,}/).test(l.text)) {
      // 숫자들을 조각 높이 안에 고르게 둔다(머리말 글자는 버림)
      const step = l.h! / nums.length
      nums.forEach((n, i) => out.push({ text: n, x: l.x, y: l.y! + step * i + step / 2 - mh / 2, h: mh }))
    } else out.push(l)
  }
  return out
}

function groupRows(lines: OcrLine[]): OcrLine[][] {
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
  return rows
}

/**
 * 조각 자리를 원점 기준으로 deg만큼 되돌린다. 조각 가운데를 돌리고(너비를 모르면 왼쪽 위 + 높이 절반),
 * 옆으로(45° 넘게) 돌릴 때는 너비·높이를 바꾼다(옆으로 찍힌 글줄은 상자 높이가 글줄 길이라서 줄 묶기가 깨진다)
 */
function rotate(lines: OcrLine[], deg: number): OcrLine[] {
  if (deg === 0) return lines
  const r = (-deg * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  const side = Math.abs((((deg % 180) + 180) % 180) - 90) < 45
  return lines.map((l) => {
    const w = l.w ?? 0
    const px = (l.x ?? 0) + (side ? w / 2 : 0)
    const py = l.y! + l.h! / 2
    const h = side && l.w ? l.w : l.h!
    const nw = side && l.w ? l.h! : l.w
    const cx = px * c - py * s
    return {
      ...l,
      x: side ? cx - (nw ?? 0) / 2 : cx,
      y: px * s + py * c - h / 2,
      h,
      ...(nw !== undefined ? { w: nw } : {}),
    }
  })
}

/** 이 각도로 묶었을 때 약 줄이 얼마나 잘 나오나: 이름 있는 줄 + 그 줄에 숫자도 있으면 더 */
function layoutScore(rows: OcrLine[][]): number {
  let score = 0
  for (const r of rows) {
    const sorted = [...r].sort((a, b) => a.x! - b.x!)
    const text = sorted.map((p) => p.text).join(' ')
    const f = findName(text)
    if (!f) continue
    score += 1
    // 이름이 줄 앞쪽에 있고 뒤에 숫자가 오는 것이 바로 놓인 모양
    if (/\d/.test(text.slice(f.end).replace(STRENGTH, ' '))) score += 1
    if (f.start <= 2) score += 0.5
  }
  return score
}

// 사진이 기운 각도 후보: 조금 기운 것(±15°)과 옆으로·거꾸로
const ANGLES = [0, -2, 2, -4, 4, -6, 6, -8, 8, -10, 10, -12, 12, -14, 14, 180, 90, -90, 176, 184, 86, 94, -86, -94]

/**
 * 사진 기울기(도)를 조각 자리로 잰다(D-617-11): 같은 줄일 수 있는 짝(오른쪽으로 글자 14자 안, 세로로 한 줄 높이 안)을
 * 0.25°마다 그 기울기로 이어 보고, 세로 차이가 글자 높이의 1/4 안인 짝이 가장 많은 각도. 짝이 적으면 null
 */
export function measureSkew(lines: OcrLine[]): number | null {
  const ps = lines.filter((l) => l.x !== undefined && l.w !== undefined && l.w > 0 && l.h! > 0)
  const pairs: { dx: number; dy: number; h: number }[] = []
  for (const p of ps)
    for (const q of ps) {
      if (q === p) continue
      const hh = Math.max(p.h!, q.h!)
      if (Math.min(p.h!, q.h!) < hh * 0.5) continue
      const dx = q.x! + q.w! / 2 - (p.x! + p.w! / 2)
      const dy = q.y! + q.h! / 2 - (p.y! + p.h! / 2)
      if (dx < hh * 1.5 || dx > hh * 14 || Math.abs(dy) > hh) continue
      pairs.push({ dx, dy, h: hh })
    }
  if (pairs.length < 4) return null
  let best = { deg: 0, votes: -1 }
  for (let k = -24; k <= 24; k++) {
    const deg = k / 4
    const t = Math.tan((deg * Math.PI) / 180)
    let votes = 0
    for (const pr of pairs) if (Math.abs(pr.dy - pr.dx * t) < pr.h * 0.25) votes++
    // 같으면 0°에 가까운 것(바로 찍힌 사진을 괜히 돌리지 않음)
    if (votes > best.votes || (votes === best.votes && Math.abs(deg) < Math.abs(best.deg))) best = { deg, votes }
  }
  return best.votes >= 4 ? best.deg : null
}

/**
 * 같은 글줄이라고 확신할 수 있는 이웃 짝(D-617-11): 조각마다 오른쪽으로 가장 가까운 조각 중 세로 가운데가
 * 글자 높이의 절반 안이고 글자 크기가 비슷한 것. 표 칸끼리는 가까워서 사진이 2~3° 기울어도 짝이 맞다
 */
function sameLineLinks(lines: OcrLine[]): [OcrLine, OcrLine][] {
  const ps = lines.filter((l) => l.x !== undefined && l.w !== undefined && l.w > 0 && l.h! > 0)
  const out: [OcrLine, OcrLine][] = []
  for (const p of ps) {
    let pick: { q: OcrLine; dx: number } | null = null
    for (const q of ps) {
      if (q === p) continue
      const hh = Math.max(p.h!, q.h!)
      if (Math.min(p.h!, q.h!) < hh * 0.6) continue
      const gap = q.x! - (p.x! + p.w!)
      const dy = q.y! + q.h! / 2 - (p.y! + p.h! / 2)
      if (gap < -hh * 0.3 || gap > hh * 12 || Math.abs(dy) > hh * 0.45) continue
      if (!pick || gap < pick.dx) pick = { q, dx: gap }
    }
    if (pick) out.push([p, pick.q])
  }
  return out
}

/**
 * 이 묶음에서 같은 글줄 짝이 다른 줄로 갈라진 수(적을수록 바르게 묶음). rows는 돌린 조각이라 origOf로 원래 조각을 찾는다
 * (D-617-11 재발: 돌린 조각을 원래 조각과 바로 맞대 0°가 아닌 각도는 늘 0으로 세어 이 거름이 듣지 않았다)
 */
function breaks(rows: OcrLine[][], links: [OcrLine, OcrLine][], origOf: Map<OcrLine, OcrLine>): number {
  const at = new Map<OcrLine, number>()
  rows.forEach((r, i) => r.forEach((p) => at.set(origOf.get(p) ?? p, i)))
  return links.filter(([a, b]) => at.get(a) !== at.get(b)).length
}

function buildRows(lines: OcrLine[]): Row[] {
  if (!lines.length || !lines.every((l) => l.y !== undefined && l.h !== undefined)) {
    return lines.map((l) => ({ text: l.text, pieces: [l] }))
  }
  // 옆으로·거꾸로 찍힌 사진(D-1220-OCR1): 먼저 90° 단위로 바로 세운 뒤 조금 기운 사진처럼 묶는다. 옆 각도에서는
  // 기울기 재기·같은 글줄 짝 거름이 듣지 않아, 약 줄 점수가 조금 더 높은 기운 각도(86°)를 골라 영수증 표 줄에
  // 옆 복약안내 칸 이름·숫자가 섞여 붙었다
  const turn = sidewaysTurn(lines)
  if (turn) {
    const upright = rotate(lines, turn).map((l) => (l.a !== undefined ? { ...l, a: l.a - turn } : l))
    return buildRows(upright)
  }
  const base = splitTall(lines)
  // 글자 인식이 준 줄 각도가 있으면 그 각도(와 반대 방향)도 후보 앞에
  const as = lines.filter((l) => l.a !== undefined && l.text.length >= 3).map((l) => l.a!)
  const given = as.length >= 3 ? Math.round(median(as)) : 0
  const old = given && Math.abs(given) > 1 ? [given, -given, ...ANGLES.slice(1)] : ANGLES.slice(1)
  // 조각 자리로 잰 기울기(0.25° 단위)도 후보 앞에: 2° 간격 후보로는 넓은 표의 3° 기울기를 바로 세우지 못한다
  // 글줄 각도가 조금(±6° 안)이면 돌리지 않은 자리에서 바로 잰다(D-617-11 재발): 바로 찍은 넓은 표에서도 폰 글자 인식이
  // 줄마다 1~2° 각도를 주는데, 그만큼 먼저 돌려 놓고 남은 각도를 재면 0.25° 차이가 잘 안 갈려 그 각도에 머물렀다
  const rest =
    Math.abs(given) <= 6 ? measureSkew(base) : Math.abs(given) <= 45 ? measureSkew(rotate(base, given)) : null
  const fine = rest !== null ? [Math.abs(given) <= 6 ? rest : given + rest] : []
  const cands = [...fine, ...old.filter((a) => !fine.includes(a))]
  // 조금 기운 각도(옆으로·거꾸로 아님)는 먼저 같은 글줄 짝을 가장 적게 가르는 각도만 남긴다(D-617-11).
  // 약 줄 점수는 다른 줄의 숫자·용법이 붙어도 오르므로, 넓은 표가 2~3° 기울면 점수만으로는 줄이 한 칸씩 밀려 섞인다
  const small = (a: number) => Math.abs(a) <= 15
  const links = Math.abs(given) <= 45 ? sameLineLinks(base) : []
  const grouped = new Map<number, OcrLine[][]>()
  const origOf = new Map<OcrLine, OcrLine>()
  const rowsAt = (a: number) => {
    if (!grouped.has(a)) {
      const turned = rotate(base, a)
      turned.forEach((t, i) => origOf.set(t, base[i]))
      grouped.set(a, groupRows(turned))
    }
    return grouped.get(a)!
  }
  let allowed: (a: number) => boolean = () => true
  if (links.length >= 3) {
    const tried = [0, ...cands.filter(small)]
    const b = new Map(tried.map((a) => [a, breaks(rowsAt(a), links, origOf)]))
    // 잰 기울기(없으면 0°)보다 같은 글줄 짝을 더 많이 가르는 각도는 쓰지 않는다
    const s0 = fine.length ? fine[0] : 0
    allowed = (a: number) => !small(a) || b.get(a)! <= b.get(s0)!
  }
  // 출발점: 잰 기울기 → 0° → 쓸 수 있는 각도 중 0°에 가까운 것
  const start =
    fine.length && allowed(fine[0])
      ? fine[0]
      : allowed(0)
        ? 0
        : [...cands.filter((a) => small(a) && allowed(a))].sort((x, y) => Math.abs(x) - Math.abs(y))[0]
  let best: OcrLine[][] = rowsAt(start)
  let bestScore = layoutScore(best)
  for (const a of cands) {
    if (a === start || !allowed(a)) continue
    const rows = rowsAt(a)
    const sc = layoutScore(rows)
    // 글줄 각도가 거의 0인데 조금만 돌린 각도는 이득이 분명할 때만(같은 표가 각도에 따라 숫자 줄이 엇갈려 묶임)
    const margin = Math.abs(given) <= 1 && Math.abs(a) <= 14 ? 1 : 0.5
    if (sc > bestScore + margin) {
      best = rows
      bestScore = sc
    }
  }
  return splitByNames(
    best.map((r) => {
      const pieces = [...r].sort((a, b) => (a.x ?? 0) - (b.x ?? 0))
      return { text: pieces.map((p) => p.text).join(' '), pieces }
    }),
  )
}

/**
 * 한 줄로 묶였는데 약 이름 조각이 둘 이상이고 세로 자리가 다르면(위아래 두 약 줄이 붙음) 이름마다 줄을 나눈다(D-617-11 재발 2).
 * 묶음 각도·키 큰 조각 때문에 위아래 표 줄이 한 줄이 되면 아래 약이 통째로 빠지고 그 숫자가 위 약에 붙었다.
 * 조각마다 세로 가운데가 가장 가까운 이름의 줄로 보낸다. 같은 높이에 나란히 적힌 이름(옆 칸)은 그대로 둔다
 */
function splitByNames(rows: Row[]): Row[] {
  const out: Row[] = []
  const mid = (p: OcrLine) => p.y! + p.h! / 2
  for (const r of rows) {
    const named = r.pieces.filter((p) => p.y !== undefined && p.h !== undefined && findName(fixOcr(p.text)))
    if (named.length < 2) {
      out.push(r)
      continue
    }
    const sorted = [...named].sort((a, b) => mid(a) - mid(b))
    const groups: OcrLine[][] = [[sorted[0]]]
    for (const p of sorted.slice(1)) {
      const g = groups[groups.length - 1]
      const gm = median(g.map(mid))
      const h = median([...g, p].map((q) => q.h!))
      if (mid(p) - gm >= h * 0.5) groups.push([p])
      else g.push(p)
    }
    if (groups.length < 2 || !r.pieces.every((p) => p.y !== undefined && p.h !== undefined)) {
      out.push(r)
      continue
    }
    const centers = groups.map((g) => median(g.map(mid)))
    const parts: OcrLine[][] = centers.map(() => [])
    for (const p of r.pieces) {
      let k = 0
      for (let i = 1; i < centers.length; i++) if (Math.abs(mid(p) - centers[i]) < Math.abs(mid(p) - centers[k])) k = i
      parts[k].push(p)
    }
    for (const ps of parts) {
      const pieces = [...ps].sort((a, b) => (a.x ?? 0) - (b.x ?? 0))
      out.push({ text: pieces.map((p) => p.text).join(' '), pieces })
    }
  }
  return out
}

/** 세로 가운데가 가까운 조각을 한 줄로(왼쪽부터). 자리가 없으면 받은 순서 그대로 */
export function toRows(lines: OcrLine[]): OcrLine[] {
  return buildRows(lines).map((r) => ({ text: r.text }))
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
  /(약품명|약 ?이름|복약|안내|주의|부작용|조제|교부|환자|성명|나이|처방|보관|약국|의원|병원|전화|주소|투약|용법|합계|금액|본인|부담|영수|날짜|일자|번호|면허|약사|확인|효능|모양|색|코팅|장방형|원형|타원|사각|삼각|발행|문서|가상 데이터|총액|약제비|^수정$|변경|^경질|^연질|기호)/
// 줄 어디에서든: 앞이 줄 처음·빈칸·괄호 닫힘·표시 기호(*·@·▶·★ 등)이고, 제형 끝말로 끝나며
// 뒤가 빈칸·숫자·괄호·'/'·'_'·끝('약이름정/1정', '약이름정_(1정)')
const NAME = new RegExp(
  `(?:^|[\\s\\]】)*@▶►★☆•'"])([가-힣A-Za-z][가-힣A-Za-z0-9·\\-+]{0,30}?(?:${FORMS.join('|')}))(?=[\\s\\d(\\[/_]|$)`,
  'g',
)
// 복합제 함량 '5/50mg'도 한 덩어리로(앞 숫자를 버리면 다른 함량이 된다)
const STRENGTH =
  /(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)*)\s*(mg|밀리그램|밀리그람|mcg|㎎|g|mL|ml|㎖)(?:\s*\/\s*\d*\s*(?:정|캡슐|mL|ml|T))?/i
const UNIT = '(정|캡슐|포|mL|ml|㎖|알|T|C|봉)'

/** 약품 코드(예: D12345678)와 '(약)' 같은 머리말은 줄에서 뺀다 */
const PREFIX = /(?:^|\s)[-|.·']?(?:[A-Z]?\d{6,}\s*)?\(\s*약\s*\)\s*|(?:^|\s)[A-Z]?\d{6,}(?=\s)/g

// 처방전은 '약이름 정 [함량]'처럼 제형 앞을 띄워 쓴다 → 붙여서 찾는다
const SPACED_FORM = new RegExp(`([가-힣A-Za-z0-9])\\s(${FORMS.join('|')})(?=\\s*[\\[(\\d]|\\s*$)`, 'g')

// D-1226-44 실기기 줄: 좁은 칸에서 단위 끝 글자가 다음 줄로 넘어가 '650밀리그'로 끝남 → 함량을 통째로 버렸다
const CUT_UNIT = /(\d\s*)밀리그(?![램람])/g

function cleanBody(text: string): string {
  return text.replace(PREFIX, ' ').replace(SPACED_FORM, '$1$2').replace(CUT_UNIT, '$1밀리그램')
}

// 설명 글에서 제형 끝말로 끝나 약 이름처럼 보이는 조각('필름코팅정' 오인식, '혈액')
const JUNK = /^(필름|혈액|수급)/

// D-1226-44: 긴 이름이 띄어 읽히거나 두 줄로 나뉘면 '알서방정' · '이알서방정'처럼 꼬리만 이름이 된다.
// 앞 글자가 두 자 이하인 긴 제형 이름은 혼자서는 약 이름이 아니다
const TAIL = /^[가-힣]{0,2}(?:서방정|장용정|연질캡슐|필름코팅정)$/
const NAME_PART = /^(?=.*[가-힣])[가-힣A-Za-z0-9·\-+]+$/

/** 꼬리 앞에 띄어 읽힌 이름 조각들을 붙인다 */
function joinTail(text: string): string {
  return text.replace(
    /(^|\s)([가-힣]{0,2}(?:서방정|장용정|연질캡슐|필름코팅정))(?=[\s\d([/_]|$)/,
    (all, lead, tail, at) => {
      const before = text.slice(0, at).split(/\s+/).filter(Boolean)
      const parts: string[] = []
      while (before.length && NAME_PART.test(before[before.length - 1]) && !SKIP.test(before[before.length - 1]))
        parts.unshift(before.pop()!)
      return parts.length ? `${lead}\u0000${tail}` : all
    },
  )
}

function findName(text: string): { name: string; end: number; start: number; body: string } | null {
  let body = cleanBody(text)
  const marked = joinTail(body)
  const cut = marked.indexOf('\u0000')
  if (cut >= 0) {
    const head = marked.slice(0, cut).trimEnd().split(/\s+/)
    let k = head.length
    while (k > 0 && NAME_PART.test(head[k - 1]) && !SKIP.test(head[k - 1])) k--
    body = [...head.slice(0, k), head.slice(k).join('') + marked.slice(cut + 1)].join(' ').trim()
  }
  for (const m of body.matchAll(NAME)) {
    const head = m[1]
    // 두 글자 이름('노액'·'나정')은 설명 글의 조각이 대부분이라 버린다
    if (SKIP.test(head) || head.length < 3 || FORMS.includes(head) || JUNK.test(head)) continue
    const start = m.index! + m[0].length - head.length
    return { name: head.replace(/\s+/g, ' ').trim(), start, end: start + head.length, body }
  }
  return null
}

const LIQUID = /(시럽|현탁액|액)$/
const POWDER = /(산|과립)$/

/** 단위가 안 적혔으면 제형으로 */
function unitOf(name: string, u: string): string {
  if (/캡슐|C/.test(u)) return '캡슐'
  if (/포|봉/.test(u)) return '포'
  if (/m[lL]|㎖/.test(u)) return 'mL'
  if (/정|T|알/.test(u)) return '정'
  return name.endsWith('캡슐') ? '캡슐' : LIQUID.test(name) ? 'mL' : POWDER.test(name) ? '포' : '정'
}

function num(s: string): number {
  return s === '½' || s === '1/2' ? 0.5 : s === '1/4' ? 0.25 : Number(s)
}

const okAmount = (v: number) => v > 0 && v <= 10
const okTimes = (v: number) => Number.isInteger(v) && v >= 1 && v <= 6
const okDays = (v: number) => Number.isInteger(v) && v >= 1 && v <= 365

interface Dose {
  amount: number | null
  unit: string
  times: number | null
  days: number | null
}

/** 같은 줄 글에서 '1회 N'·'N정씩'·'하루 N회'·'N일(분)'을 찾는다. 찾은 부분은 지워 남은 숫자와 섞이지 않게 */
function inlineDose(s: string): Dose & { rest: string } {
  let rest = ` ${s} `
  let amount: number | null = null
  let unit = ''
  let times: number | null = null
  let days: number | null = null
  const take = (re: RegExp, f: (m: RegExpMatchArray) => void) => {
    const m = rest.match(re)
    if (m) {
      f(m)
      rest = rest.replace(m[0], ' ')
    }
  }
  take(
    /1\s*회\s*(?:투약량|량)?\s*:?\s*(½|1\/2|1\/4|\d+(?:\.\d+)?)\s*(?:(정|캡슐|포|mL|ml|㎖|알|봉)(?![가-힣]))?/,
    (m) => {
      amount = num(m[1])
      unit = m[2] ?? ''
    },
  )
  take(new RegExp(`(½|1\\/2|1\\/4|\\d+(?:\\.\\d+)?)\\s*${UNIT}\\s*씩`), (m) => {
    amount = amount ?? num(m[1])
    unit = unit || m[2]
  })
  take(/(?:1\s*일|하루|해루|매일)\s*(\d)\s*(?:회|번)/, (m) => {
    times = Number(m[1])
  })
  take(/(?:^|[^\d.])(\d)\s*회(?!\s*(?:량|분|투약))/, (m) => {
    times = times ?? Number(m[1])
  })
  take(/(\d{1,3})\s*일\s*분/, (m) => {
    days = Number(m[1])
  })
  take(/(?:투약\s*)?일수\s*:?\s*(\d{1,3})/, (m) => {
    days = days ?? Number(m[1])
  })
  take(/(?:^|[\s/])(\d{1,3})\s*일(?![\s]*(?:\d|횟수|투여|분))/, (m) => {
    days = days ?? Number(m[1])
  })
  // D-1226-43: '약 0.5정 1일 3회'처럼 '1회' · '씩' 없이 단위만 붙은 양. 읽지 않으면 1정으로 채워져
  // 같은 약의 1정 줄과 값이 같아지고 0.5정 줄이 말없이 사라진다. 총량('206정')은 10을 넘어 걸리지 않는다
  if (amount === null && (times !== null || days !== null)) {
    const m = rest.match(/(?:^|\s)(½|1\/2|1\/4|\d(?:\.\d+)?)\s*(정|캡슐|포|알)(?![가-힣A-Za-z])/)
    if (m && okAmount(num(m[1]))) {
      amount = num(m[1])
      unit = m[2]
      rest = rest.replace(m[0], ' ')
    }
  }
  // 물약 'N mL'은 10을 넘기도 한다(시럽 15mL, D-1220-OCR3)
  if (amount !== null && !(okAmount(amount) || (/^(?:mL|ml|㎖)$/.test(unit) && amount <= 30))) amount = null
  if (times !== null && !okTimes(times)) times = null
  if (days !== null && !okDays(days)) days = null
  return { amount, unit, times, days, rest }
}

type Col = 'amount' | 'times' | 'days'
interface Header {
  cols: { col: Col; x: number }[]
}

const HEAD: [Col, RegExp][] = [
  // 약봉투 영수증 표는 '투약량 회수 일수'(회수), 글자 인식은 '투악랑'으로도 읽는다
  ['amount', /(1\s*회\s*(?:투약|투여)?\s*량|투[약악]\s*[량랑]|투여량)/],
  ['times', /(1\s*일\s*(?:투여)?\s*횟수|횟수|(?<!폐의약품\s*)회\s*수(?!\s*봉투))/],
  ['days', /((?:총\s*)?투약\s*일\s*수|일수)/],
]

/** 표 머리말 줄: 칸 이름이 둘 이상. 칸마다 따로 읽혔으면 그 자리를 기억한다 */
function findHeader(rows: Row[]): Header | null {
  for (const r of rows) {
    const hits = HEAD.filter(([, re]) => re.test(r.text))
    if (hits.length < 2) continue
    const cols: { col: Col; x: number }[] = []
    for (const [col, re] of HEAD) {
      const p = r.pieces.find((q) => re.test(q.text) && HEAD.filter(([, r2]) => r2.test(q.text)).length === 1)
      // 칸 가운데(너비를 모르면 왼쪽)
      if (p?.x !== undefined) cols.push({ col, x: p.x + (p.w ?? 0) / 2 })
    }
    return { cols }
  }
  return null
}

/** 표 칸 자리로: 숫자 조각을 가장 가까운 칸에 */
/** 숫자 칸 여럿이 한 조각으로 읽힌 것('1.000 2 21')을 글자 자리 비율로 나눈다 */
function splitNumbers(pieces: OcrLine[]): OcrLine[] {
  const out: OcrLine[] = []
  for (const p of pieces) {
    const toks = [...p.text.matchAll(/(½|1\/2|1\/4|\d+(?:\.\d+)?)/g)]
    if (toks.length < 2 || !p.w || p.x === undefined || !/^[\s\d.½/]+$/.test(p.text)) {
      out.push(p)
      continue
    }
    const len = p.text.length
    for (const t of toks) {
      out.push({ ...p, text: t[0], x: p.x + (p.w * t.index!) / len, w: (p.w * t[0].length) / len })
    }
  }
  return out
}

function byColumns(pieces: OcrLine[], header: Header): Partial<Record<Col, number>> {
  const out: Partial<Record<Col, number>> = {}
  if (header.cols.length < 2) return out
  const xs = header.cols.map((c) => c.x).sort((a, b) => a - b)
  const gap = Math.min(...xs.slice(1).map((x, i) => x - xs[i]))
  for (const p of splitNumbers(pieces)) {
    if (p.x === undefined || !NUM_ONLY.test(p.text)) continue
    const px = p.x + (p.w ?? 0) / 2
    let best = header.cols[0]
    for (const c of header.cols) if (Math.abs(c.x - px) < Math.abs(best.x - px)) best = c
    if (Math.abs(best.x - px) > gap * 0.6 || out[best.col] !== undefined) continue
    out[best.col] = num(p.text.trim())
  }
  return out
}

function readMed(row: Row, header: Header | null): Candidate | null {
  const found = findName(row.text)
  if (!found) return null
  const name = found.name
  const body = found.body
  // 이름 뒤 함량(이름에 붙임). 물약의 'N mL'은 한 번 양
  const tail = body.slice(found.end)
  const strength = tail.match(STRENGTH)
  const strengthNear = strength && strength.index! <= 2
  const liquidDose = LIQUID.test(name) && strengthNear && /m[lL]|㎖/.test(strength![2])
  const full = strengthNear && !liquidDose ? `${name} ${strength![1].replace(/\s+/g, '')}${strength![2]}` : name
  const others = (body.slice(0, found.start) + ' ' + (strengthNear ? tail.replace(strength![0], ' ') : tail)).trim()

  const inl = inlineDose(others)
  // 총량 칸('103 TAB' · '206정'): 1회 양('0.5 TAB')과 함께 단위 붙은 수가 둘 이상이면 마지막이 총량.
  // 며칠분 칸을 못 읽은 줄에서 총량을 며칠분으로 읽지 않게 빼 두고, 나중에 며칠분 계산에 쓴다(D-B3-05)
  const QTY = /(?:^|\s)(\d+(?:\.\d+)?)\s*(?:TAB|T|정|캡슐|CAP|C)(?![가-힣A-Za-z])/gi
  const qty = [...inl.rest.matchAll(QTY)]
  const total = qty.length >= 2 ? Number(qty[qty.length - 1][1]) : null
  if (total !== null) {
    const last = qty[qty.length - 1]
    inl.rest = inl.rest.slice(0, last.index) + ' ' + inl.rest.slice(last.index! + last[0].length)
  }
  let amount = liquidDose ? Number(strength![1]) : inl.amount
  const unit = liquidDose ? 'mL' : inl.unit
  let times = inl.times
  let days = inl.days

  // 표 칸 자리(머리말 자리로 숫자를 하나도 못 놓으면 칸이 없는 것처럼 숫자 순서로)
  let placed = false
  if (header) {
    const namePiece = row.pieces.find((p) => p.text.includes(found.name.slice(0, 2)))
    const cells = byColumns(
      row.pieces.filter((p) => p !== namePiece),
      header,
    )
    if (amount === null && cells.amount !== undefined && okAmount(cells.amount)) amount = cells.amount
    if (times === null && cells.times !== undefined && okTimes(cells.times)) times = cells.times
    if (days === null && cells.days !== undefined && okDays(cells.days)) days = cells.days
    placed = Object.keys(cells).length > 0
  }
  // 칸 자리가 없으면 남은 숫자 순서대로(양·횟수·일수)
  const bare = (inl.rest.match(/(?:^|\s)(½|1\/2|1\/4|\d+(?:\.\d+)?)(?=\s|$)/g) ?? []).map((x) => num(x.trim()))
  const noCols = !header || header.cols.length < 2 || !placed
  let amountGuess = false
  if (noCols && bare.length) {
    // 1회 양을 이미 알면(물약 'N mL', '1회 N') 남은 숫자는 횟수·일수부터
    // 글자 인식이 붙여 읽은 '1 3' → '13'(숫자 둘뿐이고 첫째가 양 1~2·횟수 1~6로 나뉠 때만)
    if (amount === null && bare.length === 2 && /^[12][1-6]$/.test(String(bare[0])) && okDays(bare[1])) {
      const v = String(bare[0])
      bare.splice(0, 1, Number(v[0]), Number(v[1]))
    }
    // 1회 양을 이미 알거나, 숫자 둘 중 둘째가 횟수일 수 없는 수(>6)면 '횟수·일수'(양 칸을 못 읽은 표)
    const shift = bare.length <= 2 && (amount !== null || (bare.length === 2 && bare[1] > 6 && okTimes(bare[0])))
    const [a, t, d] = shift ? [undefined, ...bare] : bare
    if (amount === null && a !== undefined && okAmount(a)) {
      amount = a
      // 숫자가 셋보다 적으면 어느 칸이 빠졌는지 모른다: '1 3 3'에서 1을 놓친 '3 3'이 3캡슐로 들어갔다(D-0102-03, 아이폰)
      // (½ · 0.5처럼 한 알이 안 되는 수는 1회 양뿐이라 믿는다)
      amountGuess = bare.length < 3 && Number.isInteger(a)
    }
    if (times === null && t !== undefined && okTimes(t)) times = t
    if (days === null && d !== undefined && okDays(d)) days = d
  }
  // D-1226-43: 단위 없는 총량 칸('양 · 횟수 · 일수 · 총량'). 작은 숫자 '0.5'를 못 읽으면 1정으로 채워져 같은 약의
  // 1정 줄과 값이 같아지고 말없이 합쳐졌다 → 일수 바로 뒤 수가 있으면 총량 ÷ (횟수 × 일수)로 1회 양을 채운다
  let sum = total
  if (sum === null && times !== null && days !== null && bare.length >= 3 && bare[bare.length - 2] === days) {
    const t = bare[bare.length - 1]
    const q = t / (times * days)
    if (okAmount(q) && Number.isInteger(q * 4) && (amount === null || amount === q)) {
      amount = q
      sum = t
    }
  }
  // 며칠분 = 총량 ÷ (1회 양 × 하루 횟수): 며칠분을 못 읽었거나, 읽은 며칠분이 총량과 같은 수(총량을 며칠분으로 읽음)일 때
  if (total !== null && amount !== null && times !== null && amount * times !== 1) {
    const d = total / (amount * times)
    if (Number.isInteger(d) && okDays(d) && (days === null || days === total)) days = d
  }
  // 표의 숫자 일부만 읽었거나 아무 값도 못 읽은 줄의 1회 양. '1일 3회 5일분'처럼 양이 원래 안 적힌 줄은 예전 그대로 둔다
  const amountUnsure =
    sum === null && (amountGuess || (amount === null && (bare.length > 0 || (times ?? days) === null)))
  const code = row.text.match(CODE_BEFORE_NAME)?.[1]
  const when = readUsage(others, times)
  // 물약(시럽 · 현탁액 · 액)은 'N mL'로 적힌 양만 믿는다(희성님 12/20, D-1220-OCR3): 영수증 표 투약량 '1'은
  // mL가 아니어서(손글씨 15mL) 1mL로 넣으면 틀린 양을 확신하게 된다 → 0(추정, MN31 노랑 '1회 양')으로 묻는다
  const mlRead = liquidDose || /^(?:mL|ml|㎖)$/.test(unit)
  if (LIQUID.test(name) && (!mlRead || amount === null)) amount = 0
  return {
    name: full.replace(/\s+/g, ' ').trim(),
    amount: amount ?? 1,
    unit: unitOf(name, unit),
    times,
    days,
    ...(sum !== null ? { total: sum } : {}),
    ...(amountUnsure ? { amountUnsure } : {}),
    ...(code ? { code } : {}),
    ...(when ? { when } : {}),
  }
}

// 이름 바로 앞 보험 코드: '641601920 (약) 약이름…'(글자 인식이 첫 숫자를 영문으로 읽기도 함 'D73400340')
const CODE_BEFORE_NAME = /(?:^|\s|[-|.·'])([A-Z]?\d{8,9})\s*(?:\(\s*약\s*\)\s*)?(?=[가-힣A-Za-z])/

const core = (n: string) => n.replace(/\s+/g, '').replace(/\d+(?:\.\d+)?(?:mg|mcg|g|ml|mL)/gi, '')

/**
 * 약 표 찾기: 머리말 줄(칸 이름 둘 이상) 바로 아래로 '약 이름 + 숫자' 줄이 2줄 이상 이어지는 곳.
 * 약 아닌 줄이 2줄 잇달아 나오면 표가 끝난 것으로 본다. 여러 곳이면 약 줄이 가장 많은 곳
 */
function findTable(rows: Row[]): { header: Header; rows: number[]; learned: Header | null } | null {
  let best: { header: Header; rows: number[]; learned: Header | null } | null = null
  rows.forEach((r, h) => {
    if (HEAD.filter(([, re]) => re.test(r.text)).length < 2) return
    const header = findHeader([r])!
    const got: number[] = []
    let gap = 0
    for (let j = h + 1; j < rows.length && gap < 2; j++) {
      const m = readMed(rows[j], header)
      if (m && (m.times !== null || m.days !== null)) {
        got.push(j)
        gap = 0
      } else gap++
    }
    if (got.length >= 2 && (!best || got.length > best.rows.length))
      best = { header, rows: got, learned: learnColumns(rows, got) }
  })
  return best
}

const numberXs = (r: Row) =>
  splitNumbers(r.pieces)
    .filter((p) => p.x !== undefined && NUM_ONLY.test(p.text))
    .map((p) => p.x! + (p.w ?? 0) / 2)
    .sort((a, b) => a - b)

/**
 * 표 칸 자리를 숫자가 셋 다 있는 표 줄들에서 배운다(머리말이 한 조각으로 읽혀 칸 자리를 모를 때 쓰려고).
 * 숫자가 빠진 줄('약이름 1 4')에만 쓴다: 4를 일수 칸에 놓도록
 */
function learnColumns(rows: Row[], got: number[]): Header | null {
  const xs: number[][] = [[], [], []]
  for (const j of got) {
    const n = numberXs(rows[j])
    if (n.length === 3) n.forEach((x, i) => xs[i].push(x))
  }
  if (xs[0].length < 2) return null
  const cols: Col[] = ['amount', 'times', 'days']
  return { cols: cols.map((col, i) => ({ col, x: median(xs[i]) })) }
}

/**
 * 처방전 표에서 숫자 칸(1회 양·횟수·일수)이 약 이름보다 조금 위·아래로 찍혀 따로 한 줄이 된 것을
 * 숫자가 없는 약 줄에 붙인다. 앞뒤 둘 다 숫자 없는 약 줄이면 세로로 더 가까운 쪽
 */
function attachNumberRows(rows: Row[], header: Header | null): void {
  const mid = (r: Row) => median(r.pieces.filter((p) => p.y !== undefined).map((p) => p.y! + (p.h ?? 0) / 2))
  const bareMed = (r: Row | undefined) => {
    if (!r) return false
    const m = readMed(r, header)
    return !!m && m.times === null && m.days === null
  }
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (r.pieces.length > 4 || !r.pieces.every((p) => NUM_ONLY.test(p.text))) continue
    const prev = bareMed(rows[i - 1]) ? i - 1 : -1
    const next = bareMed(rows[i + 1]) ? i + 1 : -1
    if (prev < 0 && next < 0) continue
    const to =
      prev >= 0 && next >= 0
        ? Math.abs(mid(rows[prev]) - mid(r)) <= Math.abs(mid(rows[next]) - mid(r))
          ? prev
          : next
        : Math.max(prev, next)
    const t = rows[to]
    const pieces = [...t.pieces, ...r.pieces].sort((a, b) => (a.x ?? 0) - (b.x ?? 0))
    // 이름 조각은 그대로 앞에, 숫자는 그 뒤에(글 순서로 숫자를 읽는 약봉투 규칙과 같게)
    rows[to] = { text: `${t.text} ${r.text}`, pieces }
    rows.splice(i, 1)
    i--
  }
}

/** 같은 약 이름(함량 표기·한 글자 오인식 정도 차이) */
/** 이름에 적힌 함량('10mg', '5/50mg', '500밀리그램')을 비교용으로. 없으면 '' */
function strengthKey(n: string): string {
  const m = n
    .replace(/\s+/g, '')
    .replace(/㎎/g, 'mg')
    .match(/(\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)*)(mg|밀리그램|밀리그람|mcg|g|ml|mL)/i)
  if (!m) return ''
  const u = m[2].toLowerCase()
  return m[1] + (u.startsWith('밀리') ? 'mg' : u)
}

/**
 * D-1226-44: 이름 칸이 좁아 앞부분이 윗줄에 따로 찍힌 것. 윗줄이 이름 조각(+숫자)뿐이면 꼬리 줄에 붙인다.
 * 숫자 칸은 두 이름 줄 가운데 높이라 숫자만 있는 줄이 사이에 끼기도 한다
 */
function joinWrappedNames(rows: Row[]): void {
  const NUMS = /^(?:\s*(?:½|\d+(?:[./]\d+)?))*\s*$/
  for (let i = 1; i < rows.length; i++) {
    const found = findName(rows[i].text)
    if (!found || !TAIL.test(found.name) || found.body.slice(0, found.start).trim()) continue
    const k = i > 1 && NUMS.test(rows[i - 1].text) ? i - 2 : i - 1
    const up = rows[k].text.match(/^([가-힣][가-힣A-Za-z0-9·\-+]{3,})((?:\s+(?:½|\d+(?:[./]\d+)?))*)$/)
    if (!up || SKIP.test(up[1]) || findName(up[1])) continue
    const between = k === i - 2 ? ` ${rows[i - 1].text.trim()}` : ''
    rows[i] = {
      text: `${up[1]}${found.body.slice(found.start)}${up[2]}${between}`,
      pieces: rows.slice(k, i + 1).flatMap((r) => r.pieces),
    }
    for (let n = k; n < i; n++) rows[n] = { text: '', pieces: [] }
  }
}

// 함량만 있는 줄('650밀리그램', '(5/50mg)'), 숫자 칸이 같이 붙어 읽히기도 한다
const STRENGTH_LINE =
  /^\(?\s*(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)*\s*(?:mg|밀리그램|밀리그람|mcg|㎎))\s*\)?((?:\s+(?:½|\d+(?:[./]\d+)?))*)$/i

/**
 * D-1226-44 재시험: 이름을 붙여도 함량이 그 아랫줄에 따로 찍히면 빠졌다(다른 함량의 약으로 보임).
 * 함량이 없는 이름 줄의 바로 아랫줄(사이에 숫자만 있는 줄은 건너뜀)이 함량만이면 이름 뒤에 붙인다
 */
function joinStrengthLines(rows: Row[]): void {
  const NUMS = /^(?:\s*(?:½|\d+(?:[./]\d+)?))*\s*$/
  for (let i = 0; i < rows.length - 1; i++) {
    const found = findName(rows[i].text)
    if (!found || STRENGTH.test(found.body.slice(found.end))) continue
    let j = i + 1
    while (j < rows.length - 1 && NUMS.test(rows[j].text)) j++
    const low = rows[j].text.match(STRENGTH_LINE)
    if (!low) continue
    rows[i] = {
      text: `${found.body.slice(0, found.end)} ${low[1]}${found.body.slice(found.end)}${low[2]}`,
      pieces: [...rows[i].pieces, ...rows[j].pieces],
    }
    rows[j] = { text: '', pieces: [] }
  }
}

/**
 * fuzzy: 한 글자 차이까지 같은 약으로 볼까. 바로 이어 나온 약끼리는 보지 않는다
 * (안내 칸·영수증 표처럼 떨어진 곳에 다시 나온 것만 오인식으로 본다. 잇달아 적힌 '…모틴정'·'…모핀정'은 다른 약)
 */
function sameDrug(a: string, b: string, fuzzy = true): boolean {
  // 함량이 둘 다 적혀 있고 다르면 다른 약(같은 제품의 5mg·20mg)
  const sa = strengthKey(a)
  const sb = strengthKey(b)
  if (sa && sb && sa !== sb) return false
  const x = core(a)
  const y = core(b)
  if (x === y) return true
  // 영수증 표는 이름을 잘라 찍는다('…서방정' → '…서'): 짧은 쪽이 긴 쪽의 앞부분(4자 이상)이면 같은 약
  const [s, l] = x.length <= y.length ? [x, y] : [y, x]
  if (s.length >= 4 && l.startsWith(s.replace(/[.…]+$/, ''))) return true
  if (!fuzzy || Math.abs(x.length - y.length) > 1 || x.length < 4) return false
  let diff = 0
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) diff++
  return diff + Math.abs(x.length - y.length) <= 1
}

/** 같은 약을 두 곳에서 읽었을 때: 이쪽 1회 양을 못 읽었고 저쪽은 읽었으면 저쪽 값으로 */
export function takeAmount(to: Candidate, from: Candidate): void {
  if (!to.amountUnsure || from.amountUnsure || !(from.amount > 0)) return
  to.amount = from.amount
  to.unit = from.unit
  delete to.amountUnsure
}

/** 같은 약의 두 줄을 하나로 볼까: 한쪽에 횟수·일수가 아예 없거나(안내 칸), 양·횟수·일수가 모두 같을 때 */
function compatible(a: Candidate, b: Candidate): boolean {
  const bare = (m: Candidate) => m.times === null && m.days === null
  if (bare(a) || bare(b)) return true
  const amount = a.amount === b.amount || Boolean(a.amountUnsure || b.amountUnsure)
  return amount && a.times === b.times && a.days === b.days
}

function isoDate(y: string, m: string, d: string): string | null {
  const yy = Number(y.length === 2 ? `20${y}` : y)
  const mm = Number(m)
  const dd = Number(d)
  if (yy < 2000 || yy > 2100 || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null
  return `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
}

const DATE = /(\d{4}|\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?/g
// 받은 날 글자: 조제일·교부일·처방일·발행일(·연월일), 처방전 '교부번호 2026년 …'. '발행기관'은 아님
const DATE_LABEL = /(?:조제|교부|처방|발행)\s*(?:일|년\s*월\s*일|연\s*월\s*일|번호)/
// 받은 날이 아닌 날짜: 사용기간·복용 완료일·다음 예약일
const NOT_RECEIVED = /(까지|완료|예약|다음|유효|사용\s*기간)/

/** 받은 날 글자 조각과 가장 가까운 날짜 조각(사진 안 거리, 돌려 묶기와 무관). 글자 높이의 6배보다 멀면 없음 */
function receivedByPlace(lines: OcrLine[], today: string): string | null {
  if (!lines.every((l) => l.x !== undefined && l.y !== undefined && l.h !== undefined)) return null
  const dates: { d: string; x: number; y: number; same: OcrLine }[] = []
  for (const l of lines) {
    const t = l.text.replace(/(\d) (?=\d)/g, '$1')
    if (NOT_RECEIVED.test(t)) continue
    for (const m of t.matchAll(DATE)) {
      const d = isoDate(m[1], m[2], m[3])
      if (d && d <= today) dates.push({ d, x: l.x!, y: l.y! + l.h! / 2, same: l })
    }
  }
  let best: { d: string; dist: number } | null = null
  for (const l of lines) {
    if (!DATE_LABEL.test(l.text)) continue
    for (const c of dates) {
      const dist = c.same === l ? 0 : Math.hypot(c.x - l.x!, c.y - (l.y! + l.h! / 2))
      if (dist <= l.h! * 6 && (!best || dist < best.dist)) best = { d: c.d, dist }
    }
  }
  return best?.d ?? null
}

/** 글자 인식이 숫자·단위 근처에서 흔히 틀리는 것만 고친다('1Omog' → '10mg') */
export function fixOcr(s: string): string {
  return (
    s
      // 표 칸 줄('|')을 글자로 읽어 줄 앞뒤에 붙은 것: '|가나정'은 약 이름으로 못 읽혀 약이 빠졌다(D-1221-03)
      .replace(/^[|¦]+\s*|\s*[|¦]+$/g, '')
      .replace(/(\d)[Oo](?=\d|\s*m)/g, '$10')
      .replace(/(\d)[Oo](?=\d|\s*m)/g, '$10')
      .replace(/(\d)\s*(?:mog|rng|mq|ng|mgg)(?![a-z])/gi, '$1mg')
      // 제형 끝말 '캡슐'의 흔한 오인식('캔슐', '캅랩슐', '캡슬', '캡술', '갑셀', '껍슐')
      .replace(/(?:캅랩|캅|캔|캠|갭|켑|갑|껍)(?:슐|술|슬|셀)|캡(?:술|슬|셀)/g, '캡슐')
      // '크림'('크립')·'서방정'·'장용정'·'연질캡슐' 가운데가 띄어 읽힌 것
      .replace(/([가-힣])크립(?=[\s\d([%]|$)/g, '$1크림')
      .replace(
        /(서|장|연질)\s(방정|용정|캡슐)(?=[\s\d([/_]|$)/g,
        (m, a: string, b: string) => ({ 서방정: '서방정', 장용정: '장용정', 연질캡슐: '연질캡슐' })[a + b] ?? m,
      )
      // 제형 바로 뒤 함량의 숫자를 글자로 읽은 것('…정BOmg' → '…정80mg', '…정s00mg' → '…정500mg')
      .replace(/(정|캡슐)([0-9BOoIlSs]{1,4})(?=\s*(?:mg|㎎))/g, (m, f: string, d: string) =>
        /\d/.test(d) || d.length > 1
          ? f + d.replace(/[Oo]/g, '0').replace(/B/g, '8').replace(/[Il]/g, '1').replace(/[Ss]/g, '5')
          : m,
      )
  )
}

export function parseEnvelope(lines: OcrLine[], today: string): Envelope {
  lines = mergePasses(lines).map((l) => ({ ...l, text: fixOcr(l.text) }))
  const rows = buildRows(lines)
    .map((r) => ({ ...r, text: r.text.replace(/\s+/g, ' ').trim() }))
    .filter((r) => r.text)
  joinWrappedNames(rows)
  joinStrengthLines(rows)
  const header = findHeader(rows)
  attachNumberRows(rows, header)
  const table = findTable(rows)
  const meds: Candidate[] = []
  let received: string | null = null
  let latest: string | null = null
  let days: number | null = null
  let times: number | null = null

  const stubs: { stub: string; dose: Candidate }[] = []
  let lastMedRow = -100
  const medRows: { row: number; med: Candidate }[] = []
  // 영수증 표(머리말 아래 '약 이름 + 양·횟수·일수' 줄)가 있으면 그 줄을 먼저 읽는다: 같은 약이 복약안내 칸에
  // 다시 나오면 표의 값이 남고(먼저 넣은 값이 이김), 안내 칸에서는 빈 값만 채운다
  const order = table ? [...table.rows, ...[...rows.keys()].filter((i) => !table.rows.includes(i))] : [...rows.keys()]
  const footer = footerRow(rows)
  // 머리말을 못 읽었어도 숫자 셋이 다 있는 약 줄이 둘 이상이면 그 줄들에서 칸 자리를 배워, 숫자가 빠진 줄에 쓴다
  // (D-0102-03: '0.5'를 못 읽은 '3 3'이 3정 3회가 되지 않고 횟수 · 일수 칸으로 간다)
  const spots = learnColumns(
    rows,
    [...rows.keys()].filter((i) => i < footer && readMed(rows[i], null) !== null),
  )
  for (const rowNo of order) {
    const r = rows[rowNo]
    const t = r.text
    // 처방전 표 아래 조제 내역 칸('조제 약사 성명' → '약-4정' 오인식, D-828-01)은 약 후보가 아니다. 날짜만 본다
    const belowTable = rowNo > footer
    // 날짜 안 숫자 사이 빈칸('2026-1 1-10')은 날짜를 찾을 때만 붙인다
    const dt = t.replace(/(\d) (?=\d)/g, '$1')
    const kw = dt.search(DATE_LABEL)
    let near: { d: string; dist: number } | null = null
    for (const m of dt.matchAll(DATE)) {
      const d = isoDate(m[1], m[2], m[3])
      if (!d || d > today) continue
      if (!NOT_RECEIVED.test(dt) && (!latest || d > latest)) latest = d
      // 한 줄에 날짜가 여럿이면(돌려 묶은 줄) 조제일·교부일 글자 바로 뒤의 날짜
      if (kw >= 0) {
        const dist = m.index! >= kw ? m.index! - kw : 1000 + kw - m.index!
        if (!near || dist < near.dist) near = { d, dist }
      }
    }
    if (near) received = received ?? near.d

    const inTable = !!table?.rows.includes(rowNo)
    const hdr =
      inTable && table!.learned && numberXs(r).length < 3 && table!.header.cols.length < 3
        ? table!.learned
        : inTable
          ? table!.header
          : spots && !header?.cols.length && numberXs(r).length < 3
            ? spots
            : header
    const med = belowTable ? null : readMed(r, hdr)
    // 영수증 표 이름 칸이 좁아 제형 끝말이 잘린 줄('…메부틴: 1 3 3', D-1220-OCR2): 이름 조각 + 숫자만이면
    // 따로 모았다가, 사진의 다른 곳(복약안내 칸)에서 그 이름으로 시작하는 약을 하나만 찾으면 그 약 값으로 쓴다
    // D-1221-03: 이름 가운데가 띄어 읽힌 것('…아자 하하: 1 3 3')도 같은 줄로 본다
    const cut = med
      ? null
      : (t.match(/^([가-힣](?:[가-힣]| (?=[가-힣])){4,})\s*[:;.·…]?\s+((?:(?:½|\d+(?:\.\d+)?)\s*){2,3})$/) ??
        // 같은 높이의 옆 안내 글이 뒤에 붙은 줄은 쌍점과 숫자 셋이 다 있을 때만
        t.match(/^([가-힣](?:[가-힣]| (?=[가-힣])){4,})\s*[:;]\s*((?:½|\d+(?:\.\d+)?)(?: \d{1,3}){2})(?= [가-힣(-])/))
    if (cut) {
      const stub = cut[1].replace(/ /g, '')
      // 숫자 두 칸이 붙어 읽힌 것('1 33' = 1 · 3 · 3): 칸이 둘뿐이고 끝 칸이 같은 숫자 두 자면 나눈다(33일로 읽지 않게)
      const nums = cut[2].trim().split(/\s+/)
      const fixed = nums.length === 2 && /^([1-9])\1$/.test(nums[1]) ? `${nums[0]} ${nums[1][0]} ${nums[1][1]}` : cut[2]
      const dose = readMed({ text: `${stub}정 ${fixed}`, pieces: [] }, null)
      if (dose && (dose.times !== null || dose.days !== null)) stubs.push({ stub, dose })
    }
    if (!med) {
      if (belowTable) continue
      // 약 줄 바로 아래(3줄 안) 따로 적힌 날짜 범위('1-23일')는 위쪽 가장 가까운 약의 먹는 날(D-828-04)
      if (onlyRange(t)) {
        const above = medRows.filter((x) => x.row < rowNo && rowNo - x.row <= 3).sort((a, b) => b.row - a.row)[0]
        if (above && !above.med.monthDays) above.med.monthDays = monthRange(t)!
        continue
      }
      // 약봉투가 이름 칸과 복용법 칸('1정 3회 5일')을 다른 높이로 찍은 것: 바로 앞 약이 횟수·일수를
      // 하나도 못 읽었으면 그 약 값으로(사이에 설명 줄이 끼어도 약 줄 뒤 4줄까지)
      const last = meds[meds.length - 1]
      if (last && last.times === null && last.days === null && rowNo - lastMedRow <= 4) {
        const d = inlineDose(t)
        if (d.times !== null && d.days !== null) {
          last.times = d.times
          last.days = d.days
          last.borrowed = true
          if (d.amount !== null && last.amount === 1) last.amount = d.amount
          delete last.amountUnsure
        }
      }
      // 약 줄이 아니면 사진 전체 값으로('1일 3회 5일분' 같은 손글씨·안내 줄)
      // 표 머리말 줄('투약일수 1일 투약횟수')의 숫자는 값이 아니다(D-828-01)
      const dm = /1\s*회\s*투약량/.test(t)
        ? null
        : (t.match(/(\d{1,3})\s*일\s*분/) ?? t.match(/투약\s*일수\s*:?\s*(\d{1,3})/))
      if (dm && !days && okDays(Number(dm[1]))) days = Number(dm[1])
      const tm = t.match(/(?:1\s*일|하루)\s*(\d)\s*(?:회|번)/)
      if (tm && !times && okTimes(Number(tm[1]))) times = Number(tm[1])
      continue
    }
    // 같은 약이 안내 칸·영수증 표에 두 번 나오면 하나로(빈 값은 채움). 양·횟수·일수가 둘 다 적혀 있고
    // 다르면 다른 줄(처방전에 같은 약이 용량만 달리 여러 줄 있음)
    // 한 글자 차이는 바로 앞 약과는 맞추지 않는다(사이에 다른 약이 있어야 '다시 나온 같은 약')
    // 표 밖(복약안내 칸)에 다시 나온 표의 약은 함량을 다르게 읽었어도 같은 약으로 본다('…정3mg' 오인식)
    const tableSame =
      table && !inTable && med.times === null && med.days === null
        ? meds.find((m) => core(m.name) === core(med.name) || sameDrug(m.name, med.name))
        : undefined
    const same =
      tableSame ?? meds.find((m) => sameDrug(m.name, med.name, m !== meds[meds.length - 1]) && compatible(m, med))
    if (same) {
      if (core(same.name) === core(med.name)) same.readTwice = true
      takeAmount(same, med)
      same.times = same.times ?? med.times
      same.days = same.days ?? med.days
      if (!same.code && med.code) same.code = med.code
      if (!same.when && med.when) same.when = med.when
      // 표의 이름이 기준(안내 칸에서 함량을 잘못 읽은 이름으로 바꾸지 않음)
      if (!tableSame && same.name.length < med.name.length && sameDrug(same.name, med.name)) same.name = med.name
      continue
    }
    const range = monthRange(t)
    if (range && !med.when?.prn) med.monthDays = range
    meds.push(med)
    medRows.push({ row: rowNo, med })
    lastMedRow = rowNo
  }
  for (const { stub, dose } of stubs) {
    const hit = meds.filter((m) => core(m.name).startsWith(stub))
    // D-1221-03: 사진의 다른 곳에서 그 이름의 약을 못 찾으면(안내 칸 이름을 못 읽음 · 글자 다름) 말없이 버리지 않고
    // 잘린 이름 그대로 약 후보로 둔다 — 사전이 잘린 이름으로 맞추거나, 못 맞추면 MN32에서 이름을 확인받는다.
    // 안내 칸 이름이 한 글자 다르게 읽혔으면 mergeEchoes(잘린 이름 · 자모 가까움)가 하나로 합친다
    if (hit.length === 0) {
      meds.push({ ...dose, name: stub, cut: true })
      continue
    }
    if (hit.length !== 1) continue
    const m = hit[0]
    if (m.times !== null || m.days !== null) continue
    m.times = dose.times
    m.days = dose.days
    if (m.amount === 1 || m.amountUnsure) {
      m.amount = dose.amount
      if (dose.amountUnsure) m.amountUnsure = true
      else delete m.amountUnsure
    }
    m.readTwice = true
  }
  // 사진 전체 값이 없으면 약마다 값 중 가장 많은 것
  // D-617-11: 며칠분은 가장 많은 값이 하나로 정해지지 않으면(5일 · 7일 하나씩) 비운다 — 못 읽은 약에 옆 약의 값이
  // 들어가 '1번째 약 5일'처럼 조용히 틀리지 않게(빈 값은 사람이 확인)
  const most = (xs: (number | null)[], tie: 'first' | 'none' = 'first') => {
    const c = new Map<number, number>()
    for (const x of xs) if (x !== null) c.set(x, (c.get(x) ?? 0) + 1)
    const s = [...c].sort((a, b) => b[1] - a[1])
    if (tie === 'none' && s.length > 1 && s[0][1] === s[1][1]) return null
    return s[0]?.[0] ?? null
  }
  return {
    meds,
    received: receivedByPlace(lines, today) ?? received ?? latest,
    days:
      days ??
      most(
        meds.map((m) => m.days),
        'none',
      ),
    timesPerDay: times ?? most(meds.map((m) => m.times)),
    hospital: placeName(rows, HOSPITAL_END),
    pharmacy: placeName(rows, PHARMACY_END),
  }
}

// 용법 칸 날짜 범위: '1-23일' · '1~23일' · '매월 1-23일'('1일 1회'·'5일분'·날짜 '12-20'은 아님)
const MONTH_RANGE = /(?:^|\s)(?:매월|매달)?\s*(\d{1,2})\s*[-~∼]\s*(\d{1,2})\s*일(?!\s*(?:분|째|간))/
function monthRange(t: string): { from: number; to: number } | null {
  const m = t.match(MONTH_RANGE)
  if (!m) return null
  const [from, to] = [Number(m[1]), Number(m[2])]
  return from >= 1 && from < to && to <= 31 ? { from, to } : null
}
/** 줄이 날짜 범위만으로 되어 있나(두 번 읽어 '1-23일 1-23일'로 붙은 것 포함) */
const onlyRange = (t: string) =>
  monthRange(t) !== null && t.replace(new RegExp(MONTH_RANGE.source, 'g'), ' ').trim() === ''

// 처방전 약 표가 끝났음을 알리는 줄: '- 뒷장 계속 -', '의약품 조제 내역', '조제 시 참고사항'(빈칸·오인식 '조제 시4' 포함)
const FOOTER = /뒷장계속|조제내역|조제시참고/
/** 약 줄이 하나 이상 나온 뒤에 처음 나오는 표 끝 줄(없으면 끝까지) — 약봉투 맨 위 '조제내역' 머리말은 약 줄보다 위라 상관없음 */
function footerRow(rows: Row[]): number {
  let named = false
  for (let i = 0; i < rows.length; i++) {
    const flat = rows[i].text.replace(/\s+/g, '')
    if (named && FOOTER.test(flat)) return i
    if (findName(rows[i].text)) named = true
  }
  return Infinity
}

const PHARMACY_END = /약국$/
const HOSPITAL_END = /(의원|병원|의학과|소아과|치과|클리닉)$/
// 이름 앞에 붙어 읽히는 칸 이름('상호'·'명칭'), 이름이 아닌 말('처방조제약국'·'병원정보'·'외부 병원')
const PLACE_LABEL = /^(상호|상|호|성|명|칭|명칭|기관명|조제기관명|의료기관|발행기관|처방전|참고사항|발행|병원명|약국명)/
const NOT_PLACE = /^(처방|조제|외부|병원|약국|의원|의료|정보|발행|담당|협력|인근|원외|내에)/

/**
 * 약국·병원 이름만 골라낸다(줄 전체가 아니라). 끝말(약국·의원·병원…)로 끝나는 낱말에, 앞의 한두 글자 조각
 * ('송 파 웰 약국')을 붙인다. 여러 번 나오면 '상호·명칭' 칸 줄의 것 → 가장 많이 나온 것
 */
function placeName(rows: Row[], end: RegExp): string | null {
  const count = new Map<string, number>()
  let labeled: string | null = null
  for (const r of rows) {
    // 낱글자로 띄어 읽힌 이름('서 울 아 산 병 원')은 먼저 붙인다
    const toks = r.text
      .replace(/(?<=(?:^|\s)[가-힣])\s(?=[가-힣](?:\s|$))/g, '')
      .split(/[\s|:：()[\]{}<>"'.,·*]+/)
      .map((t) => t.replace(/[^가-힣A-Za-z0-9&]/g, ''))
      .filter(Boolean)
    toks.forEach((t, i) => {
      if (!end.test(t)) return
      let name = t
      // 끝말만 따로 읽혔으면('송파웰 약국') 바로 앞 낱말을 붙인다(칸 이름 '상호'·'명칭'에서 멈춤)
      for (let j = i - 1; j >= 0 && j >= i - 3 && name.replace(end, '').length < 2; j--) {
        const p = toks[j]
        if (!/^[가-힣0-9]{1,8}$/.test(p) || /^(상|호|성|명|칭|상호|명칭|싱|내에|외부|및|또는|에서)$/.test(p)) break
        name = p + name
      }
      name = name.replace(PLACE_LABEL, '')
      const core = name.replace(end, '')
      if (core.length < 2 || NOT_PLACE.test(name) || name.length > 20) return
      count.set(name, (count.get(name) ?? 0) + 1)
      if (!labeled && /(상\s*호|명\s*칭|기관\s*명|약국\s*명|병원\s*명|발행\s*기관)/.test(r.text)) labeled = name
    })
  }
  if (labeled) return labeled
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

/** 하루 몇 번 → 처음 고를 때(사람이 MA4·MA5에서 바꿈) */
export function slotsFor(times: number | null): import('./planner').Slot[] {
  if (times === 1) return ['morning']
  if (times === 2) return ['morning', 'dinner']
  if (times === 3) return ['morning', 'lunch', 'dinner']
  if (times === 4) return ['morning', 'lunch', 'dinner', 'bedtime']
  return []
}
