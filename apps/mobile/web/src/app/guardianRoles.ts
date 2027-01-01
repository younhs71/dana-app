import type { Row } from '../bridge/core'
import { newId, type Store } from '../data/store'
import { writeLine } from '../data/recordLines'

/**
 * 보호자 역할 용어 3개(방 구조 · 보호자 역할 설계 v4.0 2장, 희성님 12/19 확정).
 * - 보기: 늘 켜짐.
 * - 대신 적기: 켬 = care_link.permission 'manage', 끔 = 'view'(값은 그대로, 이름만 바뀜).
 * - 알림 받기: 약을 안 먹었을 때만(기본, alert_pref no_record 30분) · 매번(on_time + no_record, 환자와 같게) · 안 받음(둘 다 끔).
 * - 알림 방식: 푸시(기본) · 알람(전체 화면 · 울림). 서버에만 둔다(/v1/people/{id}/alert-style) — 알람으로 울리는 것은 새 APK.
 */
export type AlertLevel = 'every' | 'missed' | 'off'
export type AlertStyle = 'push' | 'alarm'

export const LEVELS: { value: AlertLevel; label: string }[] = [
  { value: 'every', label: '약 시간마다' },
  { value: 'missed', label: '약을 안 먹었을 때만' },
  { value: 'off', label: '안 받음' },
]
export const LEVEL_LABEL: Record<AlertLevel, string> = {
  every: '약 시간마다',
  missed: '약을 안 먹었을 때만',
  off: '안 받음',
}
export const STYLE_LABEL: Record<AlertStyle, string> = { push: '소리 알림', alarm: '알람' }

const on = (r: Row | undefined) => Boolean(r && !r.deleted_at && r.enabled !== false && r.enabled !== 0)

/** 한 보호자 · 한 사람의 알림 줄들 → 알림 받기 수준 */
export function alertLevel(prefs: Row[]): AlertLevel {
  if (on(prefs.find((p) => p.kind === 'on_time'))) return 'every'
  if (on(prefs.find((p) => p.kind === 'no_record'))) return 'missed'
  return 'off'
}

/** 알림 받기 수준을 고르면 on_time · no_record 줄을 맞춘다(줄은 서버가 만든다 — 없으면 이 폰 사본에만 새로) */
export async function setAlertLevel(
  store: Store,
  prefs: Row[],
  who: { person: string; receiver: string },
  v: AlertLevel,
  /** 바꾼 사람(이 폰 주인). 있으면 대화방 기록 줄 '엄마 알림: 약을 안 먹었을 때만 → 매번'(명세 v4.28 #12, 환자와 그 보호자만) */
  me?: string | null,
) {
  const before = prefs.length ? alertLevel(prefs) : null
  const want: Record<string, boolean> = { on_time: v === 'every', no_record: v !== 'off' }
  for (const kind of ['on_time', 'no_record']) {
    const row = prefs.find((p) => p.kind === kind && !p.deleted_at)
    if (row ? on(row) === want[kind] : !want[kind]) continue
    await store.write(
      'alert_pref',
      row
        ? { id: row.id, enabled: want[kind] }
        : { id: newId(), person_id: who.person, receiver_id: who.receiver, kind, enabled: want[kind] },
    )
  }
  if (!me || !before || before === v) return
  const link = (await store.select('care_link', { person_id: who.person, guardian_id: who.receiver })).find(
    (l) => !l.deleted_at,
  )
  const call = String(link?.guardian_name ?? '') || '보호자'
  await writeLine(store, {
    person: who.person,
    me,
    kind: 'role',
    target: who.receiver,
    vals: { what: `${call} 알림`, before: LEVEL_LABEL[before], after: LEVEL_LABEL[v] },
  })
}

export const writeLabel = (permission: unknown) => (permission === 'manage' ? '대신 적기 켬' : '대신 적기 끔')

/**
 * '대신 적기' 켬/끔을 바꿀 수 있나(설계 v4.0 2.2): 환자 본인. 환자가 스스로 폰을 쓰지 않으면(아이 폰 · 가상 환자)
 * 대신 적기가 켜진 보호자. 서버도 같은 기준(erase.can_set_write)
 */
export function canSetWrite(subject: Row | undefined, me: string | null, links: Row[]): boolean {
  if (!subject || !me) return false
  if (subject.id === me) return true
  if (subject.phone_kind === 'own') return false
  return links.some(
    (l) => l.person_id === subject.id && l.guardian_id === me && l.permission === 'manage' && !l.deleted_at,
  )
}

const STYLE_KEY = 'dana.alertStyle'

/** 알림 방식은 서버에만 있다 — 이 폰에 마지막으로 본 값을 두어 서버에 닿지 않아도 보이게 */
export function cachedStyle(person: string): AlertStyle {
  try {
    const v = (JSON.parse(localStorage.getItem(STYLE_KEY) ?? '{}') as Record<string, AlertStyle>)[person]
    return v === 'alarm' ? 'alarm' : 'push'
  } catch {
    return 'push'
  }
}

export function cacheStyle(person: string, style: AlertStyle) {
  try {
    const all = JSON.parse(localStorage.getItem(STYLE_KEY) ?? '{}') as Record<string, AlertStyle>
    localStorage.setItem(STYLE_KEY, JSON.stringify({ ...all, [person]: style }))
  } catch {
    // 저장이 안 되면 지금 화면에만
  }
}
