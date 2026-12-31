import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useApp, useRelationName, useRows } from '../app/context'
import { now as nowMs, nowDate } from '../app/clock'
import { josa } from '../app/josa'
import { hhmm, localDay, monthDay } from '../app/time'
import { ampmLabel } from '../app/timePick'
import type { Dose, Row } from '../bridge/core'
import { againOf, useLocalPref } from '../data/localPrefs'
import { answerAll, partsOf } from '../data/twins'
import { endPause, pauseName } from '../data/pauses'
import { minutesLabel } from '../data/settings'
import { todayIso } from '../data/store'
import { telHref } from '../data/tel'
import { ConsentPaused } from '../ui/ConsentPaused'
import { ICONS, Screen, Sheet, Tabs } from '../ui/kit'
import { Listen } from '../ui/Listen'
import { TimeSheet } from '../ui/TimeSheet'
import { TimingBand } from './Body'
import {
  answerable,
  byPlanned,
  done,
  dueAt,
  nextDose,
  slotName,
  takenAt,
  useDoseAnswer,
  useDoseMedText,
  useDoses,
  useTwinName,
  dosesUnknown,
} from './Dose'
import type { HomeProps } from './Home'
import { MovingLine } from '../ui/MovingLine'
import { LineSvg, useHasMeds, useNextVisit } from './HomeCards'
import { clearExceptions, PartialNote, useDoseMeds } from './Partial'
import { useActivePauses } from './Pause'
import { FamilyCallSheet, useFamilyPhones } from './Phones'
import { CIcon } from '../ui/colorIcons'

const WEEK = ['일', '월', '화', '수', '목', '금', '토']
export const clock = (iso: string) => ampmLabel(hhmm(iso))

/** 30초마다 다시 그려 약 시각이 되면 그 줄이 물음으로 바뀌게 */
export function useNow(): number {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000)
    return () => clearInterval(t)
  }, [])
  return nowMs()
}

/** 줄 아래 글. next: 다음에 울릴 약 */
function doseText(d: Dose, takenIso: string | null, next: boolean): string {
  if (d.status === 'taken') return takenIso ? `${clock(takenIso)}에 드셨어요` : '드셨어요'
  if (d.status === 'not_taken') return '안 드셨어요'
  if (d.status === 'postponed' && d.movedAt) return `${clock(d.movedAt)}에 다시 알려 드려요`
  return `${clock(d.plannedAt)}${next ? ' · 시간이 되면 알려 드려요' : ''}`
}

/**
 * E1 어르신 홈(명세 v4.97 · B4 v4.91): 오늘 약을 회차마다 한 줄씩. 시각이 된 약은 먹색 카드로 묻고(E1a),
 * 답하면 그 줄이 ✓(E1b) · 안 드셨어요(E1n)로 바뀐다. 고치기 → E9
 */
export function ElderHome(props: HomeProps) {
  const app = useApp()
  const now = useNow()
  const me = app.me ?? ''
  const doses = byPlanned(useDoses())
  const today = todayIso()
  const occ = useRows('dose_occurrence', { person_id: me, local_date: today })
  const takenOf = (d: Dose) => {
    const t = occ.find((o) => o.id === d.id)?.taken_at
    return t ? String(t) : null
  }
  const [fix, setFix] = useState<Dose | null>(null)
  const asking = doses.filter((d) => answerable(d, now))
  const next = nextDose(doses.filter((d) => dueAt(d) > now))
  const visit = useNextVisit()
  const day = nowDate()
  const title = `${monthLong(day)} ${WEEK[day.getDay()]}요일`
  const spoken = [
    title,
    ...doses.map((d) =>
      asking.includes(d)
        ? `${slotName(d)}, ${clock(d.plannedAt)}. 드셨어요?`
        : `${slotName(d)}, ${doseText(d, takenOf(d), d.id === next?.id)}`,
    ),
    ...(doses.length || dosesUnknown(doses) ? [] : ['오늘 먹을 약이 없어요']),
  ].join('. ')
  return (
    <Screen id="E1" className="elder" title={title} tabs right={<Listen text={spoken} testid="E1-listen" />}>
      <MovingLine testid="E1-moving" />
      {props.openTimer && <TimingBand open={props.openTimer} />}
      <ConsentPaused person={me} testid="E1-paused" open={props.consent} />
      {doses.length === 0 && !dosesUnknown(doses) && <NoDoses addMed={props.addMed} />}
      {doses.map((d) =>
        asking.includes(d) ? (
          <DueCard key={d.id} dose={d} missed={asking.indexOf(d) < asking.length - 1} />
        ) : (
          <DoseLine
            key={d.id}
            dose={d}
            text={doseText(d, takenOf(d), d.id === next?.id)}
            next={d.id === next?.id}
            fix={() => setFix(d)}
          />
        ),
      )}
      <button className="btn eld-btn strong" data-testid="E1-sick" onClick={() => props.go('symptom')}>
        <LineSvg d={ICONS.person} />
        몸이 불편해요
      </button>
      <CallFamily person={me} edit={() => props.go('phones')} />
      {visit.next && asking.length === 0 && (
        <VisitLine visit={visit.next} today={visit.today} open={() => props.sheet?.(String(visit.next!.id))} />
      )}
      {fix && (
        <FixSheet
          dose={fix}
          row={occ.find((o) => o.id === fix.id)}
          text={doseText(fix, takenOf(fix), false)}
          onClose={() => setFix(null)}
        />
      )}
      <Tabs on="H1" go={props.tab} />
    </Screen>
  )
}

