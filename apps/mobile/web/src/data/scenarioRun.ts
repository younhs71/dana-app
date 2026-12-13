import { candidates, fill, pick, quietNow, type Facts, type ScenarioDef } from './scenarios'
import { newId, todayIso, type Store } from './store'
import { stoppedMedIds } from './medPeriod'
import { localDay } from '../app/time'
import { nowDate } from '../app/clock'

const pad = (n: number) => String(n).padStart(2, '0')
const localStamp = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`

/**
 * 앱을 열 때·기록한 뒤 한 번: 사실을 모아 엔진에 넣고, 보낼 것을 여남이 방에 말풍선으로.
 * only: 이 코드들만(보호자가 챙기는 사람의 방을 열 때 — 약·진료 준비만, W3)
 */
// D-069: 방을 여는 동안 두 번 불려도(사람·권한 값이 늦게 오는 등) 한 번만 돈다 — 같은 안내가 두 번 쌓이지 않게
const running = new Map<string, Promise<number>>()

export function runScenarios(
  store: Store,
  person: string,
  extra: Partial<Facts> = {},
  only?: string[],
): Promise<number> {
  const key = `${person}|${(only ?? []).join(',')}`
  const prev = running.get(key)
  if (prev) return prev
  const job = runOnce(store, person, extra, only).finally(() => running.delete(key))
  running.set(key, job)
  return job
}

/** 시나리오 판단에 쓰는 사실 모으기(실행 · 시험 훅이 같이 쓴다) */
async function gather(store: Store, person: string, extra: Partial<Facts>) {
  const now = extra.now ?? nowDate()
  const today = todayIso(now)
  const defs = (await store.select('scenario_def')) as unknown as ScenarioDef[]
  const rooms = await store.select('chat_room', { person_id: person, kind: 'yeonami' })
  const room = rooms[0]?.id
  const states = await store.select('scenario_state', { person_id: person })
  const offStates = new Set(states.filter((s) => s.enabled === false).map((s) => String(s.scenario_code)))
  // 쌓이는 표는 최근 것만 읽는다(앱을 열 때마다 돌므로, 오래 써도 같은 양)
  const msgs = await store.select('chat_message', { person_id: person, room_id: room }, 'created_at desc', 50)
  const sentToday = msgs.filter((m) => m.scenario_code && localDay(m.created_at) === today).length
  const changes = await store.select('med_change', { person_id: person, kind: 'start' }, 'on_date desc', 50)
  const occ = await store.select('dose_occurrence', { person_id: person, local_date: today, status: 'taken' })
  const prn = await store.select('prn_dose', { person_id: person }, 'taken_at desc', 50)
  const recs = await store.select('symptom_record', { person_id: person }, 'local_date desc', 100)
  const lastOcc = await store.select('dose_occurrence', { person_id: person }, 'local_date desc', 1)
  const firstRec = await store.select('symptom_record', { person_id: person }, 'local_date', 1)
  const firstOcc = await store.select('dose_occurrence', { person_id: person }, 'local_date', 1)
  const recentDays = [0, 1, 2].map((n) => todayIso(new Date(now.getTime() - n * 86_400_000)))
  const placeDays: Record<string, string[]> = {}
  for (const r of recs) {
    const d = String(r.local_date)
    if (recentDays.includes(d)) (placeDays[String(r.place_name)] ??= []).push(d)
  }
  const dates = [...recs, ...lastOcc, ...firstRec, ...firstOcc].map((r) => String(r.local_date)).sort()
  // 진료: 지난 3일 ~ 앞으로 8일만(현지 시각 문자열로)
  const visits = (await store.select('visit', { person_id: person }, 'starts_at desc', 20))
    .map((v) => ({ id: v.id, at: localStamp(new Date(String(v.starts_at))), remind: remindOf(v.remind) }))
    .filter((v) => {
      const d = (Date.parse(v.at.slice(0, 10)) - Date.parse(today)) / 86_400_000
      return d >= -3 && d <= 8
    })
  // 약 끝나는 날: 먹는 중인 묶음마다 가장 이른 끝나는 날(끝나기 전 알림을 켠 약만)
  const active = new Map(
    (await store.select('med_bundle', { person_id: person, status: 'active' })).map((b) => [b.id, String(b.name)]),
  )
  const endMap = new Map<string, string>()
  // A-2: 약 하나만 그만 먹은 약은 '곧 떨어져요' 알림에서 뺀다
  const stopped = stoppedMedIds(await store.select('schedule_item', { person_id: person }), today)
  for (const m of await store.select('medication', { person_id: person })) {
    const ends = endsOnOf(m)
    if (!ends || m.is_prn || m.remind_before_end === false || !active.has(String(m.bundle_id))) continue
    if (stopped.has(String(m.id))) continue
    const prev = endMap.get(String(m.bundle_id))
    if (!prev || ends < prev) endMap.set(String(m.bundle_id), ends)
  }
  const endings = [...endMap].map(([bundleId, endsOn]) => ({ bundleId, name: active.get(bundleId)!, endsOn }))
  // MP5 돌아보기(SC16): 지난 14일 필요할 때 약을 먹은 날과, 그날 아픈 곳 기록이 있었는지(원인 판단 없음)
  const since = todayIso(new Date(now.getTime() - 13 * 86_400_000))
  const prnDays = new Set(
    prn.map((p) => todayIso(new Date(String(p.taken_at)))).filter((d) => d >= since && d <= today),
  )
  const symDays = new Set(recs.map((r) => String(r.local_date)))
  const prnOverlap = { days: prnDays.size, withSymptom: [...prnDays].filter((d) => symDays.has(d)).length }
  const alarm = await store.alarmStatus().catch(() => ({ notifications: true, exactAlarm: true }))
  const facts: Facts = {
    now,
    newMedStarts: changes.map((c) => String(c.on_date)),
    takenToday: occ.map((o) => String(o.taken_at)).filter(Boolean),
    prnDoses: prn.map((p) => ({
      id: p.id,
      taken_at: String(p.taken_at),
      answered: p.recheck_answer !== null && p.recheck_answer !== undefined,
    })),
    placeDays,
    lastRecordDate: dates.at(-1) ?? null,
    firstRecordDate: dates[0] ?? null,
    justAddedBundle: null,
    alarmOk: alarm.notifications && alarm.exactAlarm,
    visits,
    prnOverlap,
    endings,
    bodyAsk: bodyAskOf(
      (await store.select('person_setting', { person_id: person }))[0]?.body_ask ??
        (await store.select('device_setting', {}))[0]?.body_ask,
    ),
    sentToday,
    lastKey: Object.fromEntries(states.map((s) => [String(s.scenario_code), (s.last_key as string) ?? null])),
    ...extra,
  }
  return { defs, room, offStates, facts, states, now }
}

async function runOnce(store: Store, person: string, extra: Partial<Facts>, only?: string[]): Promise<number> {
  const { defs, room, offStates, facts, states, now } = await gather(store, person, extra)
  if (defs.length === 0 || !room) return 0
  const { send } = pick(
    defs.filter((d) => !offStates.has(d.code) && (!only || only.includes(d.code))),
    facts,
  )
  const byCode = new Map(defs.map((d) => [d.code, d]))
  let sent = 0
  for (const c of send) {
    const def = byCode.get(c.code)!
    // D-069: 같은 물음(같은 열쇠)이 이미 방에 있으면 다시 쓰지 않는다
    const subject = c.subject ?? `scenario:${c.key}`
    if (
      !c.subject &&
      (await store.select('chat_message', { person_id: person, room_id: room, subject_key: subject })).length
    )
      continue
    sent++
    await store.write('chat_message', {
      id: newId(),
      person_id: person,
      room_id: room,
      sender_kind: 'yeonami',
      kind: def.buttons.length ? 'question' : 'card',
      scenario_code: c.code,
      subject_key: subject,
      body: fill(def.text, c.vars),
      state: def.buttons.length ? 'open' : null,
      quiet: false,
      created_at: now.toISOString(),
    })
    const st = states.find((s) => s.scenario_code === c.code)
    await store.write(
      'scenario_state',
      st
        ? { id: st.id, last_key: c.key, last_sent_at: now.toISOString() }
        : {
            id: newId(),
            person_id: person,
            scenario_code: c.code,
            enabled: true,
            last_key: c.key,
            last_sent_at: now.toISOString(),
          },
    )
  }
  return sent
}

/**
 * 약 끝나는 날: 서버가 계산해 넣은 ends_date, 아직 없으면(오프라인·방금 등록·브라우저) 처방일 + 며칠분 − 1.
 * 서버 계산(sync.derive)과 같은 규칙이라 동기화 뒤에도 값이 바뀌지 않는다(W3: 등록 직후 SC15가 안 나오던 원인).
 */
export function endsOnOf(m: Record<string, unknown>): string | null {
  if (m.ends_date) return String(m.ends_date)
  const days = Number(m.days_supply ?? 0)
  if (!m.prescribed_date || !days) return null
  const d = new Date(`${String(m.prescribed_date)}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days - 1)
  return d.toISOString().slice(0, 10)
}

