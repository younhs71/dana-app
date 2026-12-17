/**
 * 시각 고르기 시트(TP1~TP1c, 화면명세 v4.10 2.3a · 와이어프레임 B4 v4.7)의 계산.
 * 값은 언제나 'HH:MM'(24시간) — 저장 형식 그대로(서버 · DB 변경 없음).
 */

/** 'HH:MM' → 하루 안 분(0~1439) */
export function toMin(t: string): number {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

/** 하루 안 분 → 'HH:MM'(앞뒤로 넘치면 하루를 돈다) */
export function fromMin(x: number): string {
  const v = ((Math.round(x) % 1440) + 1440) % 1440
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`
}

/** 앱 표기(G-C2): '오전 7:30' · 정오는 '오후 12:00' · 자정은 '오전 12:00' */
export function ampmLabel(t: string): string {
  const [h, m] = t.split(':').map(Number)
  return `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')}`
}

/** 지금 고른 시각에서 옮기기(−30 · −10 · +10 · +30분) */
export function shiftTime(t: string, min: number): string {
  return fromMin(toMin(t) + min)
}

/**
 * 숫자로 적기(2.3a ③): 4자리 = 24시간(0830 → 08:30 · 2030 → 20:30), 3자리 = 시 한 자리(830)이고
 * 오전/오후는 지금 휠에 골라진 쪽(pm). 분이 5분 단위가 아니어도(0833) 그대로.
 * 아직 덜 적었으면 null, 시 0~23 · 분 00~59 밖이면 'bad'.
 */
export function readTyped(digits: string, pm: boolean): string | null | 'bad' {
  if (!/^\d*$/.test(digits)) return 'bad'
  if (digits.length < 3) return null
  if (digits.length > 4) return 'bad'
  let h = Number(digits.slice(0, digits.length - 2))
  const m = Number(digits.slice(-2))
  if (m > 59 || h > 23) return 'bad'
  if (digits.length === 3 && pm && h < 12) h += 12
  return fromMin(h * 60 + m)
}

/** 휠 세 줄의 값: 오전/오후 · 시(1~12) · 분(5분 칸, 5분 단위가 아니면 가장 가까운 칸) */
export function wheelOf(t: string): { pm: boolean; h12: number; m5: number } {
  const [h, m] = t.split(':').map(Number)
  const near = Math.round(m / 5) * 5
  return { pm: h >= 12, h12: h % 12 === 0 ? 12 : h % 12, m5: near === 60 ? 55 : near }
}

/** 휠에서 한 줄을 바꾼 값. 분 줄을 건드리면 5분 칸으로 맞춘다 */
export function fromWheel(w: { pm: boolean; h12: number; m: number }): string {
  const h = (w.h12 % 12) + (w.pm ? 12 : 0)
  return fromMin(h * 60 + w.m)
}

/** TP1c: 지금(max)보다 뒤 시각인지. max가 없으면 늘 고를 수 있다 */
export function later(t: string, max?: string | null): boolean {
  return Boolean(max) && toMin(t) > toMin(max!)
}

/**
 * 자주 쓰는 시각 칩 목록(2.3a ①): 부른 화면의 시각들 + 모자라면 기본 시각으로 채워 n칸, 시각순.
 * 같은 시각은 한 번만. 지금 값(cur)이 목록에 없으면 넣는다.
 */
export function presetList(base: string[], cur?: string | null, n = 6): string[] {
  const PAD = ['08:00', '12:00', '07:00', '19:00', '21:00', '09:00', '13:00', '18:00']
  const ok = (t: string | null | undefined): t is string => Boolean(t && /^\d{2}:\d{2}$/.test(t))
  const out: string[] = []
  for (const t of [cur, ...base, ...PAD]) if (ok(t) && !out.includes(t) && out.length < n) out.push(t)
  return out.sort((a, b) => toMin(a) - toMin(b))
}
