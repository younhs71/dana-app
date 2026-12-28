import { noteLost } from './lost'
import { appFeatures } from './localPrefs'
import { alarmGate } from '../app/alarmGate'
import { noteMoving } from './moving'
import { dayOff } from './holidays'
import { occurrenceId } from './uuid5'
import { setting } from './settings'
import { DanaCore, type Dose, type NextAlarm, type Row } from '../bridge/core'
import { ownersOn, plan, type BusyRow, type PauseRow, type ScheduleRow, type Slot, type TimePauseRow } from './planner'
import { nowDate } from '../app/clock'
import { addDays, localToDate, todayIso } from '../app/time'

import { rememberedMe, rememberMe } from '../app/myself'
import { askMoved } from '../app/releasedPhone'

/** dose · me: 지난 기록에서 적을 때 그 회차와 '나'(그제 이전 회차는 폰이 못 찾아 화면이 직접 적는다) */
export type AnswerOpts = { takenAt?: string; minutes?: number; personId?: string; dose?: Dose; me?: string | null }

/**
 * D-1226-41: 앱(DoseActions.find)은 어제~내일 회차만 찾는다. 그보다 앞 회차의 '먹었어요 · 안 먹었어요'는 말없이
 * 버려졌다 → 화면이 같은 줄을 직접 적는다(앱이 적는 것과 같은 칸, 알림은 이미 지나간 때라 지울 것 없음)
 */
export async function writePastAnswer(
  store: Pick<Store, 'select' | 'write'>,
  answer: 'taken' | 'not_taken' | 'later',
  { dose, me, personId, takenAt }: AnswerOpts,
  today = todayIso(),
): Promise<boolean> {
  if (!dose || !me || answer === 'later') return false
  // 회차 id = uuid5(일정, 날). 늦은 밤 약이 자정을 넘겨 잡혔으면 일정의 날은 하루 앞이다(서버가 id를 맞춰 봄)
  const day = todayIso(localToDate(dose.plannedAt))
  const date = occurrenceId(dose.scheduleId, addDays(day, -1)) === dose.id ? addDays(day, -1) : day
  if (date >= addDays(today, -1)) return false
  const who = personId ?? me
  const phone = who === me ? (await store.select('person', { id: me }))[0]?.phone_kind : null
  await store.write('dose_occurrence', {
    id: dose.id,
    person_id: who,
    schedule_id: dose.scheduleId,
    bundle_id: dose.bundleId,
    local_date: date,
    planned_at: dose.plannedAt,
    entered_by: me,
    entered_via: who !== me ? 'guardian' : phone === 'child' ? 'child_phone' : 'self',
    quiet_forced: false,
    late_entry: false,
    status: answer,
    taken_at: answer === 'taken' ? (takenAt ?? new Date().toISOString()) : null,
  })
  return true
}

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
  answer(occurrenceId: string, answer: 'taken' | 'not_taken' | 'later', opts?: AnswerOpts): Promise<void>
  /** full: 옮기는 중인 새 폰에서 처음부터 다시 받기(O03v [다시 가져오기]) */
  sync(full?: boolean): Promise<boolean>
  /** battery: 배터리 제한에서 빠졌는지(새 APK만 알려 줌. 없으면 모름) */
  alarmStatus(): Promise<{ notifications: boolean; exactAlarm: boolean; battery?: boolean; fullScreen?: boolean }>
  /** settings: [켜기]처럼 켜려고 누른 자리. 알림 물음이 더는 안 뜨면 폰 설정을 연다 */
  requestPermission(
    kind: 'notifications' | 'exactAlarm' | 'battery' | 'fullScreen',
    opts?: { settings?: boolean },
  ): Promise<void>
  /** 다음 약 알림의 때와 실제로 걸렸는지(O03v). 옛 앱 · 브라우저는 모름(null) */
  nextAlarm?(): Promise<NextAlarm | null>
  /** 약 알람 화면이 먼저 읽고 답하는 길(앱 안에서만) */
  first?: Store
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

/** 읽는 중인 그날 회차(같은 날 · 같은 사람). 쓰기 · 답 · 받기가 끝나면 비운다 */
const reading = new Map<string, Promise<Dose[]>>()
const lane = (first: boolean) => (first ? { first } : {})