const monthLong = (d: Date) => `${d.getMonth() + 1}월 ${d.getDate()}일`

/** 줄 제목: 같은 때 약 묶음이 둘이면 이름을 붙여 가린다 */
export function useDoseTitle(dose: Dose): string {
  const twin = useTwinName(dose, useDoseMeds(dose))
  return `${slotName(dose)}${twin ? ` · ${twin}` : ''}`
}

/** 답한 줄 · 아직 시각이 안 된 줄 */
function DoseLine(props: { dose: Dose; text: string; next: boolean; fix: () => void }) {
  const { dose } = props
  const title = useDoseTitle(dose)
  const answered = done(dose)
  return (
    <div className="eld-card eld-row" data-testid="E1-dose">
      {dose.status === 'taken' ? (
        <span className="eld-ok" aria-hidden>
          ✓
        </span>
      ) : answered ? (
        <span className="eld-no" aria-hidden>
          –
        </span>
      ) : (
        <span className={props.next ? 'eld-clock soon' : 'eld-clock'}>
          <CIcon name="clock" className="cic-36" />
        </span>
      )}
      <span className="grow">
        <b>{title}</b>
        <small>
          {props.text}
          <PartialNote dose={dose} />
        </small>
      </span>
      {answered && (
        <button className="btn eld-fix" data-testid="E1-fix" aria-label={`${title} 고치기`} onClick={props.fix}>
          고치기
        </button>
      )}
    </div>
  )
}

/** E1a 약 시각이 된 줄: 먹었어요 · 15분 뒤에(설정의 다시 알림 간격) · 안 먹어요 */
function DueCard(props: { dose: Dose; missed: boolean }) {
  const { dose } = props
  const title = useDoseTitle(dose)
  const meds = useDoseMedText(dose)
  const [again] = useLocalPref('again_min')
  const minutes = againOf(again)
  const say = useDoseAnswer(dose, nowDate())
  // 빠르게 두 번 눌러도 답은 하나
  const last = useRef(0)
  const once = (f: () => void) => () => {
    if (Date.now() - last.current < 1000) return
    last.current = Date.now()
    f()
  }
  return (
    <div className="eld-due" data-testid="E1a-due">
      <b>{title} 드셨어요?</b>
      <small>
        {clock(dose.plannedAt)}
        {meds ? ` · ${meds}` : ''}
      </small>
      {props.missed && <small data-testid="E1a-missed">기록이 아직 없어요</small>}
      <button className="btn eld-yes" data-testid="E1a-taken" onClick={once(say.taken)}>
        먹었어요
      </button>
      <div className="eld-two">
        <button className="btn" data-testid="E1a-later" onClick={once(() => say.laterBy(minutes))}>
          <LineSvg d={ICONS.clock} />
          {minutesLabel(minutes)} 뒤에
        </button>
        <button className="btn" data-testid="E1a-skip" onClick={once(say.skip)}>
          안 먹어요
        </button>
      </div>
    </div>
  )
}

/** 오늘 약이 없을 때: 쉬는 중 · 등록한 약 없음 · 오늘은 없음 */
function NoDoses(props: { addMed: () => void }) {
  const app = useApp()
  const has = useHasMeds()
  const today = todayIso()
  const bundles = useRows('med_bundle', { person_id: app.me })
  const pauses = useActivePauses(app.me)
  // D-1226-70: 약 · 쉬기를 아직 못 읽었으면 '적은 약이 없어요 [약 추가]'라고 하지 않는다
  if (has === null || !pauses) return null
  const pause = pauses.find((p) => String(p.starts_date) <= today)
  const [text, label, run] = pause
    ? [
        `${pauseName(pause, bundles)} 알림을 ${monthDay(String(pause.ends_date))}까지 쉬어요`,
        '그만 쉬기',
        () => void endPause(app.store, pause, today).then(app.bump),
      ]
    : has
      ? ['오늘 먹을 약이 없어요']
      : ['아직 적은 약이 없어요', '약 추가', props.addMed]
  return (
    <div className="eld-card eld-empty" data-testid="E1-empty">
      <b>{text as string}</b>
      {label && (
        <button className="btn eld-btn" data-testid="E1-empty-go" onClick={run as () => void}>
          {label as string}
        </button>
      )}
    </div>
  )
}

