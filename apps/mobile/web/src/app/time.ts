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
