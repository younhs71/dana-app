import { isPainCheck } from '../data/painCheck'
import { isMediaNote } from '../data/symptomMedia'
import { useState } from 'react'
import { oneAlertEach } from '../data/reads'
import { Sheet } from '../ui/kit'
import { ProxyOff } from '../ui/ProxyOff'
import { nameOf, RECENT, useApp, useCanWrite, useRows, useWriteState } from '../app/context'
import { now as nowMs } from '../app/clock'
import { josa } from '../app/josa'
import { hhmm, localToDate } from '../app/time'
import { todayIso } from '../data/store'
import { supply } from '../data/supply'
import { done, dosesUnknown, slotName, useDoses } from './Dose'
import { ProxySheet, useRisk } from './KidRoom'
import { ConsentPaused } from '../ui/ConsentPaused'

/**
 * GM2 보호자 홈 · 사람 탭(와이어프레임 B4 v4.5, 여러 명을 챙길 때): 한 사람만 보는 홈.
 * 걱정 카드(아주 많이 아픔 → 그 사람 방) · 오늘 약 줄(지난 회차는 '대신 적기' → F3b) · 네 칸(방 · 지난 기록 · 약 남은 양 · 폰 설정).
 */
export function GuardianHome(props: {
  openRoom: () => void
  records: () => void
  meds: () => void
  phone: () => void
}) {
  const app = useApp()
  const kid = app.person!
  const name = nameOf(app.persons, kid)
  const subject = app.persons.find((p) => p.id === kid)
  const links = useRows('care_link', { person_id: kid })
  const call =
    String(links.find((l) => l.guardian_id === app.me && !l.deleted_at)?.guardian_name ?? '') ||
    nameOf(app.everybody, app.me)
  const doses = useDoses()
  const occ = useRows('dose_occurrence', { person_id: kid, local_date: todayIso() })
  const msgs = oneAlertEach(
    [...useRows('chat_message', { person_id: kid }, 'created_at desc', RECENT)].reverse(),
    app.me,
  ).filter((m) => !isMediaNote(m) && !isPainCheck(m))
  const pains = useRows('symptom_record', { person_id: kid, local_date: todayIso() })
  const { risk, riskPlace, riskWord, before } = useRisk(msgs, pains)
  const meds = useRows('medication', { person_id: kid })
  const visits = useRows('visit', { person_id: kid })
  const bundles = useRows('med_bundle', { person_id: kid })
  const kidItems = useRows('schedule_item', { person_id: kid })
  const { left } = supply(meds, visits, todayIso(), undefined, bundles, kidItems)
  const [proxy, setProxy] = useState<string | null>(null)
  // 명세 C1: 대신 적기 버튼은 '대신 적기'가 켜진 보호자에게만(D-1226-28)
  const can = useCanWrite(kid)

  const line = (id: string) => {
    const o = occ.find((x) => x.id === id)
    const when = o?.taken_at ? `${hhmm(String(o.taken_at))} ` : ''
    if (o?.status === 'not_taken') return `${when}안 먹어요`
    if (o?.entered_by && o.entered_by !== kid) return `${when}${josa(call, '가')} 대신 적었어요`
    return `${when}${josa(name, '가')} 먹었어요`
  }

  return (
    <div className="gm2" data-testid="GM2">
      {/* 동의문구 v4.0 3장: 환자가 기록 나눔을 멈췄으면 옛 기록만 보인다는 한 줄 */}
      <ConsentPaused person={kid} testid="GM2-paused" />
      {risk && (
        <div className="risk-card" role="alert" data-testid="GM2-risk">
          <b>
            {[riskPlace?.name, riskWord].filter(Boolean).join(' · ')} · {hhmm(String(risk.created_at))}
          </b>
          {before && <small>{before.replace(/^ · /, '')}</small>}
          <button className="btn" onClick={props.openRoom}>
            {name} 방에서 보기
          </button>
        </div>
      )}
      <div className="nc-box">
        {doses.length === 0 && !dosesUnknown(doses) && <p className="nc-row sub">오늘 먹을 약이 없어요</p>}
        {doses.map((d) => {
          const past = localToDate(d.movedAt ?? d.plannedAt).getTime() <= nowMs()
          return (
            <div key={d.id} className="nc-row">
              <b>{slotName(d).replace(/ 약$/, '')}</b>
              <span className="grow">
                {done(d) ? line(d.id) : past ? `${hhmm(d.plannedAt)} · 기록이 아직 없어요` : hhmm(d.plannedAt)}
              </span>
              {!done(d) && past && can && (
                <button className="nc-fix" data-testid="GM2-proxy" onClick={() => setProxy(d.id)}>
                  대신 적기
                </button>
              )}
            </div>
          )
        })}
      </div>
      <div className="gm2-tiles">
        <button className="gm2-tile" data-testid="GM2-room" onClick={props.openRoom}>
          <b>{name} 방</b>
          <small>대화 보기</small>
        </button>
        <button className="gm2-tile" data-testid="GM2-records" onClick={props.records}>
          <b>지난 기록</b>
          <small>증상 · 약</small>
        </button>
        <button className="gm2-tile" data-testid="GM2-meds" onClick={props.meds}>
          <b>약 남은 양</b>
          <small>{left ? `${left}일치` : '약 보기'}</small>
        </button>
        {subject?.phone_kind === 'child' ? (
          <button className="gm2-tile" data-testid="GM2-phone" onClick={props.phone}>
            <b>{name} 폰 설정</b>
            <small>알림 · 목소리</small>
          </button>
        ) : (
          <span />
        )}
      </div>
      {proxy && (
        <ProxySheet kid={kid} kidName={name} call={call} doses={doses} doseId={proxy} onClose={() => setProxy(null)} />
      )}
    </div>
  )
}

