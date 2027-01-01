import { parseConds } from './personConditions'
import type { Row } from '../bridge/core'
import { nowDate } from '../app/clock'
import { elderUiOn } from '../app/switches'
import { getFor, setFor } from '../app/personKeys'
import type { DrugDict, PlaceFile } from './drugDict'
import { lineKindOf, writeLine } from './recordLines'
import { shown, truthy } from './rows'
import { endsOnOf } from './scenarioRun'
import { setting } from './settings'
import { newId, todayIso, type Store } from './store'
import { stoppedMedIds } from './medPeriod'
import { uuid5 } from './uuid5'

/**
 * 아픈 곳 고르기(명세 v4.110 · FR-SYT-005~008). 병과 약에서 온 말로 처음 목록을 맞추고, 더할 말을 권한다.
 * 모두 폰 안에서 한다: 말 사전 · 병에 이은 말 · 약의 말은 약 이름 사전에 얹혀 오고(누구에게나 같은 자료),
 * 내 병 · 약 이름은 서버로 묻지 않는다.
 */
export const ETC = '그 밖'
/** 이름의 길이(적는 칸 · 저장) */
export const NAME_MAX = 20

/** 견줄 때 쓰는 이름: 띄어쓰기 · 기호 · 대소문자 · 전각 차이를 없앤다(서버 community.filter.key와 같음) */
export const placeKey = (v: unknown): string =>
  String(v ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^0-9a-z가-힣ㄱ-ㅎㅏ-ㅣ]/g, '')

export interface PlaceWord {
  code: string
  name: string
  kid: string | null
  /** mind(마음) · urgent(급함): 찾으면 나오지만 권하지 않는다 */
  hold: string | null
  base: number | null
  fill: number | null
  on: boolean
  find: string[]
}

export type Band = 'kid' | 'adult' | 'elder'
/** 어디서 온 말인지(S9w) */
export type From = { kind: 'cond'; cond: string } | { kind: 'drug' }
export interface Tip {
  word: PlaceWord
  from: From
}

/** 폰이 받은 말 사전 */
export class PlaceBook {
  readonly words: PlaceWord[]
  private readonly byKey = new Map<string, PlaceWord>()
  private readonly byCode = new Map<string, PlaceWord>()

  constructor(private readonly file: PlaceFile) {
    this.words = file.words.map((w) => ({
      code: String(w[0]),
      name: String(w[1]),
      kid: w[2] === null ? null : String(w[2]),
      hold: w[3] === null ? null : String(w[3]),
      base: w[4] === null ? null : Number(w[4]),
      fill: w[5] === null ? null : Number(w[5]),
      on: w[6] === 1,
      find: w.slice(7).map(String),
    }))
    for (const w of this.words) {
      this.byKey.set(placeKey(w.name), w)
      this.byCode.set(w.code, w)
    }
  }

  word(name: unknown): PlaceWord | undefined {
    return this.byKey.get(placeKey(name))
  }

  /** 권하는 자리에 보여도 되는 말인가 */
  private ok(w: PlaceWord | undefined): w is PlaceWord {
    return Boolean(w && w.on && !w.hold)
  }

  /** 병에서 온 말: 병을 고른 차례대로, 바로 이은 말이 있으면 그것만, 없으면 그 병이 든 묶음의 말 */
  fromConditions(conds: { name: string; id?: string }[], band: Band | null): Tip[] {
    const out: Tip[] = []
    for (const c of conds) {
      const k = placeKey(c.name)
      const row =
        (c.id && this.file.cond.find((x) => x[0].includes(c.id!))) ||
        (k && this.file.cond.find((x) => x[1].includes(k)))
      if (!row) continue
      const codes = row[2].length ? row[2] : groupsFor(row[3], band).flatMap((g) => g.slice(1))
      for (const code of codes) {
        const word = this.byCode.get(code)
        if (this.ok(word) && !out.some((t) => t.word === word)) out.push({ word, from: { kind: 'cond', cond: c.name } })
      }
    }
    return out
  }

