/**
 * 시각 고르기 시트(TP1 · TP1c, 화면명세 v4.11 2.3a · 와이어프레임 B4 v4.8)의 계산.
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

/** 이미 적힌 글 속의 '18:51'을 '오후 6:51'로(어르신 방의 기록 줄). '오후 6:51'로 적힌 것은 그대로 */
export const ampmIn = (text: string): string =>
  text.replace(/(오[전후]\s)?\b(\d{1,2}:\d{2})\b/g, (all, part, t) => (part ? all : ampmLabel(t)))

/** 지금 고른 시각에서 옮기기(−1시간 · −30분 · +30분 · +1시간) */
export function shiftTime(t: string, min: number): string {
  return fromMin(toMin(t) + min)
}

/** 휠 세 줄의 값: 오전/오후 · 시(1~12) · 분(5분 칸, 저장된 값이 5분 단위가 아니면 가장 가까운 칸) */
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

/**
 * R-1220-04: 시 휠에서 11시 ↔ 12시 경계를 넘으면 오전/오후도 같이 바뀐다(폰 시계처럼).
 * '오전'인 채로 11시 → 12시로 돌리면 낮 12시(오후 12:00)가 되고, 12시 → 11시로 되돌리면 다시 오전.
 * 짧은 쪽으로 돌았다고 보고(휠은 둥글게 이어짐) 경계를 지났는지만 본다.
 */
export function hourPm(pm: boolean, from: number, to: number): boolean {
  const a = from % 12 // 12시 = 0
  const b = to % 12
  const fwd = (b - a + 12) % 12
  if (fwd === 0) return pm
  const crossed = fwd <= 6 ? a + fwd >= 12 : a - (12 - fwd) < 0
  return crossed ? !pm : pm
}

/** TP1c: 지금(max)보다 뒤 시각인지. max가 없으면 늘 고를 수 있다 */
export function later(t: string, max?: string | null): boolean {
  return Boolean(max) && toMin(t) > toMin(max!)
}

/**
 * 시트를 열 때의 값(명세 v4.11 2.3a): 5분 단위가 아닌 값(8:33)은 가장 가까운 5분 칸에서 시작하고,
 * TP1c(max)면 지금을 넘지 않게 내림. 새로 정한 시각은 늘 5분 단위가 된다. 값이 없으면 오전 8:00
 */
export function start5(t: string | null | undefined, max?: string | null): string {
  const v = t && /^\d{1,2}:\d{2}/.test(t) ? toMin(t.slice(0, 5)) : 8 * 60
  let x = Math.round(v / 5) * 5
  if (max && x > toMin(max)) x = Math.floor(toMin(max) / 5) * 5
  return fromMin(x)
}
