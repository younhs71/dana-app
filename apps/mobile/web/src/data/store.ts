import { noteLost } from './lost'
import { dayOff } from './holidays'
import { DanaCore, type Dose, type Row } from '../bridge/core'
import { plan, type BusyRow, type PauseRow, type ScheduleRow, type Slot } from './planner'
import { nowDate } from '../app/clock'
import { localToDate } from '../app/time'
import { rememberMe } from '../app/myself'

/**
 * 화면이 기록을 읽고 쓰는 단 하나의 길(아키텍처 가-7: 화면은 서버를 기다리지 않는다).
 * - 앱 안: 네이티브 폰 DB(SQLCipher) — DanaCore 2판
 * - 시험·개발 브라우저: 메모리 저장소(같은 규칙)
 */
export interface Store {
  /** limit: 폰 DB는 기본 500줄. 쌓이는 표(대화·기록)는 '최근 N개'를 desc로 읽는다 */
  select(table: string, where?: Record<string, unknown>, orderBy?: string, limit?: number): Promise<Row[]>
  write(table: string, row: Partial<Row>, opts?: { delete?: boolean }): Promise<string>
  doses(date?: string, personId?: string): Promise<Dose[]>
  answer(
    occurrenceId: string,
    answer: 'taken' | 'not_taken' | 'later',
    opts?: { takenAt?: string; minutes?: number; personId?: string },
  ): Promise<void>
  sync(): Promise<boolean>
  /** battery: 배터리 제한에서 빠졌는지(새 APK만 알려 줌. 없으면 모름) */
  alarmStatus(): Promise<{ notifications: boolean; exactAlarm: boolean; battery?: boolean; fullScreen?: boolean }>
  requestPermission(kind: 'notifications' | 'exactAlarm' | 'battery' | 'fullScreen'): Promise<void>
}

/**
 * 설계 v4.1 R-08: 서버가 '동의 없음'으로 받지 않아 폰에 보관한 줄 수(마지막 받기 기준).
 * 가족과 나누기에 동의하면 폰이 다시 올린다. 화면은 한 줄 알림으로만 쓴다
 */
let heldRows = 0
export const syncHeld = () => heldRows
export function setHeld(n: number) {
  heldRows = n
}

export const nativeStore: Store = {
  async select(table, where, orderBy, limit) {
    return (await DanaCore.dbSelect({ table, where, orderBy, limit })).rows
  },
  async write(table, row, opts) {
    return (await DanaCore.dbWrite({ table, row, delete: opts?.delete })).id
  },
  async doses(date, personId) {
    // 네이티브는 답하지 않은 약의 status·movedAt을 빼고 보낸다 → 화면은 늘 null로 받는다
    const all = (await DanaCore.doses({ date, personId })).doses.map((d) => ({
      ...d,
      status: d.status ?? null,
      movedAt: d.movedAt ?? null,
    }))
    // D-062: 그만 먹은(보관한) 묶음의 답 없는 회차는 빼기(폰 계산이 묶음 상태를 보지 않는 경우 대비)
    const ended = new Set<string>()
    for (const b of new Set(all.filter((d) => d.status === null).map((d) => d.bundleId)))
      if ((await nativeStore.select('med_bundle', { id: b }, undefined, 1))[0]?.status === 'ended') ended.add(b)
    const live = all.filter((d) => d.status !== null || !ended.has(d.bundleId))
    return fromStart(live, (id) => nativeStore.select('dose_schedule', { id }, undefined, 1))
  },
  async answer(occurrenceId, answer, opts) {
    await DanaCore.doseAnswer({ occurrenceId, answer, ...opts })
  },
  async sync() {
    const r = await DanaCore.syncNow()
    setHeld(r.held ?? 0)
    noteLost(r.lost) // IDN-2: 기기 열쇠를 잃어 받기가 멈춘 폰
    // D-695-02: 이 기기의 사람(서버가 정한 '나')을 기억해 둔다(옛 네이티브는 보내지 않음)
    if (r.me) rememberMe(r.me)
    return r.ok
  },
  alarmStatus: () => DanaCore.alarmStatus(),
  requestPermission: (kind) => DanaCore.requestAlarmPermission({ kind }),
}

/**
 * I-030(희성님 결정 12/6 13:21): 약을 등록(일정을 만든)한 때보다 앞선 그날 회차는 묻지 않고 '기록 없음'에도 세지 않는다.
 * 이미 답한 회차는 그대로 둔다.
 */
export async function fromStart(doses: Dose[], schedule: (id: string) => Promise<Row[]>): Promise<Dose[]> {
  const made = new Map<string, number>()
  for (const id of new Set(doses.filter((d) => d.status === null).map((d) => d.scheduleId))) {
    const at = Date.parse(String((await schedule(id))[0]?.created_at ?? ''))
    if (Number.isFinite(at)) made.set(id, at)
  }
  return doses.filter((d) => {
    const at = made.get(d.scheduleId)
    return d.status !== null || at === undefined || localToDate(d.plannedAt).getTime() >= at
  })
}

