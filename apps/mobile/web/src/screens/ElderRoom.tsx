import { useRef, useState, type ReactNode } from 'react'
import { useRelationName } from '../app/context'
import { sev } from '../app/time'
import { nowDate } from '../app/clock'
import { josa } from '../app/josa'
import { wasHurt } from '../app/placeWords'
import type { Dose, Row } from '../bridge/core'
import { againOf, useLocalPref } from '../data/localPrefs'
import { byOther } from '../data/recordLines'
import { asksAfter, BETTER, STILL, type ElderAsk } from '../data/elderCheck'
import { riskSent, type Family } from '../data/riskNews'
import { minutesLabel, setting } from '../data/settings'
import { ICONS } from '../ui/kit'
import { Say } from '../ui/yeonami'
import { slotName, useDoseAnswer, useDoseMedText } from './Dose'
import type { Past } from './PastDose'
import { clock, useDoseTitle } from './ElderHome'
import { LineSvg, ThanksSheet, useGuardians } from './HomeCards'

/** 어르신 대화방(명세 E2 · E2b)의 부품. 대화 줄을 모으고 차례를 정하는 일은 ChatRoom이 함께 맡는다 */

/** 말풍선 옆 시각: '오후 1:10'(희성님 12/28, 오전 · 오후를 붙임) */
export const Stamp = (props: { at: unknown }) => (
  <span className="stamp">{props.at ? sayClock(String(props.at)) : ''}</span>
)

/** 말 속의 시각: '오후'와 '6:30'이 두 줄로 갈라지지 않게 */
export const sayClock = (iso: string) => clock(iso).replace(' ', '\u00a0')

/** 내가 한 말(오른쪽) */
export function Mine(props: { at: unknown; children: ReactNode }) {
  return (
    <div className="msg-row me">
      <div className="bubble me">{props.children}</div>
      <Stamp at={props.at} />
    </div>
  )
}

/** 가족이 한 말(왼쪽, 동그라미 안에 부르는 말) */
export function FamilySays(props: { who: string; at: unknown; children: ReactNode }) {
  return (
    <div className="msg-row">
      <span className="eld-who" aria-hidden>
        {props.who.slice(0, 2)}
      </span>
      <div className="bubble" aria-label={`${josa(props.who, '가')} 보낸 말`}>
        {props.children}
      </div>
      <Stamp at={props.at} />
    </div>
  )
}

/** 물음에 쓰는 말: '점심 약을 모두 드셨어요?' */
export const doseAsk = (title: string) => `${josa(title, '를')} 모두 드셨어요?`

/** 약 물음과 내 답. 답 단추는 아래 줄(ElderDoseFoot)에 있다 */
export function ElderDose(props: { dose: Dose; row: Row | undefined }) {
  const { dose, row } = props
  const title = useDoseTitle(dose)
  const meds = useDoseMedText(dose)
  const relation = useRelationName(String(row?.person_id ?? '') || null)
  const by = row ? byOther(row.entered_by, String(row.person_id), relation) : ''
  const answered = dose.status === 'taken' ? '먹었어요' : dose.status === 'not_taken' ? '안 먹어요' : ''
  const at = dose.status === 'taken' ? row?.taken_at : row?.updated_at
  return (
    <>
      <Say stamp={<Stamp at={dose.plannedAt} />}>
        {doseAsk(title)}
        {meds && <b data-testid="E2-meds">{meds}</b>}
      </Say>
      {answered &&
        (by ? (
          <p className="pill-note">
            {title} · {answered}
            {by}
          </p>
        ) : (
          <Mine at={at ?? dose.plannedAt}>{answered}</Mine>
        ))}
      {dose.status === 'postponed' && dose.movedAt && <Say>{sayClock(dose.movedAt)}에 다시 알려 드릴게요</Say>}
    </>
  )
}

/** 지난 날에 답한 약(D-1231-01): 물음과 답만. 약 이름은 그날 회차마다 읽어야 해 넣지 않는다 */
export function ElderPast(props: Past) {
  const { dose, row } = props
  const relation = useRelationName(String(row.person_id))
  const by = byOther(row.entered_by, String(row.person_id), relation)
  const title = slotName(dose)
  const answered = `${dose.status === 'taken' ? '먹었어요' : '안 먹어요'}${props.partial ? ' · 일부만' : ''}`
  const at = (dose.status === 'taken' ? row.taken_at : row.updated_at) ?? dose.plannedAt
  return (
    <>
      <Say stamp={<Stamp at={dose.plannedAt} />}>{doseAsk(title)}</Say>
      {by ? (
        <p className="pill-note">
          {title} · {answered}
          {by}
        </p>
      ) : (
        <Mine at={at}>{answered}</Mine>
      )}
    </>
  )
}

/** 기록 뒤 여쭤볼 때: '30분 뒤와 1시간 뒤에 다시 여쭤볼게요', 이어 적은 기록이면 '오후 3:05에 한 번 더 여쭤볼게요' */
export function againText(record: Row, me: string, records: Row[], msgs: Row[]): string {
  const { times, first } = asksAfter(record, me, records, msgs)
  if (!times.length) return ''
  if (first)
    return `${setting('elder_recheck_choices')
      .map((m) => `${minutesLabel(m)} 뒤`)
      .join('와 ')}에 다시 여쭤볼게요`
  return `${sayClock(new Date(times[0]).toISOString())}에 한 번 더 여쭤볼게요`
}

