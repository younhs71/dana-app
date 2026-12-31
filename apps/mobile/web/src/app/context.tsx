import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Row } from '../bridge/core'
import type { Invites } from '../data/invites'
import { offlineAccount, type Account } from '../data/account'
import { offlineTransfers, type Transfers } from '../data/transfers'
import type { People } from '../data/people'
import type { Store } from '../data/store'
import { rememberMe } from './myself'
import { markSynced } from './lastSync'
import { placePickOn } from './switches'
import { latestVersion, refreshDict } from '../data/drugDictStore'
import { syncPhotos } from '../data/photos'
import { getFor, setFor } from './personKeys'
import { todayIso } from '../data/store'

/** 화면이 함께 쓰는 것: 저장소, 사람, 지금 보는 사람, 다시 읽기 신호 */
export interface App {
  store: Store
  people: People
  invites: Invites
  /** B2 새 폰으로 옮기기(X7t · O03a) */
  transfers: Transfers
  /** IDN-3 Google 가입 · 쓰던 기록 불러오기 */
  account: Account
  me: string | null
  setMe: (id: string) => void
  person: string | null // 지금 보는 사람(보호자는 바꿀 수 있음)
  setPerson: (id: string) => void
  /** GM1·GM6 '전체' 탭(챙기는 사람이 2명 이상일 때 홈·내 약). 사람을 고르면 꺼짐 */
  everyone: boolean
  setEveryone: (on: boolean) => void
  /**
   * 이 폰이 보는 환자(설계 v4.1 0장 환자-보호자 쌍): 환자 폰 = 나 한 명, 보호자 폰 = 이어진 환자 한 명(보호자 본인 자리 없음, R-01).
   * 보호자 본인 · 다른 보호자의 사람 줄은 everybody에만 있다(X3 '엄마(서연)', 인사 이름)
   */
  persons: Row[]
  /** 폰에 있는 사람 줄 모두(나 · 환자 · 이어진 보호자) */
  everybody: Row[]
  /** 보호자 폰(다른 사람을 챙기는 폰) */
  guardianPhone: boolean
  /**
   * G5e: 챙기던 가족이 없어진 보호자 폰(명세 v4.81). persons는 비고 person은 null이다. name: 기록을 모두 지운 가족 이름
   * (연결만 끊겼으면 빈 글). 새 가족과 이어지면 저절로 null
   */
  left: { name: string } | null
  tick: number
  bump: () => void
  /** 서버에서 새로 받아 오고 화면을 다시 읽는다(F6: 앱으로 돌아올 때·방을 열 때·당겨서). 5초 안에 또 부르면 한 번만 */
  refresh: () => Promise<boolean>
}

const Ctx = createContext<App | null>(null)

