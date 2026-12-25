import { useState } from 'react'
import { nameOf, useApp, useRows } from '../app/context'
import { nowDate } from '../app/clock'
import { josa } from '../app/josa'
import { alertLevel, setAlertLevel } from '../app/guardianRoles'
import type { Row } from '../bridge/core'
import { quietNow } from '../data/scenarios'
import { Say } from '../ui/yeonami'

/**
 * SC17 · SC18 알림 받기 안내(방 구조 · 보호자 역할 설계 v4.0 3장 · 와이어프레임 B4 v4.11).
 * 알림 수준을 바꿀 수 있다는 것을 모르면 못 바꾸므로 여남이가 짧게 한 번씩 알린다.
 * - SC17-a 보호자가 그 방을 처음 열 때 · SC17-b 첫 알림을 받은 뒤 방을 열 때 · SC17-c '매번'으로 올린 지 7일 뒤
 * - SC18 환자 본인 폰: 보호자가 이어진 뒤(보호자마다 한 번). 아이 폰 · 가상 환자에는 없다
 * 규칙: 사람 × 환자마다 한 번(이 폰에 기억) · 알림음 없음(이 폰 화면에만 그림, 푸시 없음) · 하루 3개 상한 밖 ·
 * 조용한 시간(22~07)에는 아침으로 미룸 · 걱정 소식(많이 아파요) 바로 뒤에는 띄우지 않음.
 */
type Guide = {
  key: string
  title: string
  sub: string
  primary: string
  secondary: string
  onPrimary: () => Promise<void> | void
}

const SEEN = 'dana.guide.seen'
const WEEK = 7 * 86_400_000
const RISK_GAP = 3_600_000 // 걱정 소식 뒤 1시간은 띄우지 않음

function seen(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN) ?? '[]') as string[]
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

function markSeen(key: string) {
  try {
    localStorage.setItem(SEEN, JSON.stringify([...new Set([...seen(), key])]))
  } catch {
    // 저장이 안 되면 이번 화면에서만 닫힘
  }
}

/** 띄울 안내 하나(없으면 null). 폰 사본만 읽는다 */
export function pickGuide(o: {
  me: string | null
  person: string | null
  persons: Row[]
  links: Row[]
  prefs: Row[]
  msgs: Row[]
  now: Date
  done: string[]
}): { code: 'SC17-a' | 'SC17-b' | 'SC17-c' | 'SC18'; key: string; guardian?: string } | null {
  const { me, person } = o
  if (!me || !person || quietNow(o.now)) return null
  const lastRisk = o.msgs
    .filter((m) => String(m.subject_key ?? '').startsWith('alert:risk:'))
    .map((m) => Date.parse(String(m.created_at ?? '')) || 0)
    .reduce((a, b) => Math.max(a, b), 0)
  if (lastRisk && o.now.getTime() - lastRisk < RISK_GAP) return null
  const live = o.links.filter((l) => l.person_id === person && l.guardian_id !== person && !l.deleted_at)
  if (person !== me) {
    if (!live.some((l) => l.guardian_id === me)) return null
    const k = (c: string) => `${c}:${me}:${person}`
    if (!o.done.includes(k('SC17-a'))) return { code: 'SC17-a', key: k('SC17-a') }
    const mine = o.prefs.filter((p) => p.receiver_id === me && p.person_id === person && !p.deleted_at)
    const gotAlert = o.msgs.some((m) => {
      const s = String(m.subject_key ?? '')
      return s.startsWith('alert:') && s.endsWith(`:${me}`)
    })
    if (gotAlert && !o.done.includes(k('SC17-b'))) return { code: 'SC17-b', key: k('SC17-b') }
    const every = mine.find((p) => p.kind === 'on_time' && p.enabled !== false && p.enabled !== 0)
    const since = Date.parse(String(every?.updated_at ?? ''))
    if (every && since && o.now.getTime() - since >= WEEK && !o.done.includes(k('SC17-c')))
      return { code: 'SC17-c', key: k('SC17-c') }
    return null
  }
  // SC18: 본인 폰(own)에서만, 이어진 보호자마다 한 번
  if (o.persons.find((p) => p.id === me)?.phone_kind !== 'own') return null
  const g = live.find((l) => !o.done.includes(`SC18:${me}:${l.guardian_id}`))
  return g ? { code: 'SC18', key: `SC18:${me}:${g.guardian_id}`, guardian: String(g.guardian_id) } : null
}