  /** 약에서 온 말: 여러 약에 함께 적힌 것 → 흔하다고 적힌 것 → 사전 차례 */
  fromDrugs(rows: number[]): Tip[] {
    const seen = new Map<number, { n: number; often: number }>()
    for (const row of new Set(rows)) {
      for (const v of this.file.sets[this.file.of[row] ?? -1] ?? []) {
        const got = seen.get(v >> 1) ?? { n: 0, often: 0 }
        seen.set(v >> 1, { n: got.n + 1, often: got.often || v % 2 })
      }
    }
    return [...seen]
      .sort(([a, x], [b, y]) => y.n - x.n || y.often - x.often || a - b)
      .map(([i]) => this.words[i])
      .filter((w) => this.ok(w))
      .map((word) => ({ word, from: { kind: 'drug' } }))
  }

  /** S1o 찾기: 이름이 같은 것 → 이름에 든 것(적은 글에 이름이 든 것도, '설사해요') → 비슷한 말에 든 것. like = 걸린 비슷한 말 */
  search(q: string, limit = 4): { word: PlaceWord; like: string | null }[] {
    const k = placeKey(q)
    if (!k) return []
    return this.words
      .filter((w) => w.on)
      .map((word) => {
        const name = placeKey(word.name)
        const like = word.find.find((f) => placeKey(f).includes(k) || (k.length > 1 && k.includes(placeKey(f))))
        const inside = name.includes(k) || (name.length > 1 && k.includes(name))
        const rank = name === k ? 0 : name.startsWith(k) ? 1 : inside ? 2 : like ? 3 : 9
        return { word, like: like ?? null, rank }
      })
      .filter((x) => x.rank < 9)
      .sort((a, b) => a.rank - b.rank)
      .slice(0, limit)
      .map(({ word, like }) => ({ word, like }))
  }
}

/** 나이대에 맞는 묶음. 아이는 아이 묶음만, 어른 · 어르신은 자기 묶음이 없으면 서로의 것 */
function groupsFor(groups: string[][], band: Band | null): string[][] {
  if (!band) return groups
  const mine = groups.filter((g) => g[0] === band)
  if (mine.length || band === 'kid') return mine
  return groups.filter((g) => g[0] !== 'kid')
}

export function bookOf(dict: DrugDict | null): PlaceBook | null {
  const f = dict?.places
  return f?.words?.length ? new PlaceBook(f) : null
}

/**
 * 병에서 온 말을 고를 나이대(명세 v4.140). 어르신 말은 나이가 아니라 어르신 화면을 고른 사람에게(희성님 1/1):
 * 서버 alerts.elder_screen과 같은 기준이라 환자 폰과 가족 폰의 결과가 같다. 아이(아이 폰 · 19살 미만)는 전과 같다
 */
export function bandOf(person: Row | undefined, now = nowDate()): Band | null {
  if (person?.phone_kind === 'child') return 'kid'
  const born = Number(person?.birth_year ?? 0)
  if (born && now.getFullYear() - born < 19) return 'kid'
  if (elderUiOn() && person?.phone_kind === 'own' && truthy(person.large_text)) return 'elder'
  return born ? 'adult' : null
}

/**
 * 처음 목록: 기본 3 + 병 + 약, 남는 자리는 채우는 말로. 병에서도 약에서도 온 말이 없으면 null(지금 목록 그대로)
 * skip: 넣지 않을 이름 열쇠(다시 맞출 때, 숨기거나 지운 곳)
 */
export function firstNames(book: PlaceBook, conds: Tip[], drugs: Tip[], skip = new Set<string>()): string[] | null {
  if (!conds.length && !drugs.length) return null
  const free = (w: PlaceWord) => !skip.has(placeKey(w.name))
  const order = (k: 'base' | 'fill') =>
    book.words.filter((w) => w.on && w[k] !== null && free(w)).sort((a, b) => a[k]! - b[k]!)
  const out = order('base')
  const add = (list: Tip[], max: number) => {
    let n = 0
    for (const { word } of list) {
      if (n >= max) return
      if (out.includes(word) || !free(word)) continue
      out.push(word)
      n++
    }
  }
  const [fromCond, fromDrug] = [setting('place_from_disease_max'), setting('place_from_drug_max')]
  const size = out.length + fromCond + fromDrug
  add(conds, fromCond)
  add(drugs, fromDrug)
  for (const w of order('fill')) if (out.length < size && !out.includes(w)) out.push(w)
  return out.map((w) => w.name)
}

