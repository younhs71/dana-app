import { hhmm } from '../app/time'
import type { Row } from '../bridge/core'
import type { Store } from './store'
import { newId, todayIso } from './store'
import { nowDate } from '../app/clock'

/** 몸 상태(S4)·물·잠(C5) 기록: health_log. value는 E 열(서버에서 암호화) */
export type HealthKind = 'body' | 'water' | 'sleep'

export const BODY_WORDS: Record<string, string> = { good: '좋았어요', soso: '그저 그래요', bad: '안 좋았어요' }

export function healthLine(kind: HealthKind, value: string): string {
  if (kind === 'body') return `오늘 몸 · ${BODY_WORDS[value] ?? value}`
  if (kind === 'water') return `물 ${value}잔`
  const min = Number(value)
  const h = Math.floor(min / 60)
  const m = min % 60
  return `잠 ${h}시간${m ? ` ${m}분` : ''}`
}

const HEALTH_LINE = /^(물 \d+잔|잠 \d+시간( \d+분)?|오늘 몸 · .+)$/

/**
 * 대화방의 물 · 잠 · 몸 상태 줄이면 화면에 보일 글 '물 1잔 등록 · 7:20'(D-1226-36, 희성님 12/27), 아니면 null.
 * 저장한 글(body)은 그대로 두고 그릴 때 적은 시각을 붙인다 → 이미 저장된 줄도 같은 모양(데이터 변경 없음)
 */
export function healthNote(m: Row): string | null {
  if (m.kind !== 'recorded_line' || m.subject_key) return null
  const body = String(m.body ?? '')
  return HEALTH_LINE.test(body) ? `${body} 등록 · ${hhmm(String(m.created_at ?? ''))}` : null
}

/** 한 줄 적기. 같은 날 물은 잔 수를 더한 새 값으로 고친다(줄 하나) */
export async function logHealth(
  store: Store,
  opts: { person: string; me: string; kind: HealthKind; value: string; via?: 'self' | 'guardian' | 'child_phone' },
  now = nowDate(),
): Promise<string> {
  const day = todayIso(now)
  const via = opts.via ?? (opts.person === opts.me ? 'self' : 'guardian')
  const same = (await store.select('health_log', { person_id: opts.person, local_date: day, kind: opts.kind }))[0]
  // 몸·물·잠은 하루 한 줄: 다시 적으면 고침(물은 더하기)
  let value = opts.value
  if (same && opts.kind === 'water') value = String(Number(same.value ?? 0) + Number(opts.value))
  return store.write('health_log', {
    id: same ? String(same.id) : newId(),
    person_id: opts.person,
    kind: opts.kind,
    local_date: day,
    at: now.toISOString(),
    value,
    entered_by: opts.me,
    entered_via: via,
  })
}

/** 하루 기록 줄(지난 기록 R1·진료 한 장) */
export function healthOfDay(rows: Row[], day: string): string[] {
  const order: HealthKind[] = ['body', 'water', 'sleep']
  return rows
    .filter((r) => r.local_date === day && !r.deleted_at)
    .sort((a, b) => order.indexOf(a.kind as HealthKind) - order.indexOf(b.kind as HealthKind))
    .map((r) => healthLine(r.kind as HealthKind, String(r.value)))
}