export function AppProvider(props: {
  store: Store
  people: People
  invites: Invites
  transfers?: Transfers
  account?: Account
  me: string | null
  /** 처음 고른 사람(시험용, 없으면 나) */
  person?: string | null
  /** F-01: 켤 때 뒤에서 받기가 끝날 때마다 늘어난다 → 화면을 다시 읽는다 */
  synced?: number
  children: ReactNode
}) {
  const [me, setMe] = useState(props.me)
  const [person, setPerson] = useState<string | null>(props.person ?? props.me)
  const [everyone, setEveryone] = useState(false)
  const [everybody, setEverybody] = useState<Row[]>([])
  const [links, setLinks] = useState<Row[]>([])
  const [loaded, setLoaded] = useState(false)
  const [tick, setTick] = useState(0)
  const bump = useCallback(() => setTick((t) => t + 1), [])
  const last = useRef(0)
  const { store } = props
  const refresh = useCallback(async () => {
    // D-073: 받기 간격은 실제 시계로 — 화면 시계(시험 __danaNow)를 뒤로 옮기면 now()가 지난번보다 작아져 받기가 멈췄음
    if (Date.now() - last.current < 5000) return false
    last.current = Date.now()
    const ok = await store.sync().catch(() => false)
    if (ok) markSynced() // X7d 마지막 맞춘 시각
    // 프로필 사진(B4 v4.69): 가족 사진은 바뀐 사람만(1분에 한 번까지)
    if (ok) void syncPhotos().catch(() => undefined)
    bump()
    return ok
  }, [store, bump])
  useEffect(() => {
    // 푸시가 안 오는 폰도: 앱이 앞으로 오면 받고, 보고 있는 동안 1분마다 받는다
    const onShow = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onShow)
    // 아이폰: 알람 · 알림의 단추로 답을 적었다(앱을 보고 있어도)
    window.addEventListener('danaAnswered', bump)
    const t = setInterval(() => document.visibilityState === 'visible' && void refresh(), 60_000)
    return () => {
      document.removeEventListener('visibilitychange', onShow)
      window.removeEventListener('danaAnswered', bump)
      clearInterval(t)
    }
  }, [refresh, bump])
  useEffect(() => {
    if (props.synced) bump()
  }, [props.synced, bump])
  useEffect(() => {
    let live = true
    Promise.all([
      props.store.select('person', {}, 'created_at'),
      props.store.select('care_link', {}).catch(() => [] as Row[]),
    ]).then(([p, l]) => {
      if (!live) return
      setEverybody(p)
      setLinks(l)
      setLoaded(true)
    })
    return () => {
      live = false
    }
  }, [props.store, tick])
  const seen = subjects(everybody, links, me)
  const left = useLeft(props.people, me, loaded && !seen.guardianPhone, tick)
  const { persons, guardianPhone } = left ? { persons: [], guardianPhone: true } : seen
  useOpened(props.people, me)
  usePlaceDict(props.people, me, tick)
  const value: App = {
    store: props.store,
    people: props.people,
    invites: props.invites,
    transfers: props.transfers ?? offlineTransfers,
    account: props.account ?? offlineAccount,
    me,
    setMe: (id) => {
      rememberMe(id) // D-695-02: 다시 켤 때 '나'를 짐작하지 않게
      setMe(id)
      setPerson((p) => p ?? id)
    },
    // 보호자 폰은 처음부터 이어진 환자를 본다(보호자 본인 자리 없음, R-01)
    person: left ? null : guardianPhone && (person ?? me) === me && persons[0] ? String(persons[0].id) : (person ?? me),
    setPerson: (id) => {
      setEveryone(false)
      setPerson(id)
    },
    everyone,
    setEveryone,
    persons,
    everybody,
    guardianPhone,
    left,
    tick,
    bump,
    refresh,
  }
  // 캡처(?demo)만: 캡처 스크립트가 이 폰의 사람을 바꿔(아이 폰 K 화면) 찍는다
  const demo = (window as unknown as { __danaDemo?: { app?: App } }).__danaDemo
  if (demo) demo.app = value
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>
}

/** 잠금 화면 위 약 알람: 안의 화면은 뒤 화면의 읽기를 기다리지 않고 먼저 읽는다(D-1226-87) */
export function ReadFirst(props: { children: ReactNode }) {
  const app = useApp()
  return <Ctx.Provider value={{ ...app, store: app.store.first ?? app.store }}>{props.children}</Ctx.Provider>
}

/** 앱 밖에서도 그릴 수 있는 부품(아래 탭 배지)용 */
export function useAppIfAny(): App | null {
  return useContext(Ctx)
}

export function useApp(): App {
  const v = useContext(Ctx)
  if (!v) throw new Error('AppProvider 밖')
  return v
}

/**
 * 챙기는 환자가 없는 폰(alone)이 보호자였는지는 폰 사본만으로 알 수 없다(끊긴 연결 줄은 폰에 오지 않는다) → 서버에 한 번 묻고
 * 이 폰에 적어 둔다(인터넷이 없어도 환자 폰처럼 열리지 않게). 못 물었으면 다음에 다시 읽을 때 묻는다.
 */
function useLeft(people: People, me: string | null, alone: boolean, tick: number): { name: string } | null {
  const [left, setLeft] = useState<{ me: string; name: string } | null>(() => {
    const v = getFor('dana.left', me)
    return me && v ? { me, name: v.slice(1) } : null
  })
  const asked = useRef('')
  useEffect(() => {
    if (!me || !alone) {
      asked.current = ''
      return
    }
    if (asked.current === me) return
    asked.current = me
    let live = true
    people
      .left()
      .then((r) => {
        if (!r) asked.current = ''
        if (!r || !live) return
        // 이름이 없을 수 있어 앞에 표시 한 글자를 둔다
        setFor('dana.left', me, r.guardian ? `!${r.name ?? ''}` : '')
        setLeft(r.guardian ? { me, name: r.name ?? '' } : null)
      })
      .catch(() => {
        asked.current = ''
      })
    return () => {
      live = false
    }
  }, [people, me, alone, tick])
  return alone && left?.me === me ? left : null
}