// ── 목록 줄 ─────────────────────────────────────────────────────────

/** 처음 만들어 주는 목록(people.ts · 서버 PLACE_DEFAULTS와 같은 차례) */
export const FIRST_LIST = ['머리', '배', '어지러움', '목', '피곤함', '열', '팔·다리', ETC]

export const isEtc = (r: Row) => String(r.name) === ETC
/** '그 밖 ›' 칸으로 보일 줄. 사람이 중요 · 아플 때 카드를 단 '그 밖'은 보통 칸으로 둔다 */
export const plainEtc = (r: Row) => isEtc(r) && !truthy(r.important) && !r.sick_card && !r.guide

/** 숫자 차례대로, '그 밖'은 맨 뒤 */
export function inOrder(rows: Row[]): Row[] {
  return rows
    .filter((r) => !r.deleted_at)
    .sort((a, b) => Number(isEtc(a)) - Number(isEtc(b)) || Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0))
}

/** S1에서 '그 밖 ›'을 빼고 두 줄(네 칸씩)에 들어가는 곳 수 */
export const TILE_MAX = 7

/**
 * 기록할 때 칸으로 보일 곳(희성님 12/28: 두 줄을 넘지 않게). 넘치면 방금 고른 곳 · 중요 증상을 먼저 남기고
 * 나머지는 목록 차례대로 채운다. 못 들어간 곳(rest)은 '그 밖 ›'을 열면 보인다
 */
export function twoRows(places: Row[], found: string | null): { tiles: Row[]; rest: Row[] } {
  const rank = (r: Row) => (r.id === found ? 0 : truthy(r.important) ? 1 : 2)
  const keep = new Set([...places].sort((a, b) => rank(a) - rank(b)).slice(0, TILE_MAX))
  return { tiles: places.filter((r) => keep.has(r)), rest: places.filter((r) => !keep.has(r)) }
}

const findRow = (rows: Row[], name: unknown) => rows.find((r) => placeKey(r.name) === placeKey(name))

/** 손댄 적 없는 처음 목록인가: 이름 · 차례 · 보이기 · 중요 · 카드가 처음 그대로 */
export function untouched(rows: Row[]): boolean {
  const list = [...rows].sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0))
  return (
    list.length === FIRST_LIST.length &&
    list.every((r, i) => r.name === FIRST_LIST[i] && shown(r) && !truthy(r.important) && !r.sick_card && !r.guide)
  )
}

const NS = '5d0f6a52-3f0b-5c1e-8a55-9a1f2d7c4e10'
/** 맞춘 줄의 번호: 두 폰이 함께 맞춰도 같은 말은 한 줄이 되게 */
export const fitId = (person: string, name: string) => uuid5(NS, `${person}:${placeKey(name)}`)

/** 처음 목록을 names로 바꿀 때 쓸 줄. 밀려난 기본 말은 숨겨 둔 곳으로 */
export function fitWrites(rows: Row[], person: string, names: string[]): Partial<Row>[] {
  const etc = rows.find(isEtc)
  const list = [...names, ...(etc ? [ETC] : [])]
  const out: Partial<Row>[] = list.map((name, i) => {
    const row = findRow(rows, name)
    return row
      ? { id: row.id, sort_order: i }
      : { id: fitId(person, name), person_id: person, name, sort_order: i, visible: true, important: false }
  })
  const gone = rows.filter((r) => !out.some((w) => w.id === r.id))
  gone.forEach((r, i) => out.push({ id: r.id, sort_order: list.length + i, visible: false }))
  return out.filter((w) => {
    const row = rows.find((r) => r.id === w.id)
    return !row || Number(row.sort_order) !== w.sort_order || w.visible === false
  })
}

