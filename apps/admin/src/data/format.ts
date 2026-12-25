// 화면 글자 모양(서울 시각 · 숫자 · 돈). 서버는 UTC ISO로 주고 화면은 서울 시각으로만 보여 준다.
const TZ = 'Asia/Seoul'

function parts(iso: string) {
  const f = new Intl.DateTimeFormat('ko-KR', {
    timeZone: TZ,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  })
  const out: Record<string, string> = {}
  for (const p of f.formatToParts(new Date(iso))) out[p.type] = p.value
  return out
}

/** 12:10 */
export function hm(iso: string | null | undefined): string {
  if (!iso) return '—'
  const p = parts(iso)
  return `${p.hour}:${p.minute}`
}

/** 12/7 */
export function md(iso: string | null | undefined): string {
  if (!iso) return '—'
  const p = parts(iso)
  return `${p.month}/${p.day}`
}

/** 12/7 01:00 */
export function mdhm(iso: string | null | undefined): string {
  return iso ? `${md(iso)} ${hm(iso)}` : '—'
}

/** 12월 7일 (월) 12:10 */
export function headDate(iso: string): string {
  const p = parts(iso)
  return `${p.month}월 ${p.day}일 (${p.weekday}) ${p.hour}:${p.minute}`
}

/** 2026-12-01 → 12/1 */
export function dayOnly(ymd: string | null | undefined): string {
  if (!ymd) return '—'
  const [, m, d] = ymd.split('-').map(Number)
  return `${m}/${d}`
}

export const num = (n: number | null | undefined) => (n === null || n === undefined ? '—' : n.toLocaleString('ko-KR'))

/** 통화 기호를 붙인 돈(USD $6.40 · KRW ₩8,800) */
export function money(v: number | null | undefined, currency: string | null | undefined): string {
  if (v === null || v === undefined) return '—'
  if ((currency ?? 'USD').toUpperCase() === 'KRW') return `₩${Math.round(v).toLocaleString('ko-KR')}`
  return Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}`
}

/** 지금부터 몇 시간 전(정수, 버림) */
export function hoursSince(iso: string | null | undefined, now: string): number {
  if (!iso) return 0
  return Math.max(0, Math.floor((new Date(now).getTime() - new Date(iso).getTime()) / 3_600_000))
}

/** ① ② … (20까지) */
export const circled = (n: number) => (n >= 1 && n <= 20 ? String.fromCharCode(0x2460 + n - 1) : String(n))

/** 코드 → '한글(코드)'. 코드와 한글을 같이 적고(희성님 12/25 23:55), 모르는 값도 코드만 보이지 않게 */
export const wordOf = (map: Record<string, string>, code: string | null | undefined): string =>
  code ? `${map[code] ?? '이름 없는 값'}(${code})` : '—'

/** 폰이 보낸 판 번호 'n3' · 'w41.b3' → '3판(n3)' · '41판(w41.b3)' */
export const verWord = (raw: string | null | undefined): string => {
  if (!raw) return '—'
  const m = /^[nw](\d+)(?:\.b\d+)?$/.exec(raw)
  return m ? `${m[1]}판(${raw})` : raw
}

/** 목록에 코드 칸과 한글 칸을 따로 둘 때: '정기 점검(tick)' → '정기 점검' */
export const nameOf = (word: string | null | undefined, code: string | null | undefined): string => {
  if (!word) return '—'
  if (!code) return word
  if (word.endsWith(` · ${code})`)) return `${word.slice(0, -(code.length + 4))})`
  return word.endsWith(`(${code})`) ? word.slice(0, -(code.length + 2)) : word
}