/** 대화방 맨 아래 안내 카드(와이어프레임 SC17 · SC18 모양: 지난 말 한 줄 + 물음 카드 + 아래 작은 글) */
export function RoleGuide(props: { msgs: Row[]; changeAlerts: () => void; seePeople: () => void }) {
  const app = useApp()
  const person = app.person
  const links = useRows('care_link', person ? { person_id: person } : null)
  const prefs = useRows('alert_pref', person ? { person_id: person } : null)
  const [done, setDone] = useState(seen)
  const g = pickGuide({
    me: app.me,
    person,
    persons: app.persons,
    links,
    prefs,
    msgs: props.msgs,
    now: nowDate(),
    done,
  })
  if (!g || !person) return null
  const close = (key: string) => {
    markSeen(key)
    setDone(seen())
  }
  const name = nameOf(app.persons, person)
  let view: Guide
  if (g.code === 'SC18') {
    const link = links.find((l) => l.guardian_id === g.guardian)
    const call = String(link?.guardian_name ?? '') || nameOf(app.everybody, g.guardian ?? '')
    const level = alertLevel(prefs.filter((p) => p.receiver_id === g.guardian && !p.deleted_at))
    view = {
      key: g.key,
      title:
        level === 'every'
          ? `${josa(call, '가')} ${name} 약 시간마다 알림을 받아요`
          : level === 'off'
            ? `${josa(call, '는')} 지금 알림을 받지 않아요`
            : `${josa(call, '가')} ${name} 약을 놓쳤을 때 알림을 받아요`,
      sub: `${josa(call, '가')} 설정에서 바꿀 수 있어요`,
      primary: '함께하는 사람 보기',
      secondary: '괜찮아요',
      onPrimary: props.seePeople,
    }
  } else {
    const mine = prefs.filter((p) => p.receiver_id === app.me && !p.deleted_at)
    const every = alertLevel(mine) === 'every'
    view =
      g.code === 'SC17-c'
        ? {
            key: g.key,
            title: `일주일 동안 ${name} 알림이 많이 왔어요`,
            sub: "'약을 안 먹었을 때만'으로 줄일 수도 있어요",
            primary: '약을 안 먹었을 때만으로',
            secondary: '그대로',
            onPrimary: async () => {
              await setAlertLevel(app.store, mine, { person, receiver: app.me! }, 'missed')
              app.bump()
            },
          }
        : {
            key: g.key,
            title:
              g.code === 'SC17-b'
                ? '이런 알림이 너무 자주 오거나 너무 적으면 바꿀 수 있어요'
                : every
                  ? `${name} 약 시간마다 알려 드릴게요`
                  : `${name} 약을 놓치면 알려 드릴게요`,
            sub: '알림은 설정에서 바꿀 수 있어요',
            primary: '알림 바꾸기',
            secondary: '괜찮아요',
            onPrimary: props.changeAlerts,
          }
  }
  return (
    <>
      <Say past>알림을 한 번 알려 드려요</Say>
      <span className="stamp">처음 한 번</span>
      <Say ask>
        <strong className="sc-q">{view.title}</strong>
        <span className="sub">{view.sub}</span>
        <div className="sc-btns" data-testid={`guide-${g.code}`}>
          <button
            className="btn s pri"
            onClick={() => {
              close(view.key)
              void view.onPrimary()
            }}
          >
            {view.primary}
          </button>
          <button className="btn s" onClick={() => close(view.key)}>
            {view.secondary}
          </button>
        </div>
      </Say>
      <span className="stamp">알림음 없음 · 한 번만</span>
    </>
  )
}