/**
 * 아픈 곳 고르기가 켜진 폰은 약 이름 사전(말 사전이 얹혀 옴)을 미리 받아 둔다. 처음 아픈 곳을 적기 전에 있어야 해서다.
 * 사전 판이 바뀐 것을 알았을 때만 본다
 */
function usePlaceDict(people: People, me: string | null, tick: number): void {
  const seen = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (!me || !people.drugDict || !placePickOn() || seen.current === latestVersion()) return
    seen.current = latestVersion()
    void refreshDict(() => people.drugDict!())
  }, [people, me, tick])
}

/** 사람이 앱을 연 날을 서버에 하루 한 번 알린다(오래 안 쓴 기록 규칙). 뒤에서 저절로 깨어난 것은 세지 않는다 */
function useOpened(people: People, me: string | null): void {
  useEffect(() => {
    if (!me) return
    const tell = () => {
      const day = todayIso()
      if (document.visibilityState !== 'visible' || getFor('dana.opened', me) === day) return
      people
        .opened()
        .then(() => setFor('dana.opened', me, day))
        .catch(() => undefined)
    }
    tell()
    document.addEventListener('visibilitychange', tell)
    return () => document.removeEventListener('visibilitychange', tell)
  }, [people, me])
}

/** 아직 한 번도 못 읽은 줄. 앱을 막 켜면 폰 DB 읽기가 밀려 몇 초 걸릴 수 있어 '없음'과 가른다(D-1226-70) */
const UNREAD_ROWS: Row[] = []
export const rowsUnread = (rows: Row[]) => rows === UNREAD_ROWS

/** 저장소에서 읽고, 쓰고 난 뒤(bump) 다시 읽는다 */
export function useRows(table: string, where: Record<string, unknown> | null, orderBy?: string, limit?: number): Row[] {
  const { store, tick } = useApp()
  const [rows, setRows] = useState<Row[]>(UNREAD_ROWS)
  const key = JSON.stringify(where)
  useEffect(() => {
    if (where === null) return
    let live = true
    store.select(table, where, orderBy, limit).then((r) => live && setRows(r))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, table, key, orderBy, limit, tick])
  return rows
}

/** useRows와 같되 [field]가 [values] 가운데 하나인 줄(하나면 useRows와 똑같이 한 번 읽는다) */
export function useRowsOf(table: string, field: string, values: string[]): Row[] {
  const { store, tick } = useApp()
  const [rows, setRows] = useState<Row[]>(UNREAD_ROWS)
  const key = JSON.stringify(values)
  useEffect(() => {
    const ids = JSON.parse(key) as string[]
    if (!ids.length) return
    let live = true
    Promise.all(ids.map((v) => store.select(table, { [field]: v }))).then((r) => live && setRows(r.flat()))
    return () => {
      live = false
    }
  }, [store, table, field, key, tick])
  return rows
}

/**
 * 이 폰이 보는 환자 고르기(설계 v4.1 0장). 살아 있는 '남 챙김' 줄(보호자 = 나, 사람 ≠ 나)이 있으면 보호자 폰 —
 * 그 사람들만(MVP는 한 명, R-02). 아니면 환자 폰 — 나 한 명(다른 보호자의 사람 줄은 빼고).
 * 사람 줄을 아직 못 받았으면(보호자 첫 받기 전) 나만 둔다.
 */
export function subjects(
  everybody: Row[],
  links: Row[],
  me: string | null,
): { persons: Row[]; guardianPhone: boolean } {
  const cared = new Set(
    links.filter((l) => l.guardian_id === me && l.person_id !== me && !l.deleted_at).map((l) => String(l.person_id)),
  )
  const theirs = everybody.filter((p) => cared.has(String(p.id)))
  if (cared.size > 0 && theirs.length > 0) return { persons: theirs, guardianPhone: true }
  const mine = everybody.filter((p) => p.id === me)
  return { persons: mine.length ? mine : everybody, guardianPhone: cared.size > 0 }
}