/**
 * GR1 ＋기록 · 누구 기록할까요?(보호자 폰): 사람을 고르면 다른 사람은 상태기록 시트(F3b와 같은 부품 + 아픈 곳),
 * 나는 아픈 곳 빠른 기록(S1).
 */
export function WhoRecord(props: { onClose: () => void; symptom: () => void }) {
  const app = useApp()
  const [who, setWho] = useState<string | null>(null)
  const links = useRows('care_link', {})
  const callOf = (id: string) =>
    String(links.find((l) => l.person_id === id && l.guardian_id === app.me && !l.deleted_at)?.guardian_name ?? '') ||
    nameOf(app.everybody, app.me)
  const anyCall = callOf(String(app.persons.find((p) => p.id !== app.me)?.id ?? ''))
  if (who) return <ProxyFor call={callOf(who)} onClose={props.onClose} onPain={props.symptom} />
  return (
    <Sheet title="누구 기록할까요?" onClose={props.onClose} screenId="GR1" closeX>
      <p className="sub">보호자가 적은 기록은 &lsquo;{josa(anyCall, '가')} 대신&rsquo;으로 남아요</p>
      {[...app.persons]
        .sort((a, b) => Number(a.id === app.me) - Number(b.id === app.me))
        .map((p) => {
          const id = String(p.id)
          const me = id === app.me
          const name = me ? '나' : String(p.display_name)
          return (
            <button
              key={id}
              className="gm2-tile gr1-row"
              data-testid={`GR1-${me ? 'me' : id}`}
              onClick={() => {
                app.setPerson(id)
                if (me) props.symptom()
                else setWho(id)
              }}
            >
              <span className="face name">{name.slice(0, 2)}</span>
              <span className="grow">
                <b>{name}</b>
                <small>{me ? '내 아픈 곳 · 몸 상태' : '약 · 아픈 곳 · 상태 대신 적기'}</small>
              </span>
              ›
            </button>
          )
        })}
    </Sheet>
  )
}

function ProxyFor(props: { call: string; onClose: () => void; onPain: () => void }) {
  const app = useApp()
  const doses = useDoses()
  const kid = app.person!
  if (useWriteState(kid) === 'no') return <ProxyOff onClose={props.onClose} />
  return (
    <ProxySheet
      kid={kid}
      kidName={nameOf(app.persons, kid)}
      call={props.call}
      doses={doses}
      onClose={props.onClose}
      onPain={props.onPain}
    />
  )
}
