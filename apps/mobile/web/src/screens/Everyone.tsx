import { useEffect, useState } from 'react'
import { useApp } from '../app/context'
import { hhmm, localToDate } from '../app/time'
import { todayIso } from '../data/store'
import { joinDoses } from '../data/twins'
import { supply } from '../data/supply'
import type { Dose } from '../bridge/core'
import { byPlanned, countDone, done, nextDose, slotName } from './Dose'
import { now as nowMs } from '../app/clock'

/**
 * GM1 홈 · 전체 / GM6 내 약 · 전체(FR-SHR-009): 사람마다 카드 한 장. 걱정 소식(오늘 많이 아픔 · 지난 약 기록 없음)이
 * 있는 사람이 위. 카드를 누르면 그 사람 탭.
 */
export function Everyone(props: { kind: 'home' | 'meds' }) {
  const app = useApp()
  const [cards, setCards] = useState<
    { id: string; name: string; worry: string | null; line: string; times: string[] }[] | null
  >(null)
  useEffect(() => {
    let live = true
    ;(async () => {
      const today = todayIso()
      const now = nowMs()
      const out = []
      for (const p of app.persons) {
        const id = String(p.id)
        const doses = joinDoses(await app.store.doses(today, id).catch(() => [] as Dose[]))
        const recs = await app.store.select('symptom_record', { person_id: id, local_date: today })
        const hard = recs.filter((r) => Number(r.severity) >= 4)
        const missing = doses.filter(
          (d) => !done(d) && localToDate(d.movedAt ?? d.plannedAt).getTime() < now - 30 * 60_000,
        )
        const worry = hard.length
          ? `${String(hard[hard.length - 1].place_name)} · 많이 아파요`
          : missing.length
            ? `${slotName(missing[0])} 기록이 아직 없어요` // D-109: slotName에 '약'이 이미 들어 있음
            : null
        const nd = nextDose(doses)
        const sup = supply(
          await app.store.select('medication', { person_id: id }),
          await app.store.select('visit', { person_id: id }),
          today,
          undefined,
          await app.store.select('med_bundle', { person_id: id }),
          await app.store.select('schedule_item', { person_id: id }),
        ).line
        out.push({
          id,
          name: id === app.me ? '나' : String(p.display_name),
          worry,
          line: doses.length
            ? `오늘 약 ${countDone(doses)}${nd ? ` · 다음 ${slotName(nd)} ${hhmm(nd.movedAt ?? nd.plannedAt)}` : ''}${sup ? ` · ${sup}` : ''}`
            : '오늘 먹을 약 없음' + (sup ? ` · ${sup}` : ''),
          times: byPlanned(doses).map((d) => `${hhmm(d.plannedAt)} ${slotName(d)}`),
        })
      }
      // 걱정 있는 사람이 위, 나는 맨 뒤(와이어프레임 GM1)
      out.sort(
        (a, b) =>
          Number(Boolean(b.worry)) - Number(Boolean(a.worry)) || Number(a.id === app.me) - Number(b.id === app.me),
      )
      if (live) setCards(out)
    })()
    return () => {
      live = false
    }
  }, [app.store, app.persons, app.me, app.tick])
  if (!cards) return null
  return (
    <>
      <p className="sub">
        {props.kind === 'home' ? '걱정되는 소식이 있는 사람이 맨 위로 와요' : '오늘 약 시간표를 사람별로 봐요'}
      </p>
      {cards.map((c) => (
        <button key={c.id} className="card list-row everyone" onClick={() => app.setPerson(c.id)}>
          <strong>{c.name}</strong>
          {c.worry && <span className="pill on">{c.worry}</span>}
          <span className="sub">{props.kind === 'home' ? c.line : c.times.join(' · ') || '오늘 먹을 약 없음'}</span>
        </button>
      ))}
    </>
  )
}