async function readDoses(date: string | undefined, personId: string | undefined, first: boolean): Promise<Dose[]> {
  if (!first) await alarmGate()
  const plan = DanaCore.doses({ date, personId, ...lane(first) })
  const store = first ? alarmStore : nativeStore
  // 넷을 한꺼번에 묻는다: 하나씩 기다리면 화면이 바쁜 폰에서 답을 받을 때마다 몇 초씩 늦는다(D-1226-87)
  const mine = { person_id: personId }
  const asked = personId
    ? {
        med_bundle: store.select('med_bundle', mine, undefined, 1000),
        dose_schedule: store.select('dose_schedule', mine, undefined, 1000),
        dose_occurrence: store.select('dose_occurrence', { ...mine, local_date: date ?? todayIso() }),
      }
    : null
  await Promise.all([plan, ...Object.values(asked ?? {})])
  // 네이티브는 답하지 않은 약의 status·movedAt을 빼고 보낸다 → 화면은 늘 null로 받는다
  const all = (await plan).doses.map((d) => ({
    ...d,
    status: d.status ?? null,
    movedAt: d.movedAt ?? null,
  }))
  const open = all.filter((d) => d.status === null)
  // D-062: 그만 먹은(보관한) 묶음의 답 없는 회차는 빼기(폰 계산이 묶음 상태를 보지 않는 경우 대비)
  const bundles = await rowsById(store, 'med_bundle', new Set(open.map((d) => d.bundleId)), asked?.med_bundle)
  const live = all.filter((d) => d.status !== null || bundles.get(d.bundleId)?.status !== 'ended')
  const waiting = new Set(live.filter((d) => d.status === null).map((d) => d.scheduleId))
  const schedules = await rowsById(store, 'dose_schedule', waiting, asked?.dose_schedule)
  const shown = await fromStart(live, async (id) => [schedules.get(id)].filter((r) => r !== undefined))
  if (!asked || !personId) return shown
  const kept: Store['select'] = (table, ...rest) =>
    table === 'dose_occurrence' ? asked.dose_occurrence : store.select(table, ...rest)
  return withKept(shown, date ?? todayIso(), personId, kept)
}

/** 그 사람 것을 한 번에 읽은 것(asked)에서 찾고, 없을 때만 한 줄씩 */
async function rowsById(store: Store, table: string, ids: Set<string>, asked?: Promise<Row[]>) {
  const out = new Map(((await asked) ?? []).map((r) => [String(r.id), r]))
  for (const id of ids) {
    const row = out.get(id) ?? (await store.select(table, { id }, undefined, 1))[0]
    if (row) out.set(id, row)
  }
  return out
}

const native = (first: boolean): Store => ({
  async select(table, where, orderBy, limit) {
    if (!first) await alarmGate()
    return (await DanaCore.dbSelect({ table, where, orderBy, limit, ...lane(first) })).rows
  },
  async write(table, row, opts) {
    reading.clear() // 쓰기 앞에서 읽기 시작한 것은 옛 값일 수 있다(시작 · 끝 모두)
    const { id } = await DanaCore.dbWrite({ table, row, delete: opts?.delete })
    reading.clear()
    return id
  },
  doses(date, personId) {
    // 앱으로 돌아오면 카드마다 같은 날을 한꺼번에 묻는다 → 아직 읽는 중인 같은 물음은 함께 쓴다(D-1226-87)
    const key = `${first}|${date ?? todayIso()}|${personId ?? ''}`
    const now = reading.get(key)
    if (now) return now
    const got = readDoses(date, personId, first).finally(() => reading.get(key) === got && reading.delete(key))
    reading.set(key, got)
    return got
  },
  async answer(occurrenceId, answer, opts) {
    if (await writePastAnswer(nativeStore, answer, opts ?? {})) return
    const { takenAt, minutes, personId } = opts ?? {}
    reading.clear()
    await DanaCore.doseAnswer({ occurrenceId, answer, takenAt, minutes, personId, ...lane(first) })
    reading.clear()
  },
  async sync(full) {
    const r = await DanaCore.syncNow(full ? { full } : undefined)
    reading.clear() // 받은 것이 바로 보이게
    setHeld(r.held ?? 0)
    noteMoving(r)
    noteLost(r.lost) // IDN-2: 기기 열쇠를 잃어 받기가 멈춘 폰
    // D-695-02: 이 기기의 사람(서버가 정한 '나')을 기억해 둔다(옛 네이티브는 보내지 않음)
    if (r.me) rememberMe(r.me)
    // 쓰던 폰인데 사람이 없어졌다: 뒤에서 이미 비워진 이전 폰이면 옛 화면을 가린다
    else if (rememberedMe()) await askMoved()
    return r.ok
  },
  alarmStatus: () => DanaCore.alarmStatus(),
  requestPermission: (kind, opts) => DanaCore.requestAlarmPermission({ kind, ...opts }),
  nextAlarm: async () => ((await appFeatures())?.twoStep ? DanaCore.nextAlarm() : null),
})