/** 먹고 있는 약(그만 먹었거나 다 먹은 약 빼고) → 사전의 자리. 이름이 비슷하기만 한 약은 쓰지 않는다 */
export async function drugRows(store: Store, person: string, dict: DrugDict, only?: Set<string>): Promise<number[]> {
  const today = todayIso()
  const active = new Set((await store.select('med_bundle', { person_id: person, status: 'active' })).map((b) => b.id))
  const stopped = stoppedMedIds(await store.select('schedule_item', { person_id: person }), today)
  const meds = await store.select('medication', { person_id: person })
  return meds
    .filter((m) => !m.deleted_at && active.has(String(m.bundle_id)) && !stopped.has(m.id))
    .filter((m) => !endsOnOf(m) || endsOnOf(m)! >= today)
    .filter((m) => !only || only.has(m.id))
    .map((m) => dict.rowOf(String(m.name ?? ''), m.registry_code ? String(m.registry_code) : null))
    .filter((i) => i >= 0)
}

export interface Tips {
  conds: Tip[]
  drugs: Tip[]
}

/** 이 사람의 병과 약에서 온 말 */
export async function tipsOf(store: Store, person: string, dict: DrugDict, book: PlaceBook): Promise<Tips> {
  const who = (await store.select('person', { id: person }))[0]
  return {
    conds: book.fromConditions(parseConds(who?.conditions), bandOf(who)),
    drugs: book.fromDrugs(await drugRows(store, person, dict)),
  }
}

const FIT = 'dana.placeFit'

/**
 * 처음 한 번 목록 맞추기(S1 · S1y · E3을 여는 순간, 아이 방은 보호자 폰). 맞췄으면 true.
 * 기록이 하나라도 있거나 목록에 손댄 적이 있으면 아무것도 바꾸지 않는다. 사전이 없으면 표시도 남기지 않는다
 */
export async function fitFirst(store: Store, person: string, load: () => Promise<DrugDict | null>): Promise<boolean> {
  if (getFor(FIT, person)) return false
  if ((await store.select('symptom_record', { person_id: person }, undefined, 1)).length) return false
  const who = (await store.select('person', { id: person }))[0]
  // 폰은 오래된 기록을 지우므로, 오래된 사람은 폰에 기록이 없어도 처음인지 알 수 없다
  const made = Date.parse(String(who?.created_at ?? ''))
  if (!who || nowDate().getTime() - (made || 0) > setting('phone_keep_days') * 86_400_000) return false
  const rows = (await store.select('symptom_place', { person_id: person })).filter((r) => !r.deleted_at)
  if (!untouched(rows)) return false
  const dict = await load()
  const book = bookOf(dict)
  if (!dict || !book) return false
  const tips = await tipsOf(store, person, dict, book)
  const names = firstNames(book, tips.conds, tips.drugs)
  if (!names) return false
  for (const w of fitWrites(rows, person, names)) await store.write('symptom_place', w)
  setFor(FIT, person, '1')
  return true
}

// ── 쓰던 목록 다시 맞추기(S9f) ───────────────────────────────────────

export interface Refit {
  /** 그대로 보이는 곳(지금 차례) · 새로 보이는 곳 · 숨겨 둔 곳으로 가는 곳 */
  stay: string[]
  fresh: string[]
  hide: string[]
}

/**
 * 쓰던 목록을 지금의 병과 약에 다시 맞추면 어떻게 되는지(희성님 12/30). 아무것도 쓰지 않는다. 바뀔 것이 없으면 null.
 * 남기는 곳: 새 목록에 있는 곳 · 중요 증상 · 아플 때 카드 · 직접 더한 곳 · 자주 아픈 곳 · 최근에 자주 적은 곳.
 * 이미 숨기거나 지운 곳은 다시 꺼내지 않는다
 */