/**
 * [딸에게 전화]: 급할 때 걸 번호(X7a). 하나면 바로, 둘부터는 고르는 창(X7b), 없으면 번호 적는 화면으로.
 * 연결된 가족도 번호도 없으면 보이지 않는다
 */
export function CallFamily(props: { person: string; edit: () => void; testid?: string; primary?: boolean }) {
  const list = useFamilyPhones(props.person)
  const family = useRows('care_link', { person_id: props.person }).filter(
    (l) => l.guardian_id && l.guardian_id !== props.person && !l.deleted_at,
  )
  const [pick, setPick] = useState(false)
  if (!list || (!list.length && !family.length)) return null
  const who = list.length === 1 ? list[0].name : list.length === 0 && family.length === 1 ? family[0].guardian_name : ''
  const testid = props.testid ?? 'E1-call'
  const cls = props.primary ? 'btn eld-btn primary' : 'btn eld-btn'
  const label: ReactNode = (
    <>
      <LineSvg d={ICONS.call} />
      {String(who || '가족')}에게 전화
    </>
  )
  if (list.length === 1)
    return (
      <a className={cls} data-testid={testid} href={telHref(list[0].tel) ?? undefined}>
        {label}
      </a>
    )
  return (
    <>
      <button className={cls} data-testid={testid} onClick={list.length ? () => setPick(true) : props.edit}>
        {label}
      </button>
      {pick && <FamilyCallSheet person={props.person} list={list} onClose={() => setPick(false)} edit={props.edit} />}
    </>
  )
}

function VisitLine(props: { visit: Row; today: boolean; open: () => void }) {
  const day = localDay(props.visit.starts_at)
  const at = new Date(`${day}T00:00`)
  const left = Math.round((Date.parse(day) - Date.parse(todayIso())) / 86_400_000)
  return (
    <button className="eld-card eld-visit" data-testid="E1-visit" onClick={props.open}>
      <b className="grow">
        진료 {monthLong(at)} ({WEEK[at.getDay()]})
      </b>
      <span>{props.today ? '오늘' : `${left}일 남음`} ›</span>
    </button>
  )
}

/** E9 약 기록 고치기 창 */
function FixSheet(props: { dose: Dose; row: Row | undefined; text: string; onClose: () => void }) {
  const app = useApp()
  const { dose, row } = props
  const relation = useRelationName(app.me)
  const [time, setTime] = useState(false)
  const took = dose.status === 'taken'
  // 가족이 대신 적은 줄이면 그 가족(부르는 말)
  const proxy = row?.entered_via === 'guardian' && row.entered_by && row.entered_by !== app.me ? row.entered_by : null
  const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const now = hm(nowDate())
  if (time)
    return (
      <TimeSheet
        title="언제 드셨어요?"
        sub={`지금(${ampmLabel(now)})보다 뒤 시각은 못 골라요`}
        value={took && row?.taken_at ? hhmm(String(row.taken_at)) : now}
        max={now}
        onClose={() => setTime(false)}
        onPick={async (t) => {
          const at = new Date(`${todayIso()}T${t}`)
          await takenAt(app.store, dose, at.toISOString(), app.me ?? undefined, app.me)
          app.bump()
          props.onClose()
        }}
      />
    )
  return (
    <Sheet title={`${slotName(dose)} 기록`} onClose={props.onClose} screenId="E9" className="eld-sheet">
      <p className="eld-now">
        <span className={took ? 'eld-ok' : 'eld-no'} aria-hidden>
          {took ? '✓' : '–'}
        </span>
        {props.text}
      </p>
      <p className="eld-by">{proxy ? `${josa(relation(String(proxy)), '가')} 대신 기록했어요` : '내가 기록했어요'}</p>
      <button className="btn eld-btn" data-testid="E9-time" onClick={() => setTime(true)}>
        {took ? '먹은 시각 고치기' : '먹었어요로 바꾸기'}
      </button>
      {took && (
        <button
          className="btn eld-btn"
          data-testid="E9-not"
          onClick={async () => {
            await answerAll(app.store, dose, 'not_taken', { personId: app.me ?? undefined, dose, me: app.me })
            for (const d of partsOf(dose)) await clearExceptions(app.store, d.id)
            app.bump()
            props.onClose()
          }}
        >
          안 먹었어요로 바꾸기
        </button>
      )}
      <button className="btn primary" data-testid="E9-close" onClick={props.onClose}>
        닫기
      </button>
    </Sheet>
  )
}
