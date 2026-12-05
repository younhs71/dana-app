import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Row } from '../bridge/core'
import type { Invites } from '../data/invites'
import type { People } from '../data/people'
import type { Store } from '../data/store'
import { now } from './clock'

/** 화면이 함께 쓰는 것: 저장소, 사람, 지금 보는 사람, 다시 읽기 신호 */
export interface App {
  store: Store
  people: People
  invites: Invites
  me: string | null
  setMe: (id: string) => void
  person: string | null // 지금 보는 사람(보호자는 바꿀 수 있음)
  setPerson: (id: string) => void
  /** GM1·GM6 '전체' 탭(챙기는 사람이 2명 이상일 때 홈·내 약). 사람을 고르면 꺼짐 */
  everyone: boolean
  setEveryone: (on: boolean) => void
  persons: Row[]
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
  me: string | null
  children: ReactNode
}) {
  const [me, setMe] = useState(props.me)
  const [person, setPerson] = useState<string | null>(props.me)
  const [everyone, setEveryone] = useState(false)
  const [persons, setPersons] = useState<Row[]>([])
  const [tick, setTick] = useState(0)
  const bump = useCallback(() => setTick((t) => t + 1), [])
  const last = useRef(0)
  const { store } = props
  const refresh = useCallback(async () => {
    if (now() - last.current < 5000) return false
    last.current = now()
    const ok = await store.sync().catch(() => false)
    bump()
    return ok
  }, [store, bump])
  useEffect(() => {
    // 푸시가 안 오는 폰도: 앱이 앞으로 오면 받고, 보고 있는 동안 1분마다 받는다
    const onShow = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onShow)
    const t = setInterval(() => document.visibilityState === 'visible' && void refresh(), 60_000)
    return () => {
      document.removeEventListener('visibilitychange', onShow)
      clearInterval(t)
    }
  }, [refresh])
  useEffect(() => {
    props.store.select('person', {}, 'created_at').then(setPersons)
  }, [props.store, tick])
  const value: App = {
    store: props.store,
    people: props.people,
    invites: props.invites,
    me,
    setMe: (id) => {
      setMe(id)
      setPerson((p) => p ?? id)
    },
    person: person ?? me,
    setPerson: (id) => {
      setEveryone(false)
      setPerson(id)
    },
    everyone,
    setEveryone,
    persons,
    tick,
    bump,
    refresh,
  }
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>
}

export function useApp(): App {
  const v = useContext(Ctx)
  if (!v) throw new Error('AppProvider 밖')
  return v
}

/** 저장소에서 읽고, 쓰고 난 뒤(bump) 다시 읽는다 */
export function useRows(table: string, where: Record<string, unknown> | null, orderBy?: string, limit?: number): Row[] {
  const { store, tick } = useApp()
  const [rows, setRows] = useState<Row[]>([])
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

export function nameOf(persons: Row[], id: string | null | undefined): string {
  return String(persons.find((p) => p.id === id)?.display_name ?? '')
}

/** 대화방에 보이는 최근 말 수(오래 써도 화면이 무거워지지 않게) */
export const RECENT = 100