/** E2r 물음 말: '아까 머리가 아프셨죠. 지금은 좀 어떠세요?' */
export const painAskText = (record: Row) => `${wasHurt(String(record.place_name))} 지금은 좀 어떠세요?`

const PainSay = (props: { record: Row; at: unknown }) => (
  <Say stamp={<Stamp at={props.at} />}>
    {wasHurt(String(props.record.place_name))}
    <br />
    지금은 좀 어떠세요?
  </Say>
)

/** 답한 물음(물음과 답) */
export function ElderPainAnswer(props: { record: Row; at: unknown; answer: string }) {
  return (
    <div className="chat-flow" data-testid="E2r-answered">
      <PainSay record={props.record} at={props.at} />
      <Mine at={props.at}>{props.answer}</Mine>
    </div>
  )
}

/** 답을 기다리는 물음. 단추는 아래 줄(ElderPainFoot) */
export const ElderPainAsk = (props: { ask: ElderAsk }) => (
  <PainSay record={props.ask.record} at={new Date(props.ask.at).toISOString()} />
)

/** E2r 아래 줄 */
export function ElderPainFoot(props: { onAnswer: (better: boolean) => Promise<void> }) {
  const busy = useRef(false)
  const say = (better: boolean) => () => {
    if (busy.current) return
    busy.current = true
    void props.onAnswer(better).finally(() => (busy.current = false))
  }
  return (
    <div className="room-foot eld-foot" role="group" aria-label="지금 어떠신지 답하기">
      <button className="btn eld-btn primary" data-testid="E2r-better" onClick={say(true)}>
        {BETTER}
      </button>
      <button className="btn eld-btn" data-testid="E2r-still" onClick={say(false)}>
        {STILL}
      </button>
    </div>
  )
}

/** 내가 적은 아픈 곳과 여남이 답: 가족에게 알렸으면 확인했는지까지(S5e [확인했어요]가 여기에도 보인다) */
export function ElderPain(props: { record: Row; family: Family; again: string; msgs: Row[] }) {
  const { record, family } = props
  const sent = riskSent(props.msgs, record.id)
  const news = sent.seen.length
    ? `${josa(family.nameOf(sent.seen), '가')} 확인했어요`
    : sent.to.length
      ? `${family.nameOf(sent.to)}에게 알림을 보냈어요`
      : ''
  return (
    <div className="chat-flow" data-testid="E2-pain">
      <Mine at={record.created_at}>
        {String(record.place_name)} · {sev(record)}
      </Mine>
      <Say stamp={<Stamp at={record.created_at} />}>
        기록했어요{props.again && `. ${props.again}`}
        {news && <b>{news}</b>}
      </Say>
    </div>
  )
}

/** E2 아래 줄: 먹었어요 · 15분 뒤에(설정의 다시 알림 간격) · 안 먹어요. 밀린 약이 둘부터는 어느 약인지 먼저 적는다 */
export function ElderDoseFoot(props: { dose: Dose; many: boolean }) {
  const { dose } = props
  const title = useDoseTitle(dose)
  const [again] = useLocalPref('again_min')
  const minutes = againOf(again)
  const say = useDoseAnswer(dose, nowDate())
  // 빠르게 두 번 눌러도 답은 하나(다음 약으로 넘어간 단추가 이어서 눌리지 않게)
  const last = useRef(0)
  const once = (f: () => void) => () => {
    if (Date.now() - last.current < 1000) return
    last.current = Date.now()
    f()
  }
  return (
    <div className="room-foot eld-foot" role="group" aria-label={`${title} 답하기`}>
      {props.many && (
        <p className="eld-hint" data-testid="E2-which">
          {title}({clock(dose.plannedAt)})에 답해 주세요
        </p>
      )}
      <button className="btn eld-btn primary" data-testid="E2-taken" onClick={once(say.taken)}>
        먹었어요
      </button>
      <button className="btn eld-btn" data-testid="E2-later" onClick={once(() => say.laterBy(minutes))}>
        <LineSvg d={ICONS.clock} />
        {minutesLabel(minutes)} 뒤에 알려 줘요
      </button>
      <button className="btn eld-btn" data-testid="E2-skip" onClick={once(say.skip)}>
        안 먹어요
      </button>
    </div>
  )
}

/** E2b 답할 물음이 없을 때: 몸이 불편해요 · 가족에게 고마움(이어진 가족이 있을 때만) */
export function ElderQuietFoot(props: { sick: () => void }) {
  const family = useGuardians()
  const [thanks, setThanks] = useState(false)
  const name = (family.length === 1 && String(family[0].guardian_name ?? '')) || '가족'
  return (
    <div className="room-foot eld-foot">
      <button className="btn eld-btn strong" data-testid="E2b-sick" onClick={props.sick}>
        <LineSvg d={ICONS.person} />
        몸이 불편해요
      </button>
      {family.length > 0 && (
        <button className="btn eld-btn" data-testid="E2b-thanks" onClick={() => setThanks(true)}>
          {name}에게 고마움 보내기
        </button>
      )}
      {thanks && <ThanksSheet name={name} onClose={() => setThanks(false)} />}
    </div>
  )
}
