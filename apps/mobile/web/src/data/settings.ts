import { useSyncExternalStore } from 'react'

/**
 * 설정 키(아키텍처 P-6, 데이터 사전 v4.20 '설정 키 레지스트리', 명세 v4.29 2.8, 희성님 12/20).
 * 운영 정책 값(유효 기간 · 횟수 · 한도 · 선택지)은 서버가 GET /v1/app/version의 `settings`로 내려 준다.
 * 앱은 받은 값을 폰에 저장해 두고 쓴다: 받은 값 → 마지막에 받은 값 → 아래 기본값(= 지금까지 박혀 있던 값).
 * 그래서 못 받아도 화면 · 문구는 지금과 같다.
 *
 * 범위(최소 · 최대)는 서버 레지스트리(apps/server/dana/knobs.py) 한 곳에만 있다 — 서버가 범위 밖 값을 기본값으로
 * 돌려 보내므로 앱은 모양(양의 정수 · 정수 목록)만 본다. 기본값이 서버와 같은지는 서버 시험(test_settings_s0)이 본다.
 * S4 키는 폰 Kotlin(Knobs.kt)도 같은 값을 읽는다.
 */
export const SETTING_DEFAULTS = {
  // S1
  invite_link_days: 7,
  invite_code_minutes: 10,
  code_tries: 5,
  transfer_hours: 1,
  family_transfer_minutes: 10,
  late_notice_min: 30,
  // S2
  erase_days: 30,
  push_ttl_min: 60,
  support_keep_days: 365,
  banner_hide_days: 7,
  app_notice_hide_days: 3,
  notice_line_days: 14,
  consent_defer_days: 7,
  drug_dict_refresh_days: 7,
  support_body_max: 1000,
  support_photo_max: 3,
  support_photo_mb: 2,
  support_file_max: 5,
  support_doc_mb: 5,
  support_files_mb: 10,
  support_join_minutes: 10,
  tested_android_min: 14,
  tested_android_max: 17,
  symptom_photo_max: 3,
  symptom_video_seconds: 60,
  family_phone_max: 3,
  med_days_check_over: 90,
  // S3
  snooze_choices: [10, 20, 30, 60],
  on_time_window_min: 40,
  alert_lookback_hours: 6,
  risk_adult_from: 4,
  // 어르신 화면(MVP2, 데이터 사전 v4.38)
  elder_from_age: 75,
  elder_recheck_choices: [30, 60],
  invite_unopened_days: 2,
  late_record_hours: 2,
  early_record_hours: 1,
  // IDN(Google 가입 · 가족 연결, 데이터 사전 v4.23). 화면이 쓰는 것은 IDN-3 · 4
  account_nudge_days: 7,
  family_requires_account: 0,
  account_invite_daily: 5,
  handover_retry_days: 7,
  reauth_minutes: 5,
  // S4(폰 알람 · 진료와 약 끝 알림 · 폰 기록 보관)
  late_window_min: 30,
  later_minutes: 10,
  pre_mins_choices: [5, 10, 15, 30],
  again_mins_choices: [15, 30, 60],
  evening_hour: 20,
  care_horizon_days: 8,
  med_end_days_before: 3,
  phone_keep_days: 90,
  // 앱/프로필 초기화(데이터 사전 v4.32): 오래 안 쓴 기록 지우기. 지우는 일은 서버만 하고 앱은 동의 문구에만 쓴다
  idle_days: 365,
  idle_notice_days: 30,
  // 아픈 곳 고르기(명세 v4.110): 처음 목록 · 대화방에서 권하기
  place_from_disease_max: 2,
  place_from_drug_max: 2,
  place_ask_days: 7,
  place_ask_times_min: 2,
  place_ask_show_max: 3,
  place_ask_again_days: 7,
  place_ask_again_max: 1,
  place_new_med_max: 2,
} as const

type Defaults = typeof SETTING_DEFAULTS
export type SettingKey = keyof Defaults
type ListKey = { [K in SettingKey]: Defaults[K] extends readonly number[] ? K : never }[SettingKey]
type NumKey = Exclude<SettingKey, ListKey>
export type SettingValue<K extends SettingKey> = K extends ListKey ? readonly number[] : number
export type Settings = { [K in SettingKey]: SettingValue<K> }

/** 문구 자리표시자 → 설정 키(데이터 사전 v4.20 '문구 자리표시자' 칸) */
export const PLACEHOLDERS: Record<string, NumKey> = {
  invite_days: 'invite_link_days',
  code_minutes: 'invite_code_minutes',
  code_tries: 'code_tries',
  invite_daily: 'account_invite_daily',
  transfer_hours: 'transfer_hours',
  family_minutes: 'family_transfer_minutes',
  late_min: 'late_notice_min',
  erase_days: 'erase_days',
  push_min: 'push_ttl_min',
  support_days: 'support_keep_days',
  hide_days: 'banner_hide_days',
  defer_days: 'consent_defer_days',
  body_max: 'support_body_max',
  photo_max: 'support_photo_max',
  photo_mb: 'support_photo_mb',
  file_max: 'support_file_max',
  doc_mb: 'support_doc_mb',
  files_mb: 'support_files_mb',
  sym_photo_max: 'symptom_photo_max',
  video_sec: 'symptom_video_seconds',
  phone_max: 'family_phone_max',
  days_over: 'med_days_check_over',
  late_hours: 'late_record_hours',
  early_hours: 'early_record_hours',
  end_days: 'med_end_days_before',
  idle_days: 'idle_days',
  idle_notice: 'idle_notice_days',
}

