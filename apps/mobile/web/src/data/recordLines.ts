import type { Row } from '../bridge/core'
import { hhmm } from '../app/time'
import { josa } from '../app/josa'
import { nowDate } from '../app/clock'
import { newId } from './store'

/**
 * 대화방 기록 줄(화면명세 v4.29 'v4.28 변경' 2·3절 · 와이어프레임 B4 v4.24 C2 · 안 문서 다나_대화창_기록줄_안_v4.0).
 * 사용자가 입력한 건강·약·일정·가족 연결을 대화창 가운데 알약 줄 하나(누가 · 무엇 · 시각)로 남긴다.
 *
 * 저장: chat_message.kind = 'recorded_line'(있는 값) + subject_key = 'line:{종류}'(역할 줄은 'line:role:{보호자 id}').
 * 폰 스키마 · 서버 표는 바꾸지 않는다(실사용 중 — 폰 사본 비우기 없음). body = 문구 틀에 값을 넣은 글.
 * 누가: 본인이 적으면 생략, 다른 사람이 적으면 화면이 '엄마가 대신 적음'을 붙인다(이름이 바뀌어도 맞게 — 그리는 때 계산).
 * 지운 것은 줄을 지우지 않고 '고침/삭제' 줄을 더한다.
 *
 * 줄 종류 표(P-6 하드코딩 금지): 한글 이름 · 켜짐 · 보호자 폰 노출 · 문구 틀을 이 한 곳에 둔다.
 * 같은 값이 관리자 ⑪ 코드 · 설정값 그룹 'chat_message.line_kind'(서버 code_meta.LINE_KINDS)에 메타로 보인다.
 * 앱이 서버 값을 읽는 전환(S0) 전까지 앱은 이 기본값을 쓴다 — applyLineOverrides가 그 받는 자리.
 */
export type LineKind =
  | 'dose_fix'
  | 'prn'
  | 'no_pain'
  | 'med_add'
  | 'med_edit'
  | 'med_stop'
  | 'med_pause'
  | 'med_resume'
  | 'life_time'
  | 'visit'
  | 'link_on'
  | 'link_off'
  | 'role'
  | 'alarm_set'
  | 'past_fix'
  | 'place_set'

/** all = 환자 · 보호자 폰 모두 · pair = 환자와 그 보호자만 · self = 적은 사람만 */
export type LineAudience = 'all' | 'pair' | 'self'
export interface LineDef {
  name: string
  on: boolean
  audience: LineAudience
  /** {무엇} {이전} {이후} {시각} 칸. {누가}는 화면이 붙인다 */
  tpl: string
}

/** 명세 v4.28 2절 표의 #2~#13(#1 약 답 · #4 아픈 곳 · #15 메모는 기존 그대로, #14 표시 설정은 남기지 않음) */
const DEFAULTS: Record<LineKind, LineDef> = {
  dose_fix: { name: '먹은 시각 · 먹은 약 고침', on: true, audience: 'all', tpl: '{무엇} {이전} → {이후} 고침' },
  prn: { name: '필요할 때 약', on: true, audience: 'all', tpl: '{무엇} · {시각} 기록됨' },
  no_pain: { name: '아픈 곳 없음', on: true, audience: 'all', tpl: '오늘 아픈 곳 없음 · {시각} 기록됨' },
  med_add: { name: '약 등록', on: true, audience: 'all', tpl: '{무엇} 등록 · {시각}' },
  med_edit: { name: '약 수정', on: true, audience: 'all', tpl: '{무엇} {이전} → {이후} · {시각} 바뀜' },
  med_stop: { name: '약 중단', on: true, audience: 'all', tpl: '{무엇} {이후}부터 그만 먹어요' },
  med_pause: { name: '약 쉬기', on: true, audience: 'all', tpl: '{무엇} {이후}부터 쉬어요' },
  med_resume: { name: '약 다시 시작', on: true, audience: 'all', tpl: '{무엇} 다시 먹어요' },
  life_time: { name: '생활 시간', on: true, audience: 'all', tpl: '{무엇} {이전} → {이후} · 바뀜' },
  visit: { name: '진료 일정', on: true, audience: 'all', tpl: '{무엇} 진료 일정 {이후}' },
  link_on: { name: '보호자 연결', on: true, audience: 'all', tpl: '{무엇} 함께해요' },
  link_off: { name: '보호자 빠짐', on: true, audience: 'all', tpl: '{무엇} 연결이 끊겼어요' },
  role: { name: '보호자 역할 · 알림 바꿈', on: true, audience: 'pair', tpl: '{무엇}: {이전} → {이후}' },
  alarm_set: { name: '알림 방식', on: true, audience: 'self', tpl: '알림 방식: {이후}' },
  past_fix: { name: '홈에서 어제 것 고침', on: true, audience: 'all', tpl: '{무엇} · {시각} 기록됨' },
  place_set: { name: '자주 아픈 곳 등록', on: true, audience: 'all', tpl: '자주 아픈 곳 등록 · {무엇}' },
}

let defs: Record<LineKind, LineDef> = { ...DEFAULTS }
export const LINE_KINDS = Object.keys(DEFAULTS) as LineKind[]
export const lineDef = (k: LineKind): LineDef => defs[k]

/** S0(앱이 서버 설정을 읽는 전환) 때 서버 값으로 덮는 자리. 모르는 종류 · 빈 문구는 버린다 */
export function applyLineOverrides(rows: { code: string; on?: boolean; audience?: string; tpl?: string }[]): void {
  const next = { ...DEFAULTS }
  for (const r of rows) {
    if (!(r.code in next)) continue
    const k = r.code as LineKind
    const aud = r.audience === 'all' || r.audience === 'pair' || r.audience === 'self' ? r.audience : next[k].audience
    next[k] = {
      ...next[k],
      on: r.on ?? next[k].on,
      audience: aud,
      tpl: r.tpl && r.tpl.trim() ? r.tpl : next[k].tpl,
    }
  }
  defs = next
}