export function nameOf(persons: Row[], id: string | null | undefined): string {
  return String(persons.find((p) => p.id === id)?.display_name ?? '')
}

/**
 * D-050(R4): 기록 · 말을 쓴 사람의 이름. 내가 챙기는 사람이면 그 이름, 다른 보호자(Dad 등)는 사람 행이 없으므로
 * 그 사람을 챙기는 관계(care_link.guardian_name, 이을 때 서버가 채움)에서. 없으면 '가족'
 */
export function useWriterName(person: string | null): (id: string) => string {
  const links = useRows('care_link', person ? { person_id: person } : null)
  const { persons, everybody } = useApp()
  return (id: string) =>
    nameOf(persons, id) ||
    String(links.find((l) => l.guardian_id === id && !l.deleted_at && l.guardian_name)?.guardian_name ?? '') ||
    nameOf(everybody, id) ||
    '가족'
}

/**
 * D-1226-30: '○○가 대신 적음'에 쓰는 부르는 말 — 보호자는 관계(care_link.guardian_name)만 쓰고 이름은 쓰지 않는다(R-03).
 * 관계가 비었으면 어느 폰에서나 '가족'(예전엔 보호자 폰은 이름, 환자 폰은 '가족'으로 달랐음)
 */
export function useRelationName(person: string | null): (id: string) => string {
  const links = useRows('care_link', person ? { person_id: person } : null)
  const { persons } = useApp()
  return (id: string) =>
    String(links.find((l) => l.guardian_id === id && !l.deleted_at && l.guardian_name)?.guardian_name ?? '') ||
    (id === person ? nameOf(persons, id) : '') ||
    '가족'
}

/** 대화방에 보이는 최근 말 수(오래 써도 화면이 무거워지지 않게) */
export const RECENT = 100

/**
 * D-072 · D-076: 이 폰 사람이 지금 고른 사람의 기록 · 설정을 바꿀 수 있나 — 본인이거나 '같이 기록'(manage).
 * 보기만(view) 보호자는 화면에서 고치기 길을 끄고 "보기만이라 바꿀 수 없어요"(서버도 거절)
 */
export type WriteState = 'loading' | 'yes' | 'no'

/**
 * D-1220-MED1: 역할을 아직 못 읽은 동안은 'loading' — 화면은 '보기만' 안내도 추가 버튼도 내지 않고 기다린다.
 * (예전엔 관계 줄을 읽기 전 빈 목록을 '보기만'으로 잘못 판단해 안내가 잠깐 떴다가 사라졌음)
 */
export function useWriteState(person?: string | null): WriteState {
  const app = useApp()
  const who = person === undefined ? app.person : person
  const need = !!(app.me && who && who !== app.me)
  const key = need ? `${app.me}|${who}` : ''
  const [got, setGot] = useState<{ key: string; rows: Row[] } | null>(null)
  useEffect(() => {
    if (!need) return
    let live = true
    app.store
      .select('care_link', { guardian_id: app.me, person_id: who })
      .then((rows) => live && setGot({ key, rows }))
      .catch(() => live && setGot({ key, rows: [] }))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.store, key, app.tick])
  if (!need) return 'yes'
  if (!got || got.key !== key) return 'loading'
  return got.rows.some((l) => l.permission === 'manage' && !l.deleted_at) ? 'yes' : 'no'
}

export function useCanWrite(person?: string | null): boolean {
  return useWriteState(person) === 'yes'
}

/**
 * 설계 v4.1 R-03: 보호자 표시 '엄마(서연)' — 관계(챙김 관계 guardian_name) + 이름(보호자 사람 줄).
 * 이름 줄이 없거나 관계와 같으면 하나만. 방 이름 · 알림 · '대신 적음'은 관계만 쓴다(이 함수 아님)
 */
export function guardianLabel(link: Row, everybody: Row[]): string {
  const rel = String(link.guardian_name ?? '')
  const real = nameOf(everybody, String(link.guardian_id))
  if (rel && real && real !== rel && real !== '보호자') return `${rel}(${real})`
  return rel || real || '가족'
}