export async function refitPlan(
  store: Store,
  person: string,
  book: PlaceBook,
  tips: Tips,
  now = nowDate(),
): Promise<Refit | null> {
  const rows = inOrder(await store.select('symptom_place', { person_id: person })).filter((r) => !isEtc(r))
  const skip = new Set([...rows.filter((r) => !shown(r)).map((r) => placeKey(r.name)), ...goneOf(person)])
  const seen = rows.filter(shown)
  for (const r of seen) skip.delete(placeKey(r.name))
  const names = firstNames(book, tips.conds, tips.drugs, skip)
  if (!names) return null
  const recs = await store.select('symptom_record', { person_id: person }, 'local_date desc', 500)
  const used = countPlaces(recs, askSince(now)).filter((p) => p.n >= setting('place_ask_times_min'))
  const keep = new Set([
    ...[...names, ...used.map((p) => p.name)].map(placeKey),
    ...oftenOf(await store.select('chat_message', { person_id: person }, 'created_at desc', 500)),
  ])
  // 처음 여덟 곳도, 병과 약에 맞춰 넣어 준 곳도 아니면 직접 더한 곳
  const given = (r: Row) => FIRST_LIST.includes(String(r.name)) || r.id === fitId(person, String(r.name))
  const stays = (r: Row) =>
    keep.has(placeKey(r.name)) || truthy(r.important) || Boolean(r.sick_card || r.guide) || !given(r)
  const say = (list: Row[]) => list.map((r) => String(r.name))
  const have = new Set(seen.map((r) => placeKey(r.name)))
  const plan = {
    stay: say(seen.filter(stays)),
    fresh: names.filter((n) => !have.has(placeKey(n))),
    hide: say(seen.filter((r) => !stays(r))),
  }
  return plan.fresh.length || plan.hide.length ? plan : null
}

/** 보여 준 대로 바꾼다. 쓰던 곳이 앞, 새 곳이 뒤. 숨긴 곳과 적은 기록은 남는다 */
export async function refit(store: Store, person: string, plan: Refit): Promise<void> {
  const rows = (await store.select('symptom_place', { person_id: person })).filter(
    (r) => !r.deleted_at && (shown(r) || isEtc(r)),
  )
  const hide = new Set(plan.hide.map(placeKey))
  // 보여 준 뒤에 다른 폰이 더한 곳은 숨기지 않는다
  const later = rows.filter((r) => !isEtc(r) && !hide.has(placeKey(r.name))).map((r) => String(r.name))
  const names = [...new Set([...plan.stay, ...later, ...plan.fresh])]
  for (const w of fitWrites(rows, person, names)) await store.write('symptom_place', w)
}

// ── 더하기 · 차례 · 등록 ─────────────────────────────────────────────

/** 목록 맨 뒤('그 밖' 앞)에 더한다. 같은 이름이 있으면 그 줄을 쓰고, 숨겨 둔 곳이면 다시 보인다 */
export async function addPlace(
  store: Store,
  person: string,
  name: string,
  opts: { visible?: boolean; id?: string } = {},
): Promise<Row> {
  const { visible = true, id = newId() } = opts
  const rows = inOrder(await store.select('symptom_place', { person_id: person }))
  const top = Math.max(-1, ...rows.map((r) => Number(r.sort_order ?? 0)))
  const have = findRow(rows, name)
  if (have && (shown(have) || !visible)) return have
  const row: Partial<Row> = have
    ? { id: have.id, visible: true, sort_order: top + 1 }
    : {
        id,
        person_id: person,
        name: name.trim().slice(0, NAME_MAX),
        sort_order: top + 1,
        visible,
        important: false,
      }
  await store.write('symptom_place', row)
  const etc = visible ? rows.find(isEtc) : undefined
  if (etc && etc.id !== row.id) await store.write('symptom_place', { id: etc.id, sort_order: top + 2 })
  return { ...have, ...row } as Row
}

/** ids 차례로 늘어놓는다. 바뀐 줄만 쓴다 */
export async function orderPlaces(store: Store, rows: Row[], ids: string[]): Promise<void> {
  const rest = inOrder(rows).filter((r) => !ids.includes(r.id))
  const list = [...ids.map((id) => rows.find((r) => r.id === id)!).filter(Boolean), ...rest]
  for (const [i, r] of inOrder(list.map((r, n) => ({ ...r, sort_order: n }))).entries()) {
    if (Number(rows.find((x) => x.id === r.id)?.sort_order) !== i)
      await store.write('symptom_place', { id: r.id, sort_order: i })
  }
}