export type LineVals = { what?: string; before?: string; after?: string; at?: string }

/** 문구 틀에 값을 넣는다. 빈 칸 · 겹친 띄어쓰기 · {누가}는 지운다 */
export function lineText(kind: LineKind, v: LineVals): string {
  return defs[kind].tpl
    .replace(/\{무엇\}/g, v.what ?? '')
    .replace(/\{이전\}/g, v.before ?? '')
    .replace(/\{이후\}/g, v.after ?? '')
    .replace(/\{시각\}/g, v.at ?? '')
    .replace(/\{누가\}/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s·\s*$/, '')
    .trim()
}

/** '2026-12-27' → '12/27'(명세 B5 2.3 지난 기록 줄 날짜) */
export function shortDay(date: string): string {
  const [, m, d] = date.slice(0, 10).split('-').map(Number)
  return `${m}/${d}`
}

const PREFIX = 'line:'

/** 기록 줄이면 그 종류, 아니면 null(옛 기록 줄 · 아픈 곳 줄 · 대신 적어 닫힘은 null) */
export function lineKindOf(m: Row): LineKind | null {
  if (m.kind !== 'recorded_line') return null
  const key = String(m.subject_key ?? '')
  if (!key.startsWith(PREFIX)) return null
  const k = key.slice(PREFIX.length).split(':')[0]
  return k in DEFAULTS ? (k as LineKind) : null
}

/**
 * 이 폰에서 보여도 되는가(보호자 폰 노출). viewer = 이 폰 주인(app.me), person = 방 주인(환자).
 * pair: 환자 · 그 보호자 · 적은 사람만. self: 적은 사람만. 기록 줄이 아니면 늘 보임.
 */
export function lineVisible(m: Row, viewer: string | null | undefined, person: string | null | undefined): boolean {
  const k = lineKindOf(m)
  if (!k) return true
  const aud = defs[k].audience
  const writer = String(m.sender_id ?? '')
  if (aud === 'all') return true
  if (viewer && writer === viewer) return true
  if (aud === 'self') return false
  const target = String(m.subject_key ?? '').split(':')[2] ?? ''
  return Boolean(viewer) && (viewer === person || viewer === target)
}

/** 다른 사람이 적은 줄 뒤 ' · 엄마가 대신 적음'(본인이 적었거나 서버가 쓴 줄은 '') */
export function lineBy(m: Row, person: string | null | undefined, nameOf: (id: string) => string): string {
  const writer = String(m.sender_id ?? '')
  if (!writer || !person || writer === person || lineKindOf(m)?.startsWith('link_')) return ''
  // 가족이 자기 알림 받기를 바꾼 줄은 대신 적은 것이 아니다(D-1226-13)
  if (lineKindOf(m) === 'role' && String(m.subject_key).split(':')[2] === writer) return ''
  return byOther(writer, person, nameOf)
}

/** 적은 사람이 방 주인이 아니면 ' · 엄마가 대신 적음'(기록 줄 · 아픈 곳 줄 공통) */
export function byOther(writer: unknown, person: string | null | undefined, nameOf: (id: string) => string): string {
  const id = String(writer ?? '')
  if (!id || !person || id === person) return ''
  const n = nameOf(id)
  return n ? ` · ${josa(n, '가')} 대신 적음` : ''
}

type Writer = {
  select(table: string, where?: Record<string, unknown>): Promise<Row[]>
  write(table: string, row: Partial<Row>): Promise<unknown>
}

/**
 * 그 사람 방(여남이 방)에 기록 줄 하나. 꺼진 종류 · 방 없음 · 빈 글은 쓰지 않는다.
 * 저장(약 · 기록)이 먼저이고 줄은 덤 — 실패해도 저장을 되돌리거나 막지 않는다.
 */
export async function writeLine(
  store: Writer,
  o: {
    person: string | null | undefined
    me: string | null | undefined
    kind: LineKind
    vals: LineVals
    target?: string
  },
): Promise<void> {
  if (!o.person || !defs[o.kind].on) return
  try {
    const body = lineText(o.kind, { at: hhmm(nowDate().toISOString()), ...o.vals })
    if (!body) return
    const room = (await store.select('chat_room', { person_id: o.person, kind: 'yeonami' }))[0]
    if (!room) return
    await store.write('chat_message', {
      id: newId(),
      person_id: o.person,
      room_id: room.id,
      sender_kind: 'system',
      sender_id: o.me ?? null,
      kind: 'recorded_line',
      subject_key: `${PREFIX}${o.kind}${o.target ? `:${o.target}` : ''}`,
      body,
      quiet: true,
      created_at: nowDate().toISOString(),
    })
  } catch {
    // 줄은 덤(저장은 이미 끝남)
  }
}

/** 같은 때 여러 바뀜은 한 줄로(명세 v4.28 3절): '점심 12:30 → 13:00, 저녁 18:30 → 19:00 · 바뀜' */
export function joinChanges(list: { what: string; before: string; after: string }[]): LineVals | null {
  if (!list.length) return null
  const last = list[list.length - 1]
  const head = list
    .slice(0, -1)
    .map((c) => `${c.what} ${c.before} → ${c.after},`)
    .join(' ')
  return { what: `${head} ${last.what}`.trim(), before: last.before, after: last.after }
}
