import { nowDate } from './clock'

/** 시각·날짜 말(B5 2.3): 목록은 '19:00', 문장은 '저녁 7시' */
export function hhmm(iso: string | null | undefined): string {
  if (!iso) return ''
  const t = iso.includes('T') ? iso.split('T')[1] : iso
  if (iso.endsWith('Z')) {
    const d = new Date(iso)
    return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
  }
  const [h, m] = t.split(':')
  return `${Number(h)}:${m}`
}

export function spoken(time: string): string {
  const [h, m] = time.split(':').map(Number)
  const part = h < 5 ? '새벽' : h < 12 ? '아침' : h < 18 ? '낮' : '저녁'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${part} ${h12}시${m ? ` ${m}분` : ''}`
}

export function monthDay(date: string): string {
  const [, m, d] = date.split('-').map(Number)
  return `${m}월 ${d}일`
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** 'YYYY-MM-DDTHH:MM:SS'(그 사람 시간) → Date */
export function localToDate(local: string): Date {
  return local.endsWith('Z') ? new Date(local) : new Date(local)
}

/** 사람이 읽는 시각(F10): 0:02 → '밤 12:02', 13:30 → '오후 1:30' */
export function sayTime(iso: string | null | undefined): string {
  const t = hhmm(iso)
  if (!t) return ''
  const [hs, m] = t.split(':')
  const h = Number(hs)
  const h12 = h % 12 === 0 ? 12 : h % 12
  const part =
    h === 0 ? '밤' : h < 6 ? '새벽' : h < 12 ? '오전' : h === 12 ? '낮' : h < 18 ? '오후' : h < 21 ? '저녁' : '밤'
  return `${part} ${h12}:${m}`
}

/**
 * 저장된 때(UTC ISO)를 이 폰의 날짜(YYYY-MM-DD)로(D-031). 날짜만 있는 값('2026-12-06')은 그대로.
 * slice(0, 10)으로 자르면 새벽(한국 0~9시)에 하루 전 날짜가 된다
 */
export function localDay(at: unknown): string {
  const v = String(at ?? '')
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v
  const t = Date.parse(v)
  if (Number.isNaN(t)) return v.slice(0, 10)
  const d = new Date(t)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/**
 * D-034: 아직 오지 않은 회차(답이 없거나 미뤘고, 예정·미룬 시각이 지금보다 뒤). 이런 회차는
 * '기록 없음'이나 추이 분모에 넣지 않고 '오늘 남음'으로 따로 센다.
 */
export function notYet(
  d: { status?: unknown; plannedAt?: string; planned_at?: unknown; movedAt?: string | null; moved_at?: unknown },
  nowMs: number,
): boolean {
  const st = d.status ?? null
  if (st !== null && st !== 'postponed') return false
  const moved = d.movedAt ?? (d.moved_at as string | null | undefined)
  const at =
    st === 'postponed' && moved
      ? Date.parse(String(moved))
      : d.plannedAt
        ? localToDate(d.plannedAt).getTime()
        : Date.parse(String(d.planned_at ?? ''))
  return Number.isFinite(at) && at > nowMs
}

/**
 * D-1226-51: 고른 시각까지 남은 분. 올림 — '지금'에는 초가 남아 있어 반올림하면 1분 이르게 저장되고, 옮길 때마다 밀렸다.
 * 저장되는 시각(지금 + 이 분)은 고른 그 분 안이 된다
 */
export function minutesUntil(targetMs: number, nowAt: number): number {
  return Math.ceil((targetMs - nowAt) / 60_000)
}

/** D-058: 시작 전 일정 이름표 — 내일이면 '내일부터', 아니면 'n월 n일부터' */
export function fromLabel(day: string, today: string): string {
  return day === addDays(today, 1) ? '내일부터' : `${monthDay(day)}부터`
}

/** D-085: 3단계 척도 말(아이 c_ · 어르신 e_) */
export const WORD3: Record<string, string> = {
  c_little: '조금',
  c_much: '많이',
  c_very: '아주 많이',
  e_little: '조금',
  e_quite: '꽤',
  e_much: '많이',
}

/** D-086: 고른 말이 3단계 척도(아이 · 어르신)인지 */
export const isWord3 = (w: unknown): boolean => typeof w === 'string' && w in WORD3

/** 어른 5단계 말(VDS, 희성님 12/25). 칸에는 숫자와 말, 기록에는 '심함 3/5' */
export const WORD5 = ['약함', '중간', '심함', '매우 심함', '극심']

export const scored = (n: number) => `${WORD5[n - 1] ? `${WORD5[n - 1]} ` : ''}${n}/5`

/**
 * 아픈 곳 세기 말: 성인 '심함 3/5', 아이 · 어르신 3단계는 말('많이', D-090), 세기 없이 적은 것은 '세기 모름'(검수 t1808 ①)
 */
export function sev(r: Record<string, unknown>): string {
  if (r.severity === null || r.severity === undefined) return '세기 모름'
  if (isWord3(r.severity_word)) return WORD3[String(r.severity_word)]
  return scored(Number(r.severity))
}

/** '오늘 8:41' · '어제 21:10' · '12월 23일 21:10' — 서버와 마지막으로 맞춘 때처럼 날짜가 함께 필요한 시각 */
export function dayTime(at: string | null | undefined, now: Date = nowDate()): string {
  if (!at) return ''
  const day = localDay(at)
  const today = localDay(now.toISOString())
  const label = day === today ? '오늘' : day === addDays(today, -1) ? '어제' : monthDay(day)
  return `${label} ${hhmm(new Date(at).toISOString())}`
}

/** '오늘 오후 8:00' — 옮기기 화면(O03v 다음 약 알림 · O00q)처럼 때를 말로 읽는 자리 */
export function daySpoken(at: string, now: Date = nowDate()): string {
  const day = localDay(at)
  const label = day === addDays(todayIso(now), 1) ? '내일' : dayWord(day, now)
  const h = new Date(at).getHours()
  return `${label} ${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${hhmm(new Date(at).toISOString()).split(':')[1]}`
}

/** 날짜(YYYY-MM-DD) → '오늘' · '어제' · '12월 3일' */
export function dayWord(day: string, now: Date = nowDate()): string {
  const today = localDay(now.toISOString())
  return day === today ? '오늘' : day === addDays(today, -1) ? '어제' : monthDay(day)
}

/** 오늘 날짜(이 폰의 시각대) */
export function todayIso(now = nowDate()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

/** 목록 오른쪽 시각: 오늘 '8:41' · '어제' · 그 전 '12/29' */
export function shortWhen(at: string | null | undefined, today: string): string {
  const day = localDay(at)
  if (!at || !day) return ''
  if (day === today) return hhmm(new Date(at).toISOString())
  if (day === addDays(today, -1)) return '어제'
  return `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`
}
