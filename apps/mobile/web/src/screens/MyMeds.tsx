import { useState } from 'react'
import { rowsUnread, useApp, useCanWrite, useWriteState, useRows } from '../app/context'
import { addDays, fromLabel, monthDay } from '../app/time'
import { ampmLabel } from '../app/timePick'
import { currentSchedules, SLOT_LABEL, type Slot } from '../data/planner'
import { currentItems, stoppedMedIds } from '../data/medPeriod'
import { todayIso } from '../data/store'
import { supply } from '../data/supply'
import { Badge, ICONS, Screen, Tabs, type Tab } from '../ui/kit'
import type { Row } from '../bridge/core'
import { PauseBand, PauseSheet } from './Pause'
import { PersonChips } from './PersonChips'
import { Everyone } from './Everyone'

/** M6 약: 때마다 묶음 카드, 남은 양 띠 */
export function MyMeds(props: {
  tab: (t: Tab) => void
  addMed: () => void
  open: (bundleId: string) => void
  /** B3 M7: 시각 카드의 일정들 */
  editTime: (scheduleIds: string[]) => void
  prn: () => void
}) {
  const app = useApp()
  const [ended, setEnded] = useState(false)
  const [pause, setPause] = useState(false)
  const can = useCanWrite()
  const one = !(app.everyone && app.persons.length > 1)
  return (
    <Screen
      id="M6"
      title={one ? '약' : '약 · 전체'}
      tabs
      right={
        one && can && !ended ? (
          <button className="m6-pause" data-testid="M6-pause" onClick={() => setPause(true)}>
            알림 쉬기
          </button>
        ) : undefined
      }
    >
      <PersonChips all />
      {app.everyone && app.persons.length > 1 ? (
        <>
          <Everyone kind="meds" />
          <Tabs on="M6" go={props.tab} />
        </>
      ) : (
        <MyMedsOne {...props} ended={ended} setEnded={setEnded} pause={pause} setPause={setPause} />
      )}
    </Screen>
  )
}