/** 자주 아픈 곳 등록: 고른 차례로 맨 앞, 나머지는 그대로 뒤로. 대화방에 기록 줄을 남긴다 */
export async function registerPlaces(store: Store, person: string, me: string, names: string[]): Promise<void> {
  const ids: string[] = []
  for (const n of names) ids.push((await addPlace(store, person, n)).id)
  const rows = await store.select('symptom_place', { person_id: person })
  await orderPlaces(store, rows, ids)
  await writeLine(store, { person, me, kind: 'place_set', vals: { what: names.join(' · ') } })
}

/** 마지막 등록 줄에 적힌 '자주 아픈 곳' */
export function oftenOf(msgs: Row[]): Set<string> {
  const last = msgs
    .filter((m) => lineKindOf(m) === 'place_set' && !m.deleted_at)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]
  return new Set(
    String(last?.body ?? '')
      .split(' · ')
      .map(placeKey),
  )
}

const GONE = 'dana.placeGone'
/** 이 폰에서 지운 곳(지운 줄은 폰에 남지 않아 이름 열쇠만 적어 둔다) — 새 약 뒤 권할 때 다시 묻지 않는다 */
export function noteGone(person: string, name: unknown): void {
  setFor(GONE, person, [...new Set([...goneOf(person), placeKey(name)])].join('|'))
}
export const goneOf = (person: string): string[] => getFor(GONE, person).split('|').filter(Boolean)

// ── 대화방에서 권하기(SC19 · SC20) ───────────────────────────────────

export const PLACE_ASKS = new Set(['SC19', 'SC20'])
export const isPlaceAsk = (m: Row) => PLACE_ASKS.has(String(m.scenario_code))

/** 최근 며칠 곳마다 몇 번 적었는지, 많은 차례(같으면 최근에 적은 것이 앞). '그 밖'은 세지 않는다 */
export function countPlaces(recs: Row[], since: string): { name: string; n: number }[] {
  const got = new Map<string, { name: string; n: number; last: string }>()
  for (const r of recs) {
    if (r.deleted_at || String(r.local_date) < since || !r.place_name || r.place_name === ETC) continue
    const k = placeKey(r.place_name)
    const at = String(r.started_at ?? r.created_at ?? '')
    const cur = got.get(k)
    if (!cur) got.set(k, { name: String(r.place_name), n: 1, last: at })
    else got.set(k, { ...cur, n: cur.n + 1, last: at > cur.last ? at : cur.last })
  }
  return [...got.values()].sort((a, b) => b.n - a.n || b.last.localeCompare(a.last)).map(({ name, n }) => ({ name, n }))
}

/** 묻는 날부터 거꾸로 세는 첫날(오늘 포함) */
export function askSince(now: Date): string {
  return todayIso(new Date(now.getTime() - (setting('place_ask_days') - 1) * 86_400_000))
}

export interface PlaceAsks {
  /** SC19: 물을 곳과 몇 번째 물음인지 */
  often?: { places: { name: string; n: number }[]; turn: number }
  /** SC20: 새 약 묶음과 더할 말 */
  fresh?: { bundle: string; names: string[] }
}

/** 대화방을 열 때 권할 것(없으면 빈 것). 사전이 없으면 마음 · 급함을 가릴 수 없어 묻지 않는다 */
export async function placeAsks(
  store: Store,
  person: string,
  load: () => Promise<DrugDict | null>,
  now = nowDate(),
): Promise<PlaceAsks> {
  const recs = await store.select('symptom_record', { person_id: person }, 'local_date desc', 500)
  if (!recs.length) return {}
  const dict = await load()
  const book = bookOf(dict)
  if (!dict || !book) return {}
  const msgs = await store.select('chat_message', { person_id: person }, 'created_at desc', 500)
  const state = (await store.select('scenario_state', { person_id: person, scenario_code: 'SC19' }))[0]
  return {
    often: oftenAsk(recs, msgs, state, book, now),
    fresh: await freshAsk(store, person, recs, now, dict, book),
  }
}

