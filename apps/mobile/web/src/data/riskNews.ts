import { useEffect, useState } from 'react'
import { useApp, useRows } from '../app/context'
import type { Row } from '../bridge/core'
import { consentPause } from './consentState'
import { setting } from './settings'

/** 서버가 가족에게 보낸 '많이 아파요' 소식 줄: alert:risk:<기록>:<받은 보호자> */
const PREFIX = 'alert:risk:'
export const isRiskNews = (m: Row) => String(m.subject_key ?? '').startsWith(PREFIX)
const parts = (m: Row) => String(m.subject_key).slice(PREFIX.length).split(':')

/** 이 기록을 받은 보호자와 확인한 보호자(줄이 있어야만 '보냈다'고 말한다) */
export function riskSent(msgs: Row[], recordId: unknown): { to: string[]; seen: string[] } {
  const mine = msgs.filter((m) => isRiskNews(m) && !m.deleted_at && parts(m)[0] === recordId)
  return {
    to: mine.map((m) => parts(m)[1]),
    seen: mine.filter((m) => m.state === 'answered').map((m) => parts(m)[1]),
  }
}

export interface Family {
  /** 이어진 가족 이름(하나면 그 말, 여럿이면 '가족'), 없으면 '' */
  name: string
  /** 이 사람의 새 기록이 가족에게 보이는가(동의를 거두지 않음) */
  sees: boolean
  /** '많이 아플 때' 알림을 받는 가족 이름(받을 사람이 없으면 '') */
  alerts: string
  nameOf: (ids: string[]) => string
}

/** 어르신 화면이 가족에 대해 말해도 되는 것 */
export function useFamily(person: string | null): Family {
  const where = person ? { person_id: person } : null
  const links = useRows('care_link', where).filter((l) => l.guardian_id && l.guardian_id !== person && !l.deleted_at)
  const prefs = useRows('alert_pref', where)
  const paused = consentPause(useRows('consent', where)).stopped
  const nameOf = (ids: string[]) =>
    ids.length === 1
      ? String(links.find((l) => l.guardian_id === ids[0])?.guardian_name ?? '') || '가족'
      : ids.length
        ? '가족'
        : ''
  const all = links.map((l) => String(l.guardian_id))
  const on = (g: string) =>
    prefs.some((p) => p.receiver_id === g && p.kind === 'risk_card' && p.enabled && !p.deleted_at)
  return {
    name: nameOf(all),
    sees: all.length > 0 && !paused,
    alerts: paused ? '' : nameOf(all.filter(on)),
    nameOf,
  }
}

/** 가족에게 알리는 기록인가(서버 alerts.risk와 같은 기준): 4단계부터 · 중요 증상으로 정한 곳 */
export const isRisky = (severity: number, important: boolean) => important || severity >= setting('risk_adult_from')

const EVERY_MS = 15_000
const TRIES = 40

export type Sending = 'wait' | 'failed' | 'quiet'
/**
 * E5m이 열려 있는 동안 기록을 올리고 가족이 확인했는지 받아 본다(15초마다, 10분까지).
 * failed: 서버에 닿지 못함 · quiet: 올렸는데 서버가 알리지 않음(그새 알림을 끔 등 — 보냈다고도 못 보냈다고도 말하지 않는다)
 */
export function useSendRisk(on: boolean, sent: boolean, done: boolean): Sending {
  const { store, bump } = useApp()
  const [state, setState] = useState<Sending>('wait')
  useEffect(() => {
    if (!on || done) return
    let live = true
    let left = TRIES
    let missed = 0
    const go = async () => {
      if (document.visibilityState === 'hidden' || left-- <= 0) return
      const ok = await store.sync().catch(() => false)
      if (!live) return
      if (ok && !sent) missed++
      setState(!ok ? 'failed' : missed > 1 ? 'quiet' : 'wait')
      bump()
    }
    const again = () => void go()
    again()
    const t = setInterval(again, EVERY_MS)
    window.addEventListener('online', again)
    return () => {
      live = false
      clearInterval(t)
      window.removeEventListener('online', again)
    }
  }, [on, sent, done, store, bump])
  return state
}