const SAVED = 'dana.settings'

function isList(k: SettingKey): k is ListKey {
  return Array.isArray(SETTING_DEFAULTS[k])
}

/** 받은(또는 저장해 둔) 덩어리에서 모양이 맞는 아는 키만 고른다. 모르는 키(새 서버) · 틀린 모양은 버림 */
export function pickSettings(raw: unknown): Partial<Settings> {
  const out: Record<string, number | readonly number[]> = {}
  if (!raw || typeof raw !== 'object') return out as Partial<Settings>
  const src = raw as Record<string, unknown>
  for (const k of Object.keys(SETTING_DEFAULTS) as SettingKey[]) {
    const v = src[k]
    if (isList(k)) {
      if (Array.isArray(v) && v.length > 0 && v.every((x) => Number.isInteger(x) && x >= 0)) out[k] = [...v]
    } else if (Number.isInteger(v) && (v as number) >= 0) out[k] = v as number
  }
  return out as Partial<Settings>
}

function load(): Settings {
  let saved: Partial<Settings> = {}
  try {
    saved = pickSettings(JSON.parse(localStorage.getItem(SAVED) ?? 'null'))
  } catch {
    /* 처음 · 망가짐 → 기본값 */
  }
  return { ...(SETTING_DEFAULTS as Settings), ...saved }
}

let now: Settings | null = null
const listeners = new Set<() => void>()

function current(): Settings {
  if (!now) now = load()
  return now
}

/**
 * 앱 판 확인 응답의 settings를 받아 둔다. 없거나(옛 서버 · 실패) 빈 덩어리면 아무것도 바꾸지 않는다(마지막 값 유지).
 * 받은 덩어리에 없는 키는 기본값으로 돌아간다(서버가 그 키를 뺐다 = 코드 값으로).
 */
export function noteSettings(raw: unknown): void {
  const got = pickSettings(raw)
  if (Object.keys(got).length === 0) return
  const next: Settings = { ...(SETTING_DEFAULTS as Settings), ...got }
  const before = current()
  try {
    localStorage.setItem(SAVED, JSON.stringify(got))
  } catch {
    /* 자리가 없으면 이번 실행에만 */
  }
  if (JSON.stringify(before) === JSON.stringify(next)) return
  now = next
  listeners.forEach((f) => f())
}

/** 지금 값(화면 밖 코드용) */
export function setting<K extends SettingKey>(k: K): SettingValue<K> {
  return current()[k]
}

/** 지금 값(화면용) — 앱 판 확인으로 값이 바뀌면 다시 그린다 */
export function useSetting<K extends SettingKey>(k: K): SettingValue<K> {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    () => current()[k],
  )
}

/**
 * 문구 채우기: '초대 링크는 {invite_days}일 안에' → '초대 링크는 7일 안에'.
 * 자리표시자는 PLACEHOLDERS의 설정 값으로, 그 밖의 이름은 extra로 채운다. 모르는 자리표시자는 그대로 둔다
 * (빈칸보다 눈에 띄어 시험에서 잡히게).
 */
export function fillText(template: string, extra: Record<string, string | number> = {}): string {
  return template.replace(/\{([a-z_]+)\}/g, (all, name: string) => {
    if (name in extra) return String(extra[name])
    if (name === 'idle_span') {
      // 동의 문구 '1년 동안 쓰지 않으면'(서버 knobs.fill과 같은 규칙)
      const days = current().idle_days
      return days % 365 === 0 ? `${days / 365}년` : `${days}일`
    }
    const key = PLACEHOLDERS[name]
    return key ? String(current()[key]) : all
  })
}

/**
 * 문구 채우기(화면용): 앱 판 확인으로 값이 바뀌면 다시 그린다. 화면 안에서 `const fill = useFill()` 뒤 `fill('코드는 {code_minutes}분')`.
 */
export function useFill(): (template: string, extra?: Record<string, string | number>) => string {
  useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    () => current(),
  )
  return fillText
}

/** 시험용: 저장해 둔 값을 지우고 기본값으로 */
export function resetSettings(): void {
  try {
    localStorage.removeItem(SAVED)
  } catch {
    /* 없음 */
  }
  now = null
  listeners.forEach((f) => f())
}

/** 미루기 '처음 고름'(데이터 사전 v4.20 `{snooze_default}`) */
const SNOOZE_FIRST = 30

/**
 * 미루기 선택지(snooze_choices)에서 처음 골라 둘 값: 30분이 있으면 30, 없으면 30에 가장 가까운 것(같으면 작은 것).
 * 서버 knobs.snooze_default와 같은 규칙.
 */
export function snoozeDefault(items: readonly number[] = setting('snooze_choices')): number {
  if (items.length === 0) return SNOOZE_FIRST
  return [...items].sort((a, b) => Math.abs(a - SNOOZE_FIRST) - Math.abs(b - SNOOZE_FIRST) || a - b)[0]
}

/** 분 → '10분' · '1시간' · '1시간 30분'(미루기 칩 이름) */
export function minutesLabel(m: number): string {
  if (m < 60) return `${m}분`
  const h = Math.floor(m / 60)
  return m % 60 === 0 ? `${h}시간` : `${h}시간 ${m % 60}분`
}

/** 약 시각 몇 시간 전부터 답 · 물음을 여는지(early_record_hours, 기본 1시간)를 밀리초로 */
export function earlyMs(): number {
  return setting('early_record_hours') * 3_600_000
}