/** visit.remind: 폰 DB는 JSON 글, 서버에서 온 것은 배열 */
export function remindOf(v: unknown): string[] | undefined {
  if (Array.isArray(v)) return v.map(String)
  if (typeof v === 'string' && v.startsWith('[')) {
    try {
      return (JSON.parse(v) as unknown[]).map(String)
    } catch {
      return undefined
    }
  }
  return undefined
}

/** 몸 묻기 켬: 사람 설정(GM8, D-B6-05) → 없으면 이 폰 X5(device_setting). 폰 DB 0/1, 둘 다 없으면 켜짐 */
export function bodyAskOf(v: unknown): boolean {
  return v === undefined || v === null ? true : v !== false && v !== 0
}

/**
 * 시험 훅(시험 빌드만, R6 확인 요청): 지금 왜 시나리오가 안 뜨는지 보기 · 하나를 바로 띄우기.
 * window.__danaScenarioWhy() → { defs, sentToday, quiet, candidates, picked, facts 요약 }
 * window.__danaScenarioSend('SC01') → 그 물음을 지금 대화방에 넣음(조건 무시, 화면 길 확인용)
 */
export async function scenarioWhy(store: Store, person: string) {
  const { defs, room, offStates, facts } = await gather(store, person, {})
  const usable = defs.filter((d) => !offStates.has(d.code))
  return {
    room: Boolean(room),
    defs: defs.map((d) => `${d.code}${d.enabled ? '' : '(꺼짐)'}${offStates.has(d.code) ? '(사람 꺼짐)' : ''}`),
    sentToday: facts.sentToday,
    quiet: quietNow(facts.now),
    candidates: candidates(facts).map((c) => c.key),
    picked: pick(usable, facts).send.map((c) => c.key),
    lastKey: facts.lastKey,
    newMedStarts: facts.newMedStarts,
    takenToday: facts.takenToday,
    bodyAsk: facts.bodyAsk,
    now: facts.now.toString(),
  }
}

export async function scenarioSend(store: Store, person: string, code: string): Promise<boolean> {
  const { defs, room, now } = await gather(store, person, {})
  const def = defs.find((d) => d.code === code)
  if (!def || !room) return false
  await store.write('chat_message', {
    id: newId(),
    person_id: person,
    room_id: room,
    sender_kind: 'yeonami',
    kind: def.buttons.length ? 'question' : 'card',
    scenario_code: code,
    subject_key: `test:${code}:${now.getTime()}`,
    body: fill(def.text, {}),
    state: def.buttons.length ? 'open' : null,
    quiet: false,
    created_at: now.toISOString(),
  })
  return true
}