export function newId(): string {
  return crypto.randomUUID()
}

export function todayIso(now = nowDate()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

/** 시험·브라우저용. 네이티브와 같은 규칙: 회차 계산, 4가지 결과, 누가(entered_by) */
export function memoryStore(
  meOf: string | (() => string),
  now: () => Date = () => nowDate(),
): Store & { tables: Map<string, Map<string, Row>> } {
  // 브라우저(캡처 ?demo)는 인트로에서 사람이 생긴 뒤의 id를 쓴다(답한 사람 = 이 폰 사람)
  const me0 = () => (typeof meOf === 'function' ? meOf() : meOf)
  const tables = new Map<string, Map<string, Row>>()
  const t = (name: string) => {
    if (!tables.has(name)) tables.set(name, new Map())
    return tables.get(name)!
  }
  const rows = (name: string) => [...t(name).values()].filter((r) => !r.deleted_at)
  const store = {
    tables,
    async select(table: string, where: Record<string, unknown> = {}, orderBy?: string, limit = 500) {
      const out = rows(table).filter((r) => Object.entries(where).every(([k, v]) => (r[k] ?? null) === v))
      if (orderBy) {
        const [col, dir] = orderBy.split(' ')
        out.sort((a, b) => String(a[col] ?? '').localeCompare(String(b[col] ?? '')) * (dir === 'desc' ? -1 : 1))
      }
      return out.slice(0, limit)
    },
    async write(table: string, row: Partial<Row>, opts?: { delete?: boolean }) {
      const id = row.id ?? newId()
      if (opts?.delete) {
        t(table).delete(id)
        return id
      }
      const cur = t(table).get(id)
      t(table).set(id, { version: 1, ...cur, ...row, id } as Row)
      return id
    },
    async doses(date = todayIso(now()), personId = me0()) {
      const schedules = (await store.select('dose_schedule', { person_id: personId })) as unknown as ScheduleRow[]
      const active = new Set(
        (await store.select('med_bundle', { person_id: personId, status: 'active' })).map((b) => b.id),
      )
      // 토·일·공휴일은 주말 시각(weekend_time)이 있으면 그것(MR1 · MN7 CR-13)
      const weekend = dayOff(date)
      const life = Object.fromEntries(
        (await store.select('life_time', { person_id: personId })).map((l) => [
          l.slot,
          weekend && l.weekend_time ? l.weekend_time : l.at_time,
        ]),
      ) as Partial<Record<Slot, string>>
      const busy = (await store.select('busy_window', { person_id: personId })) as unknown as BusyRow[]
      const pauses = (await store.select('med_pause', { person_id: personId })).filter(
        (p) => !p.deleted_at,
      ) as unknown as PauseRow[]
      const planned = plan(
        date,
        schedules.filter((s) => active.has(s.bundle_id)),
        life,
        busy,
        pauses,
      ).map((d) => {
        const occ = t('dose_occurrence').get(d.id)
        return {
          id: d.id,
          scheduleId: d.scheduleId,
          bundleId: d.bundleId,
          slot: d.slot,
          plannedAt: `${date}T${d.time}:00`,
          quiet: d.quiet,
          status: (occ?.status as Dose['status']) ?? null,
          movedAt: (occ?.moved_at as string) ?? null,
        }
      })
      return fromStart(planned as Dose[], async (id) =>
        t('dose_schedule').get(id) ? [t('dose_schedule').get(id)!] : [],
      )
    },
    async answer(
      occurrenceId: string,
      answer: 'taken' | 'not_taken' | 'later',
      opts?: { takenAt?: string; minutes?: number; personId?: string },
    ) {
      const me = me0()
      const who = opts?.personId ?? me
      const all = await store.doses(undefined, who)
      const d = all.find((x) => x.id === occurrenceId)
      if (!d) return
      const base = {
        id: d.id,
        person_id: who,
        schedule_id: d.scheduleId,
        bundle_id: d.bundleId,
        local_date: d.plannedAt.slice(0, 10),
        planned_at: d.plannedAt,
        entered_by: me,
        entered_via: who === me ? 'self' : 'guardian',
      }
      if (answer === 'taken')
        await store.write('dose_occurrence', {
          ...base,
          status: 'taken',
          taken_at: opts?.takenAt ?? now().toISOString(),
        })
      if (answer === 'not_taken') await store.write('dose_occurrence', { ...base, status: 'not_taken', taken_at: null })
      if (answer === 'later') {
        const at = new Date(now().getTime() + (opts?.minutes ?? 10) * 60_000).toISOString()
        await store.write('dose_occurrence', { ...base, status: 'postponed', moved_at: at })
      }
    },
    async sync() {
      return true
    },
    async alarmStatus() {
      return { notifications: true, exactAlarm: true }
    },
    async requestPermission() {},
  }
  return store
}