export function oftenAsk(
  recs: Row[],
  msgs: Row[],
  state: Row | undefined,
  book: PlaceBook,
  now: Date,
): PlaceAsks['often'] {
  const first = recs.map((r) => String(r.local_date)).sort()[0]
  const days = (Date.parse(todayIso(now)) - Date.parse(first)) / 86_400_000
  if (days < setting('place_ask_days')) return undefined
  if (msgs.some((m) => lineKindOf(m) === 'place_set' || (m.scenario_code === 'SC19' && m.state === 'open')))
    return undefined
  const asked = Number(String(state?.last_key ?? '').match(/^SC19:(\d+)$/)?.[1] ?? 0)
  const wait = now.getTime() - Date.parse(String(state?.last_sent_at ?? ''))
  if (asked > setting('place_ask_again_max')) return undefined
  if (asked && !(wait >= setting('place_ask_again_days') * 86_400_000)) return undefined
  const places = countPlaces(recs, askSince(now))
    .filter((p) => p.n >= setting('place_ask_times_min') && !book.word(p.name)?.hold)
    .slice(0, setting('place_ask_show_max'))
  return places.length ? { places, turn: asked + 1 } : undefined
}

/** 처음 아픈 곳을 적은 뒤에 새로 넣은 약에서만. 전에도 먹던 약을 다시 받은 것은 새 약이 아니다 */
async function freshAsk(
  store: Store,
  person: string,
  recs: Row[],
  now: Date,
  dict: DrugDict,
  book: PlaceBook,
): Promise<PlaceAsks['fresh']> {
  const firstAt = recs.map((r) => String(r.created_at ?? r.started_at ?? '')).sort()[0]
  const since = new Date(now.getTime() - setting('place_ask_days') * 86_400_000).toISOString()
  const bundles = (await store.select('med_bundle', { person_id: person }, 'created_at desc', 50)).filter(
    (b) => !b.deleted_at,
  )
  const at = (b: Row) => new Date(String(b.created_at)).toISOString()
  const bundle = bundles.find((b) => b.status === 'active' && b.created_at)
  if (!bundle || at(bundle) < since || at(bundle) <= new Date(firstAt).toISOString()) return undefined
  const meds = (await store.select('medication', { person_id: person })).filter((m) => !m.deleted_at)
  const seat = (m: Row) => dict.rowOf(String(m.name ?? ''), m.registry_code ? String(m.registry_code) : null)
  const before = new Set(meds.filter((m) => m.bundle_id !== bundle.id).map(seat))
  const mine = new Set(meds.filter((m) => m.bundle_id === bundle.id && !before.has(seat(m))).map((m) => m.id))
  if (!mine.size) return undefined
  const have = new Set([
    ...(await store.select('symptom_place', { person_id: person })).map((r) => placeKey(r.name)),
    ...goneOf(person),
  ])
  const names = book
    .fromDrugs(await drugRows(store, person, dict, mine))
    .map((t) => t.word.name)
    .filter((n) => !have.has(placeKey(n)))
    .slice(0, setting('place_new_med_max'))
  return names.length ? { bundle: bundle.id, names } : undefined
}

/**
 * 물음 글(scenario_def.text의 {places} 자리)을 나눈다. 관리자가 문구를 바꿔도 자리는 문구 틀에서 찾는다.
 * head = 물음 · names = 곳(SC19는 번 수까지) · note = 아래 설명
 */
export function readAsk(
  body: unknown,
  tpl: unknown,
): { head: string; places: { name: string; n: number | null }[]; note: string } {
  const lines = String(body ?? '').split('\n')
  const form = String(tpl ?? '').split('\n')
  const seat = form.findIndex((l) => l.trim() === '{places}')
  const from = seat < 0 ? 1 : seat
  const to = Math.max(from, lines.length - (seat < 0 ? 1 : form.length - seat - 1))
  const places = lines
    .slice(from, to)
    .flatMap((l) => l.split(' · '))
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => {
      const m = t.match(/^(.+) (\d+)번$/)
      return m ? { name: m[1], n: Number(m[2]) } : { name: t, n: null }
    })
  return { head: lines.slice(0, from).join('\n'), places, note: lines.slice(to).join('\n') }
}