export const nativeStore: Store = native(false)
/** 약 알람 화면이 쓰는 길: 뒤 화면이 부른 읽기 뒤에 서지 않는다(D-1226-87) */
const alarmStore: Store = native(true)
nativeStore.first = alarmStore

/**
 * D-1226-06: 그만 먹은(보관한) 약의 이미 적은 회차를 그날에 되돌린다 — 보관 창의 '지난 기록과 진료 한 장에는 그대로 남고'.
 * 회차 계산은 지금 먹는 일정만 보므로, 그만 먹으면 그날(오늘부터면 오늘도) 적은 기록까지 0/0회가 됐다.
 * - 먹음 · 안 먹음은 언제나. '기록 없음'은 보관한 묶음의 지난 날만(오늘 것은 더 묻지 않음, D-062).
 * - 지운 묶음(줄이 없음)의 기록은 되돌리지 않는다.
 */
export async function withKept(
  shown: Dose[],
  date: string,
  person: string,
  select: Store['select'],
  today = todayIso(),
): Promise<Dose[]> {
  const seen = new Set(shown.map((d) => d.id))
  const left = (await select('dose_occurrence', { person_id: person, local_date: date })).filter(
    (o) => !o.deleted_at && !seen.has(String(o.id)) && ['taken', 'not_taken', 'no_record'].includes(String(o.status)),
  )
  if (!left.length) return shown
  const out = [...shown]
  for (const o of left) {
    const sch = (await select('dose_schedule', { id: o.schedule_id }, undefined, 1))[0]
    const bundleId = String(o.bundle_id ?? sch?.bundle_id ?? '')
    const bundle = bundleId ? (await select('med_bundle', { id: bundleId }, undefined, 1))[0] : undefined
    if (!bundle) continue
    if (o.status === 'no_record' && (bundle.status !== 'ended' || date >= today)) continue
    out.push({
      id: String(o.id),
      scheduleId: String(o.schedule_id),
      bundleId,
      slot: (sch?.slot as Dose['slot']) ?? null,
      plannedAt: String(o.planned_at),
      quiet: false,
      status: o.status as Dose['status'],
      movedAt: (o.moved_at as string) ?? null,
    })
  }
  return out.sort((a, b) => localToDate(a.plannedAt).getTime() - localToDate(b.plannedAt).getTime())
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

export { todayIso }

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
      const timePauses = (await store.select('med_pause_time', { person_id: personId })).filter(
        (p) => !p.deleted_at,
      ) as unknown as TimePauseRow[]
      const planned = plan(
        date,
        ownersOn(
          date,
          schedules,
          await store.select('schedule_item', { person_id: personId }),
          await store.select('medication', { person_id: personId }),
          active,
        ),
        life,
        busy,
        pauses,
        timePauses,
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
      const shown = await fromStart(planned as Dose[], async (id) =>
        t('dose_schedule').get(id) ? [t('dose_schedule').get(id)!] : [],
      )
      return withKept(shown, date, personId, store.select, todayIso(now()))
    },
    async answer(occurrenceId: string, answer: 'taken' | 'not_taken' | 'later', opts?: AnswerOpts) {
      if (await writePastAnswer(store, answer, opts ?? {}, todayIso(now()))) return
      const me = me0()
      const who = opts?.personId ?? me
      // 네이티브(DoseActions.find)와 같게 어제 ~ 내일 회차
      const around = await Promise.all([0, -1, 1].map((n) => store.doses(addDays(todayIso(now()), n), who)))
      const d = around.flat().find((x) => x.id === occurrenceId)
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
        const at = new Date(now().getTime() + (opts?.minutes ?? setting('later_minutes')) * 60_000).toISOString()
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