function MyMedsOne(props: {
  tab: (t: Tab) => void
  addMed: () => void
  open: (bundleId: string) => void
  /** B3 M7: 시각 카드의 일정들 */
  editTime: (scheduleIds: string[]) => void
  prn: () => void
  ended: boolean
  setEnded: (v: boolean) => void
  pause: boolean
  setPause: (v: boolean) => void
}) {
  const app = useApp()
  const can = useCanWrite()
  const denied = useWriteState() === 'no'
  const { ended, setEnded, pause, setPause } = props
  const where = app.person ? { person_id: app.person } : null
  const bundles = useRows('med_bundle', where)
  const meds = useRows('medication', where)
  const schedules = useRows('dose_schedule', where)
  const items = useRows('schedule_item', where)
  const life = useRows('life_time', where)
  const unread = !!where && [bundles, meds, schedules, items].some(rowsUnread)
  const timeOf = (s: (typeof schedules)[number]) =>
    String(s.fixed_time ?? life.find((l) => l.slot === s.slot)?.at_time ?? '')
  const visits = useRows('visit', where)
  const prnRules = useRows('prn_rule', where)
  const { soon, left: supplyLeft } = supply(meds, visits, todayIso(), undefined, bundles, items)
  // D-045 M9: 정한 날까지만 먹는 묶음은 그날이 지나면 '끝난 약'에
  const today = todayIso()
  const overByDate = (b: (typeof bundles)[number]) => {
    const sc = schedules.filter((x) => x.bundle_id === b.id)
    return sc.length > 0 && sc.every((x) => x.ends_date && String(x.ends_date) < today)
  }
  const endedBundle = (b: Row) => b.status === 'ended' || overByDate(b)
  const stopped = stoppedMedIds(items, today) // A-2: 약 하나만 그만 먹은 것(그 약의 일정 줄이 모두 끝남)
  const liveMeds = meds.filter((m) => {
    const b = bundles.find((x) => x.id === m.bundle_id)
    return (
      !m.deleted_at &&
      b &&
      !endedBundle(b) &&
      !stopped.has(String(m.id)) &&
      (!m.ends_date || String(m.ends_date) >= today)
    )
  })
  const endedMeds = meds.filter((m) => !m.deleted_at && !liveMeds.includes(m))
  // B3 M6(와이어프레임 B4 v4.5): 같은 시각 · 식전/식후는 카드 하나(묶음을 넘어 합침), 필요할 때 약은 맨 아래 카드
  const cards = new Map<
    string,
    { title: string; time: string; from: string; first: Row; ids: string[]; rows: { med: Row; amount: number }[] }
  >()
  const nowItems = currentItems(items, today)
  const liveIds = new Set(liveMeds.map((m) => String(m.id)))
  for (const s of currentSchedules(schedules, today)) {
    const t = timeOf(s)
    // 내일부터 바뀌는 시각은 오늘 먹는 카드와 섞지 않는다(D-1226-71)
    const from = s.from ? ` · ${fromLabel(s.from, today)}` : ''
    const key = `${t}|${String(s.meal ?? '')}|${from}`
    const its = nowItems.filter((i) => i.schedule_id === s.id && liveIds.has(String(i.medication_id)))
    if (!its.length) continue
    let c = cards.get(key)
    if (!c) {
      const meal =
        s.meal === 'after' ? ' · 식후' : s.meal === 'before' ? ' · 식전' : s.meal === 'between' ? ' · 식간' : ''
      const name = s.slot ? SLOT_LABEL[s.slot as Slot] : '직접'
      c = { title: `${clock12(t)} ${name}${meal}`, time: t, from, first: s, ids: [], rows: [] }
      cards.set(key, c)
    }
    c.ids.push(String(s.id))
    for (const i of its) {
      const m = meds.find((x) => x.id === i.medication_id)
      if (m && !c.rows.some((r) => r.med.id === m.id))
        c.rows.push({ med: m, amount: Number(i.amount ?? m.amount ?? 1) })
    }
  }
  const timed = [...cards.values()].sort((x, y) => x.time.localeCompare(y.time))
  const prnMeds = liveMeds.filter((m) => m.is_prn)
  const left = (m: Row) => {
    if (!m.ends_date) return ''
    const n = Math.round((Date.parse(String(m.ends_date)) - Date.parse(today)) / 86_400_000) + 1
    return n > 0 && n <= 7 ? ` · ${n}일치 남음` : ''
  }
  // B4 M6 안내: "아침 약 5일치 남았어요 · 12/9쯤 떨어져요 · 미리 받아 두세요"(희성님 12/26 '와이어 프레임대로')
  const soonSlot = soon
    ? schedules.find((x) => x.slot && items.some((i) => i.schedule_id === x.id && i.medication_id === soon.id))?.slot
    : null
  const supplyLine =
    soon && supplyLeft !== null
      ? `${soonSlot ? `${SLOT_LABEL[soonSlot as Slot]} 약` : String(soon.name)} ${supplyLeft}일치 남았어요`
      : ''
  const shortDate = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`
  return (
    <>
      <PauseBand person={app.person} />
      <div className="m6-filter">
        <div className="chips" role="tablist">
          <button
            role="tab"
            aria-selected={!ended}
            className={!ended ? 'chip s on' : 'chip s'}
            onClick={() => setEnded(false)}
          >
            먹는 중 {liveMeds.length}
          </button>
          <button
            role="tab"
            aria-selected={ended}
            className={ended ? 'chip s on' : 'chip s'}
            onClick={() => setEnded(true)}
          >
            끝난 약 {endedMeds.length}
          </button>
        </div>
        {/* D-076: 보기만이면 약 추가 길 없음 */}
        {can && (
          <button className="btn s accent" data-testid="M6-add" onClick={props.addMed}>
            ＋ 새 약 추가
          </button>
        )}
      </div>
      {denied && (
        <p className="sub" data-testid="M6-readonly">
          보기만이라 약을 더하거나 바꿀 수 없어요
        </p>
      )}
      {!ended && !unread && timed.length === 0 && prnMeds.length === 0 && (
        <div className="empty">
          <Badge d={ICONS.pill} />
          <p className="sub">아직 적은 약이 없어요. 약봉투를 보고 넣어 보세요.</p>
        </div>
      )}
      {!ended &&
        timed.map((c) => (
          <div key={`${c.time}${c.title}${c.from}`} className="card m6-card" data-testid="M6-card">
            <div className="m6-head">
              <b className="grow">
                {c.title}
                {c.from && <small className="sub">{c.from}</small>}
              </b>
              {can && (
                <button className="mn-more" data-testid="M6-edit" onClick={() => props.editTime(c.ids)}>
                  고치기 ›
                </button>
              )}
            </div>
            {c.rows.map(({ med, amount }) => (
              <div key={String(med.id)} className="m6-row">
                <span className="grow">{String(med.name)}</span>
                <small>
                  {amountLabel(amount, String(med.unit ?? '정'))}
                  {left(med)}
                </small>
              </div>
            ))}
          </div>
        ))}
      {!ended && prnMeds.length > 0 && (
        <div className="card m6-card" data-testid="M6-prn">
          <div className="m6-head">
            <b className="grow">필요할 때만</b>
            {can && (
              <button className="mn-more" onClick={props.prn}>
                고치기 ›
              </button>
            )}
          </div>
          {prnMeds.map((m) => {
            const r = prnRules.find((x) => x.medication_id === m.id)
            const hint = [
              r?.max_per_day ? `하루 ${Number(r.max_per_day)}번까지` : '',
              r?.interval_hint_min ? `${Math.round(Number(r.interval_hint_min) / 60)}시간 간격` : '',
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <div key={String(m.id)} className="m6-row">
                <span className="grow">{String(m.name)}</span>
                <small>{hint}</small>
              </div>
            )
          })}
        </div>
      )}
      {ended && endedMeds.length === 0 && (
        <div className="empty">
          <Badge d={ICONS.pill} />
          <p className="sub">끝난 약이 없어요</p>
        </div>
      )}
      {ended &&
        bundles
          .filter((b) => endedMeds.some((m) => m.bundle_id === b.id))
          .map((b) => (
            <button key={String(b.id)} className="card m6-card m6-ended" onClick={() => props.open(String(b.id))}>
              <div className="m6-head">
                <b className="grow">{String(b.name)}</b>
                <span className="chev" aria-hidden>
                  ›
                </span>
              </div>
              {endedMeds
                .filter((m) => m.bundle_id === b.id)
                .map((m) => (
                  <div key={String(m.id)} className="m6-row">
                    <span className="grow">{String(m.name)}</span>
                    <small>{m.ends_date ? `${monthDay(String(m.ends_date))}까지` : ''}</small>
                  </div>
                ))}
            </button>
          ))}
      {supplyLine && !ended && (
        <p className="m6-supply" role="status">
          <b>{supplyLine}</b>
          {` · ${shortDate(addDays(today, supplyLeft!))}쯤 떨어져요 · 미리 받아 두세요`}
        </p>
      )}
      {pause && app.person && <PauseSheet person={app.person} onClose={() => setPause(false)} />}
      <Tabs on="M6" go={props.tab} />
    </>
  )
}

/** 앱 시각 표기(G-C2 '오전/오후 h:mm'). R-1220-04: 오전/오후 없이 '12:00'만 보이면 자정을 낮 12시로 읽음 */
function clock12(t: string): string {
  const [h, m] = t.split(':').map(Number)
  if (Number.isNaN(h)) return ''
  return ampmLabel(`${h}:${String(m ?? 0).padStart(2, '0')}`)
}

/** ½ 단위 양(1정 · ½정 · 1½정) */
function amountLabel(n: number, unit: string): string {
  const whole = Math.floor(n)
  const half = n - whole >= 0.5
  return whole === 0 && half ? `½${unit}` : `${whole}${half ? '½' : ''}${unit}`
}
