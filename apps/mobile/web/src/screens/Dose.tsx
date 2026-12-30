import { writeLine } from '../data/recordLines'
import { liveItems } from '../data/medDraft'
import { askedItems } from '../data/medPeriod'
import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { nameOf, useApp, useRelationName, useRows, useWriterName, useWriteState } from '../app/context'
import { addDays, hhmm, localToDate } from '../app/time'
import { josa } from '../app/josa'
import type { Dose, Row } from '../bridge/core'
import { SLOT_LABEL } from '../data/planner'
import { todayIso, type AnswerOpts } from '../data/store'
import { movePending } from '../data/transfers'
import { earlyMs, minutesLabel, snoozeDefault, useSetting } from '../data/settings'
import { ICONS, Sheet } from '../ui/kit'
import { TimeSheet } from '../ui/TimeSheet'
import { ampmLabel } from '../app/timePick'
import { Say } from '../ui/yeonami'
import { nowDate } from '../app/clock'
import { clearExceptions, partialLine, PartialSheet, useAskedMeds, useDoseMeds } from './Partial'

/** 아직 한 번도 못 읽은 회차 목록. 이어 쓴 직후(옛 앱은 받는 동안 늘) 폰 DB 읽기는 받기(서버) 뒤에 서므로 수십 초 걸릴 수 있다 */
const UNREAD: Dose[] = []
const NONE: Dose[] = []
/** 약이 있는지 아직 모르는가: 못 읽었거나, 이어 쓴 기록을 받는 중이라 비어 있다. 이때 '약이 없어요' · 0/0으로 말하지 않는다 */
export const dosesUnknown = (doses: Dose[]) => doses === UNREAD || (doses.length === 0 && movePending())

/** 오늘 회차 읽기(네이티브 계산값 + 기록 상태). 쓰고 나면(bump) 다시 */
export function useDoses(date?: string): Dose[] {
  const { store, person, tick } = useApp()
  const [doses, setDoses] = useState<Dose[]>(UNREAD)
  // D-101: 약 · 일정이 바뀌면(이 폰에서 넣었든 받아 왔든) 다시 센다
  const plan = useRows('dose_schedule', person ? { person_id: person } : null)
  const planKey = plan.map((r) => `${r.id}:${r.version ?? ''}:${r.deleted_at ?? ''}`).join(',')
  // D-101: 앱을 켠 채 날이 바뀌거나 앱으로 돌아오면 다시 센다
  const [day, setDay] = useState(todayIso())
  // D-643-01: 앱으로 돌아오면 날이 같아도 다시 읽는다(덮어 설치 직후 첫 읽기가 비었으면 그대로 남던 것)
  const [again, setAgain] = useState(0)
  useEffect(() => {
    const check = () => setDay(todayIso())
    const back = () => {
      check()
      if (document.visibilityState === 'visible') setAgain((n) => n + 1)
    }
    const id = setInterval(check, 60_000)
    document.addEventListener('visibilitychange', back)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', back)
    }
  }, [])
  const livePlan = plan.some((r) => !r.deleted_at)
  useEffect(() => {
    if (!person) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    // D-101: 저장 직후 폰이 일정을 다시 짜는 동안 읽기가 실패하면 잠깐 뒤 다시.
    // D-643-01: 덮어 설치 직후(폰이 일정 · 알람을 다시 짜고 받아 오는 동안)는 더 길게 — 1.5초부터 늘려 여섯 번까지.
    // 일정이 있는데 오늘 약이 비어 오면 두 번 더 확인한다(그날 약이 정말 없으면 같은 빈 값)
    const waits = [1500, 3000, 5000, 8000, 12000, 20000]
    const load = (fail: number, empty: number) =>
      store
        .doses(date ?? day, person)
        .then((d) => {
          if (!live) return
          setDoses(d)
          if (d.length === 0 && livePlan && empty < 2)
            timer = setTimeout(() => void load(fail, empty + 1), waits[empty + 1])
        })
        .catch(() => {
          if (!live) return
          if (fail < waits.length) timer = setTimeout(() => void load(fail + 1, empty), waits[fail])
          else setDoses((d) => (d === UNREAD ? [] : d))
        })
    void load(0, 0)
    return () => {
      live = false
      if (timer) clearTimeout(timer)
    }
  }, [store, person, date, day, tick, planKey, again, livePlan])
  // 볼 사람이 없으면 읽을 것도 없다(못 읽은 것이 아님)
  return !person && doses === UNREAD ? NONE : doses
}

/**
 * 약 알람이 울린 회차. 밤늦은 약을 미루거나 다시 물으면 자정을 넘겨 울리고, 자정 바로 뒤의 약은 미리 울릴 수 있다 →
 * 오늘([today])에 없으면 어제와 내일에서 찾는다(폰의 DoseActions.find와 같은 범위). [gone] 모두 읽었는데 없다
 */
export function useRungDose(id: string | null, today: Dose[]): { dose: Dose | undefined; gone: boolean } {
  const { store, person } = useApp()
  const [beside, setBeside] = useState<Dose[] | null>(null)
  const [fail, setFail] = useState(0)
  const here = today.find((d) => d.id === id)
  const look = Boolean(id && person && !here && today !== UNREAD)
  useEffect(() => {
    if (!look || !person) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    Promise.all([-1, 1].map((n) => store.doses(addDays(todayIso(), n), person)))
      .then((r) => live && setBeside(r.flat()))
      .catch(() => {
        if (live && fail < 5) timer = setTimeout(() => setFail(fail + 1), 2000)
      })
    return () => {
      live = false
      if (timer) clearTimeout(timer)
    }
  }, [look, store, person, id, today, fail])
  const dose = here ?? beside?.find((d) => d.id === id)
  return { dose, gone: look && beside !== null && !dose }
}

export function slotName(d: Pick<Dose, 'slot'> & Partial<Pick<Dose, 'plannedAt'>>): string {
  if (d.slot) return `${SLOT_LABEL[d.slot]} 약`
  // I-022: 직접 정한 시각의 회차는 그 때(새벽·아침·낮·저녁)로 — '13:30 약' 대신 '낮 약'
  if (d.plannedAt) {
    const h = Number(hhmm(d.plannedAt).split(':')[0])
    return `${h < 5 ? '새벽' : h < 11 ? '아침' : h < 17 ? '낮' : h < 21 ? '저녁' : '밤'} 약`
  }
  return '약'
}

/**
 * I-050: 같은 때(같은 이름 · 같은 시각)에 묶음이 둘 이상이면 카드 제목 뒤에 묶음 이름(없으면 약 이름).
 * 하나뿐이면 빈 값 — 제목은 지금처럼 '아침 약 · 8:00'.
 */
export function useTwinName(dose: Dose, meds: { name: string }[]): string {
  const doses = useDoses(dose.plannedAt.slice(0, 10))
  const bundle = useRows('med_bundle', { id: dose.bundleId })[0]
  const twin = doses.some(
    (d) =>
      d.id !== dose.id &&
      d.bundleId !== dose.bundleId &&
      slotName(d) === slotName(dose) &&
      hhmm(d.plannedAt) === hhmm(dose.plannedAt),
  )
  if (!twin) return ''
  return String(bundle?.name || meds.map((m) => m.name).join(' · ') || '')
}

/** 그 회차에 든 약 수 · 한 번 양("2가지 · 한 번에 1정씩"). amount=false면 약 수만(홈 '다음 약' 카드, 희성님 12/27) */
export function useDoseLine(d: Dose | undefined, amount = true): string {
  const all = useRows('schedule_item', d ? { schedule_id: d.scheduleId } : null)
  const meds = useRows('medication', d ? {} : null) // D-1226-53: 묶음이 다른 약도 같은 일정에 있다
  const bundles = useRows('med_bundle', d ? {} : null)
  const pauses = useRows('med_pause', d ? {} : null)
  const day = d?.plannedAt.slice(0, 10) ?? ''
  const items = d ? askedItems(liveItems(all, meds, day), meds, bundles, pauses, day) : all
  if (!d || items.length === 0) return ''
  const amounts = items.map((i) => {
    const m = meds.find((x) => x.id === i.medication_id)
    return `${Number(i.amount ?? m?.amount ?? 1)}${String(m?.unit ?? '정')}`
  })
  const same = amounts.every((a) => a === amounts[0])
  return `${items.length}가지${amount && same ? ` · 한 번에 ${amounts[0]}씩` : ''}`
}

/** 어르신 화면: 약 이름과 양을 그대로('A약 1정 · B약 1정') */
export function useDoseMedText(d: Dose): string {
  return useAskedMeds(d)
    .map(
      ({ item, med }) =>
        `${String(med?.name ?? '약')} ${Number(item.amount ?? med?.amount ?? 1)}${String(med?.unit ?? '정')}`,
    )
    .join(' · ')
}

export const done = (d: Dose) => d.status === 'taken' || d.status === 'not_taken'

/**
 * I-031: 이미 '먹었어요'인 회차의 시각만 고칠 때는 먹은 시각만 바꾼다 — 처음 적은 사람(entered_by·entered_via)은
 * 그대로(아이가 직접 누른 기록이 '엄마가 대신'으로 바뀌지 않게). 고친 사람은 updated_by에 남는다.
 * 아직 답이 없거나 '안 먹어요'였으면 보통 답하기(store.answer).
 */
export async function takenAt(
  store: {
    select: (t: string, w?: Record<string, unknown>) => Promise<Row[]>
    write: (t: string, r: Record<string, unknown>) => Promise<unknown>
    answer: (id: string, a: 'taken', o: AnswerOpts) => Promise<void>
  },
  dose: Dose,
  iso: string,
  personId?: string,
  me?: string | null,
) {
  if (dose.status !== 'taken') return store.answer(dose.id, 'taken', { takenAt: iso, personId, dose, me })
  const old = (await store.select('dose_occurrence', { id: dose.id }))[0]
  await store.write('dose_occurrence', { id: dose.id, taken_at: iso })
  // 명세 v4.28 #2: 먹은 시각을 고치면 대화방 기록 줄 '아침 약 8:12 → 8:30 고침'
  const before = old?.taken_at ? hhmm(String(old.taken_at)) : ''
  if (me && before && before !== hhmm(iso))
    await writeLine(store, {
      person: personId ?? String(old?.person_id ?? ''),
      me,
      kind: 'dose_fix',
      vals: { what: slotName(dose), before, after: hhmm(iso) },
    })
}

/** DEC-015: 아직 오지 않은 회차(예정·미룬 시각이 지금보다 뒤) — 오늘 정리에서 '먹었어요'로 적지 않는다 */
export function notCome(d: Dose, nowMs: number): boolean {
  if (done(d)) return false
  const at = d.status === 'postponed' && d.movedAt ? Date.parse(d.movedAt) : localToDate(d.plannedAt).getTime()
  return at > nowMs
}

/**
 * 약 물음 카드(C1) → 답하면 기록 줄(C2). 버튼은 누르는 사람의 말(B5 2.2):
 * 본인 '먹었어요' · 보호자가 아이 대신 '먹였어요' · 어른 대신 '대신 적기'
 */
/** I-043: 이 폰에서 한 답(회차별, 폰에만). 다른 가족 답이 먼저 들어가 바뀌었는지 알려 주려고 */
const myAnswer = {
  get(id: string): string | null {
    try {
      return localStorage.getItem(`dana.myAnswer.${id}`)
    } catch {
      return null
    }
  },
  set(id: string, v: string) {
    try {
      localStorage.setItem(`dana.myAnswer.${id}`, v)
    } catch {
      /* 저장이 안 되는 곳이면 알림만 없음 */
    }
  },
}

/**
 * 지금 물을 회차(답하지 않은 것): 약 시각(미뤘으면 미룬 시각)이 된 것만.
 * D-617-06 · G-02(12/19 희성님 '약 시각부터만 묻기'): 옛 DEC-017 ①의 '1시간 전부터'를 대신한다.
 * 그 전엔 카드에 시각만 보이고, 일찍 먹었으면 카드의 '일찍 먹었어요'로 적는다.
 */
export function answerable(d: Dose, nowMs: number): boolean {
  if (done(d)) return false
  return dueAt(d) <= nowMs
}

/** 약 물음 답하기(먹었어요 · 안 먹어요 · 조금 있다가)와 그 시트 — 카드 안 버튼과 대화방 아래 답 줄이 같이 쓴다 */
export function useDoseAnswer(dose: Dose, now: Date) {
  const app = useApp()
  const [sheet, setSheet] = useState<'later' | 'early' | 'partial' | null>(null)
  const meds = useDoseMeds(dose)
  const self = app.person === app.me
  const child = app.persons.find((p) => p.id === app.person)?.relation === 'child'
  // D-1226-68: '이번만'으로 앞당긴 회차는 옮긴 시각이 기준(뒤로 미룬 회차는 전처럼 원래 시각)
  const due = Math.min(localToDate(dose.plannedAt).getTime(), dueAt(dose))
  async function answer(a: 'taken' | 'not_taken' | 'later', opts?: { takenAt?: string; minutes?: number }) {
    await app.store.answer(dose.id, a, { ...opts, personId: app.person ?? undefined, dose, me: app.me })
    // D-093: 묶음 통째로 다시 답하면 약별 예외(일부만)를 지움
    if (a !== 'later') await clearExceptions(app.store, dose.id)
    if (a !== 'later') myAnswer.set(dose.id, a === 'taken' ? 'taken' : 'not_taken')
    setSheet(null)
    app.bump()
  }
  return {
    yes: self ? '먹었어요' : child ? '먹였어요' : '대신 적기',
    laterLabel: child ? '조금 뒤에' : '조금 있다가',
    // 예정보다 1시간(early_record_hours) 넘게 이르면 한 번 더 묻는다(C1 예외)
    taken: () => (due - now.getTime() > earlyMs() ? setSheet('early') : void answer('taken')),
    /** 약 시각 전 카드의 '일찍 먹었어요' — 한 번 더 묻고 적는다 */
    early: () => setSheet('early'),
    skip: () => void answer('not_taken'),
    later: () => setSheet('later'),
    /** 어르신 화면: 시트 없이 정해진 분만큼 미룬다 */
    laterBy: (minutes: number) => void answer('later', { minutes }),
    /** D-093 · DEC-024 ①: 약이 2가지 이상인 묶음만 '일부만'(아이 폰 K2는 쓰지 않음) */
    multi: meds.length > 1,
    partial: () => setSheet('partial'),
    sheets: (
      <>
        {sheet === 'later' && (
          <LaterSheet onPick={(m) => answer('later', { minutes: m })} onClose={() => setSheet(null)} />
        )}
        {sheet === 'partial' && (
          <PartialSheet
            dose={dose}
            personId={app.person ?? app.me ?? ''}
            onDone={() => setSheet(null)}
            onClose={() => setSheet(null)}
          />
        )}
        {sheet === 'early' && (
          <Sheet title="아직 시간 전이에요" onClose={() => setSheet(null)}>
            <p>먹었다고 적을까요?</p>
            <button className="btn primary" onClick={() => answer('taken')}>
              적을게요
            </button>
            <button className="btn" onClick={() => setSheet(null)}>
              아니요
            </button>
          </Sheet>
        )}
      </>
    ),
  }
}

/**
 * 약 물음 카드(C1) → 답하면 기록 줄(C2). 버튼은 누르는 사람의 말(B5 2.2):
 * 본인 '먹었어요' · 보호자가 아이 대신 '먹였어요' · 어른 대신 '대신 적기'.
 * bar: 2차 G8 — 대화방에서는 카드에 약 이름·시각·양만 두고 답은 아래 고정 답 줄(DoseAnswerBar)에서
 */
export function DoseCard(props: { dose: Dose; now?: () => Date; bar?: boolean; onPick?: () => void }) {
  const app = useApp()
  const { dose } = props
  const [sheet, setSheet] = useState<'time' | null>(null)
  const [part, setPart] = useState(false)
  const skipped = useRows('dose_exception', { occurrence_id: dose.id })
  const doseMeds = useDoseMeds(dose)
  const partial = partialLine(doseMeds, skipped)
  const occ = useRows('dose_occurrence', { id: dose.id })[0]
  const writerName = useWriterName(app.person)
  const relationName = useRelationName(app.person)
  const line = useDoseLine(dose)
  const self = app.person === app.me
  const now = (props.now ?? (() => nowDate()))()
  const act = useDoseAnswer(dose, now)
  // D-1226-28: 대신 적기가 꺼진 보호자에게는 답하기 · 고치기를 보이지 않는다
  const denied = useWriteState() === 'no'
  const twin = useTwinName(dose, doseMeds)
  const title = twin ? `${slotName(dose)} · ${twin}` : slotName(dose)

  if (done(dose)) {
    // D-050: 내가 적은 답만 오른쪽, 아이·다른 가족이 적은 답은 왼쪽에 누가 답했는지(D-030과 같은 기준)
    const writer = occ?.entered_by ? String(occ.entered_by) : ''
    const mine = !writer || writer === app.me
    const who = mine ? '' : writerName(writer)
    const byProxy = occ?.entered_via === 'guardian' && Boolean(writer) && writer !== app.person
    // I-043: 이 폰에서 다르게 답했는데 다른 가족의 답이 먼저 들어갔으면 한 줄 알림
    const mineWas = mine ? null : myAnswer.get(dose.id)
    const replaced = mineWas && mineWas !== dose.status
    const takenHm = dose.status === 'taken' && occ?.taken_at ? hhmm(String(occ.taken_at)) : ''
    return (
      <>
        {/* C2(B4 v4.5): 답한 물음 카드는 흐리게 남고, 내 답 말풍선 + 아래 '8:41 · 기록됨 · 시각 고치기' */}
        {props.bar && (
          <Say past label={`${slotName(dose)} 물음`}>
            <div className="dose-card">
              <div className="row">
                <PillIcon />
                <strong>
                  {slotName(dose)} · {hhmm(dose.plannedAt)}
                  {twin ? ` · ${twin}` : ''}
                </strong>
              </div>
              {line && <span className="sub">{line}</span>}
            </div>
          </Say>
        )}
        {/* 기록 줄 시각은 말풍선 왼쪽(내 답) · 오른쪽(가족 답): msg-row */}
        <div className={mine ? 'msg-row me' : 'msg-row'}>
          <div className={mine ? 'bubble me' : 'bubble'} aria-label={`${slotName(dose)} 기록`} data-testid="C2-answer">
            {/* 설계 v4.0 2장: 보호자가 대신 적은 답은 '엄마가 대신 적음'(두 폰에 같게, 보호자 폰 자기 답은 '대신 적음') */}
            {byProxy ? (
              <span className="sub" data-testid="C2-proxy">
                {who ? `${josa(relationName(writer), '가')} 대신 적음` : '대신 적음'}
              </span>
            ) : (
              who && <span className="sub">{josa(who, '가')} 답함</span>
            )}
            <div>
              <strong>{dose.status === 'taken' ? '먹었어요' : '안 먹어요'}</strong>
              {!props.bar && <span className="sub"> · {title}</span>}
              {dose.status === 'taken' && partial && (
                <span className="sub" data-testid="C2-partial">
                  {' '}
                  · {partial}
                </span>
              )}
            </div>
            {replaced && (
              <span className="sub" data-testid="C2-replaced">
                {josa(who, '가')} 먼저 &lsquo;{dose.status === 'taken' ? '먹었어요' : '안 먹어요'}&rsquo;로 적었어요 ·
                이 폰의 답은 들어가지 않았어요
              </span>
            )}
          </div>
          {dose.status === 'taken' && denied ? (
            <span className="stamp">{takenHm ? `${takenHm} · ` : ''}기록됨</span>
          ) : dose.status === 'taken' ? (
            // I-054: 먹은 시각(고친 시각 포함) → C10 먹은 시각 고치기
            <button className="stamp link" data-testid="C2-taken-at" onClick={() => setSheet('time')}>
              {takenHm ? `${takenHm} · ` : ''}기록됨 · 시각 고치기
            </button>
          ) : (
            <span className="stamp">기록됨</span>
          )}
        </div>
        {doseMeds.length > 1 && !denied && (
          <button
            className={mine ? 'stamp link' : 'stamp link left'}
            data-testid="C2-part-fix"
            onClick={() => setPart(true)}
          >
            먹은 약 고치기
          </button>
        )}
        {part && (
          <PartialSheet
            dose={dose}
            personId={app.person ?? app.me ?? ''}
            onDone={() => setPart(false)}
            onClose={() => setPart(false)}
          />
        )}
        {sheet === 'time' && (
          <TakenTimeSheet
            dose={dose}
            current={occ?.taken_at}
            onPick={async (iso) => {
              await takenAt(app.store, dose, iso, app.person ?? undefined, app.me)
              setSheet(null)
              app.bump()
            }}
            onClose={() => setSheet(null)}
          />
        )}
      </>
    )
  }

  // G-02(12/19): 약(미룬) 시각이 되기 전엔 묻지 않고 시각만 — 일찍 먹었으면 '일찍 먹었어요'로 적기
  if (!answerable(dose, now.getTime()))
    return (
      <Say label={`${slotName(dose)} 물음`}>
        <div className="row" data-testid="C1-later">
          <strong className="grow">{title}</strong>
          <span className="when">{hhmm(dose.movedAt ?? dose.plannedAt)}</span>
        </div>
        {dose.status === 'postponed' && dose.movedAt ? (
          // 미룬 회차: 약 시각은 지났으니 다시 울리기 전에도 바로 적을 수 있다
          <>
            <span className="sub">{hhmm(dose.movedAt)}에 다시 알려 드려요</span>
            {!denied && (
              <button className="btn small" data-testid="C1-early" onClick={act.taken}>
                {act.yes}
              </button>
            )}
          </>
        ) : (
          <>
            <span className="sub">약 먹을 때가 되면 물어볼게요</span>
            {!denied && (
              <button className="btn small" data-testid="C1-early" onClick={act.early}>
                일찍 먹었어요
              </button>
            )}
          </>
        )}
        {act.sheets}
      </Say>
    )

  const ask = self ? '먹었어요?' : `${nameOf(app.persons, app.person)} · 먹었어요?`
  if (props.bar)
    // B4 v0.81 C1: 말풍선 안 약 카드(알약 18 + '아침 약 · 8:30' 15/800 · 13px 양) → 따로 '먹었어요?'
    return (
      <>
        <Say label={`${slotName(dose)} 물음`}>
          <div
            className="dose-card"
            data-testid="C1-ask"
            role={props.onPick ? 'button' : undefined}
            tabIndex={props.onPick ? 0 : undefined}
            aria-label={props.onPick ? `${slotName(dose)} ${hhmm(dose.plannedAt)}에 답하기` : undefined}
            onClick={props.onPick}
            onKeyDown={(e) => props.onPick && (e.key === 'Enter' || e.key === ' ') && props.onPick()}
          >
            <div className="row">
              <PillIcon />
              <strong data-testid="C1-title">
                {slotName(dose)} · {hhmm(dose.plannedAt)}
                {twin ? ` · ${twin}` : ''}
              </strong>
            </div>
            {line && <span className="sub">{line}</span>}
            {dose.status === 'postponed' && dose.movedAt && (
              <span className="sub">{hhmm(dose.movedAt)}에 다시 알려 드려요</span>
            )}
          </div>
        </Say>
        <Say>{ask}</Say>
      </>
    )

  return (
    <Say label={`${slotName(dose)} 물음`}>
      <div className="row">
        <strong className="grow">{title}</strong>
        <span className="when">{hhmm(dose.plannedAt)}</span>
      </div>
      {dose.status === 'postponed' && dose.movedAt && (
        <span className="sub">{hhmm(dose.movedAt)}에 다시 알려 드려요</span>
      )}
      <div>{ask}</div>
      <div style={{ display: 'grid', gap: 8, gridTemplateColumns: '1fr 1fr' }}>
        <button className="btn primary" style={{ gridColumn: '1 / 3', minHeight: 56 }} onClick={act.taken}>
          {act.yes}
        </button>
        <button className="btn small" onClick={act.later}>
          {act.laterLabel}
        </button>
        <button className="btn small" onClick={act.skip}>
          안 먹어요
        </button>
        {act.multi && (
          <button className="btn small" data-testid="C1-partial" style={{ gridColumn: '1 / 3' }} onClick={act.partial}>
            일부만
          </button>
        )}
      </div>
      {act.sheets}
    </Say>
  )
}

/**
 * 2차 G8 대화방 아래 고정 답 줄(B4 v0.81 C1): 11px "↳ '먹었어요?'에 답하기 · 1/2" + 버튼 셋 한 줄.
 * 답할 물음이 없으면 그리지 않는다(원래 아래 줄로 돌아감). 이른 것부터 하나씩
 */
export function DoseAnswerBar(props: {
  doses: Dose[]
  now?: () => Date
  children?: ReactNode
  force?: boolean
  /** D-617-10: 대화의 약 카드를 눌러 고른 회차(없으면 이른 것부터) */
  pick?: string | null
}) {
  const now = (props.now ?? (() => nowDate()))()
  const asks = props.doses
    .filter((d) => (props.force ? !done(d) : answerable(d, now.getTime())))
    .sort((a, b) => localToDate(a.plannedAt).getTime() - localToDate(b.plannedAt).getTime())
  if (!asks.length) return null
  const i = Math.max(
    0,
    asks.findIndex((d) => d.id === props.pick),
  )
  return (
    <AnswerBarFor key={asks[i].id} dose={asks[i]} index={i + 1} count={asks.length} now={now}>
      {props.children}
    </AnswerBarFor>
  )
}

/** C1(B4 v4.5 · 스티치 v2): '↳ 먹었어요?에 답하기' + '✓ 먹었어요'(전체 폭 L) / '안 먹어요'(1/3) + '조금 있다가'(2/3) */
function AnswerBarFor(props: { dose: Dose; index: number; count: number; now: Date; children?: ReactNode }) {
  const act = useDoseAnswer(props.dose, props.now)
  return (
    <div className="room-foot answer-bar" data-testid="C1-answer-bar" role="group" aria-label="물음에 답하기">
      {/* D-617-05 · 10: 어느 회차에 답하는지(약 이름·시각) — 둘 이상이면 대화의 약 카드를 눌러 고른다 */}
      <div className="tl" data-testid="C1-answer-for">
        {`↳ ${slotName(props.dose)} ${hhmm(props.dose.plannedAt)} · '먹었어요?'에 답하기`}
        {props.count > 1 ? ` · ${props.index}/${props.count} · 약 카드를 누르면 바꿔요` : ''}
      </div>
      <div className="ab-btns">
        <button className="btn pri l ab-yes" aria-label={act.yes} onClick={act.taken}>
          ✓ {act.yes}
        </button>
        <button className="btn ab-skip" onClick={act.skip}>
          안 먹어요
        </button>
        <button className="btn ab-later" onClick={act.later}>
          {act.laterLabel}
        </button>
      </div>
      {act.sheets}
      {props.children}
    </div>
  )
}

/** 약 물음 카드 제목 앞 알약 선 아이콘(18, 강조색 — 와이어프레임 C1) */
function PillIcon() {
  return (
    <svg
      className="dose-ico"
      aria-hidden
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={ICONS.pill} />
    </svg>
  )
}

/**
 * C9 조금 있다가(와이어프레임 B4 v4.5): 3칸 2줄 — 10·20·30분·1시간·식사 뒤(30분)·직접. 누르면 바로 미룸.
 * 분 선택지는 설정 키 snooze_choices(기본 10·20·30·60, S3), 처음 고름은 snoozeDefault(30분)
 */
export function LaterSheet(props: { onPick: (minutes: number) => void; onClose: () => void }) {
  const choices = useSetting('snooze_choices')
  const first = snoozeDefault(choices)
  const [custom, setCustom] = useState('45')
  const [direct, setDirect] = useState(false)
  // D-091: 빈칸 · 0 · 600 넘음은 막음(1분 이상)
  const mins = Number(custom)
  const okMin = custom.trim() !== '' && Number.isFinite(mins) && mins >= 1 && mins <= 600
  const opts: [number, string][] = [
    ...choices.map((m): [number, string] => [m, `${minutesLabel(m)} 뒤`]),
    [30, '식사 뒤'],
  ]
  return (
    <Sheet title="언제 다시 알려 드릴까요?" onClose={props.onClose} screenId="C9">
      <div className="pick-grid">
        {opts.map(([m, label]) => (
          <button
            key={label}
            className={m === first && label !== '식사 뒤' && !direct ? 'btn primary' : 'btn'}
            onClick={() => props.onPick(m)}
          >
            {label}
          </button>
        ))}
        <button className={direct ? 'btn primary' : 'btn'} data-testid="C9-direct" onClick={() => setDirect(true)}>
          직접
        </button>
      </div>
      {direct && (
        <>
          <div className="row">
            <input
              className="field grow"
              type="number"
              min={1}
              max={600}
              aria-label="직접(분)"
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
            />
            <button
              className="btn small"
              data-testid="C9-custom"
              disabled={!okMin}
              onClick={() => props.onPick(Math.round(mins))}
            >
              분 뒤
            </button>
          </div>
          {!okMin && (
            <p className="notice" role="status" data-testid="C9-custom-hint">
              1분 이상 600분 이하로 적어 주세요
            </p>
          )}
        </>
      )}
      <p className="sub">미룬 시각에 다시 알려 드려요</p>
    </Sheet>
  )
}

/** C10 먹은 시각(와이어프레임 B4 v4.5): 지금 · 5분 전 · 10분 전 · 예정 시각 · 직접 → 고른 시각 한 줄 → 이 시각으로 기록. 미래는 못 고름 */
export function TakenTimeSheet(props: {
  dose: Dose
  onPick: (iso: string) => void
  onClose: () => void
  now?: () => Date
  /** I-054: 이미 적힌 먹은 시각 — 시트를 그 시각으로 연다 */
  current?: unknown
}) {
  const now = (props.now ?? (() => nowDate()))()
  const planned = localToDate(props.dose.plannedAt)
  const cur = props.current ? new Date(String(props.current)) : null
  const start = cur && !Number.isNaN(cur.getTime()) ? cur : now
  const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const [pickKey, setPickKey] = useState<string>(cur ? 'direct' : 'now')
  const [direct, setDirect] = useState(hm(start))
  // '직접 ›' → TP1c 시각 고르기(지난 시각만). 예정일이 오늘이면 지금보다 뒤는 못 고름
  const [sheet, setSheet] = useState(false)
  const sameDay = planned.toDateString() === now.toDateString()
  const ago = (m: number) => new Date(now.getTime() - m * 60_000)
  const directDate = () => {
    const [h, m] = direct.split(':').map(Number)
    const d = new Date(planned)
    d.setHours(h, m, 0, 0)
    return d
  }
  const chosen =
    pickKey === 'now'
      ? now
      : pickKey === '5'
        ? ago(5)
        : pickKey === '10'
          ? ago(10)
          : pickKey === 'planned'
            ? planned
            : directDate()
  const future = chosen > now
  const label = (d: Date) =>
    `${d.getHours() % 12 === 0 ? 12 : d.getHours() % 12}:${String(d.getMinutes()).padStart(2, '0')}`
  const chip = (k: string) => (pickKey === k ? 'chip on' : 'chip')
  return (
    <Sheet title="언제 먹었어요?" onClose={props.onClose} screenId="C10">
      {cur && (
        <p className="sub" data-testid="C10-current">
          지금 적힌 시각 · {hhmm(cur.toISOString())}
        </p>
      )}
      <div className="chips">
        <button className={chip('now')} onClick={() => setPickKey('now')}>
          지금
        </button>
        <button className={chip('5')} onClick={() => setPickKey('5')}>
          5분 전
        </button>
        <button className={chip('10')} onClick={() => setPickKey('10')}>
          10분 전
        </button>
        <button className={chip('planned')} disabled={planned > now} onClick={() => setPickKey('planned')}>
          예정 시각 {label(planned)}
        </button>
        <button className={chip('direct')} data-testid="C10-direct" onClick={() => setSheet(true)}>
          직접 ›
        </button>
      </div>
      {sheet && (
        <TimeSheet
          title="언제 먹었어요?"
          sub={sameDay ? `지금(${ampmLabel(hm(now))})보다 뒤 시각은 못 골라요` : undefined}
          value={hm(chosen)}
          max={sameDay ? hm(now) : null}
          onClose={() => setSheet(false)}
          onPick={(t) => {
            setDirect(t)
            setPickKey('direct')
            setSheet(false)
          }}
        />
      )}
      <p className="card c10-line" data-testid="C10-line">
        <b>{label(chosen)}</b> 먹었어요로 남아요 · 지금보다 뒤 시각은 못 골라요
      </p>
      <p className="sub">예정 시각과 많이 떨어지면 '나중에 적음'으로 남아요</p>
      <button
        className="btn primary"
        data-testid="C10-save"
        disabled={future}
        onClick={() => props.onPick(chosen.toISOString())}
      >
        이 시각으로 기록
      </button>
    </Sheet>
  )
}

/** G-01(12/19 희성님 확정): '오늘 n'은 '먹었어요'만 센다(안 먹어요는 펼침 줄에 따로). 분모 = 오늘 회차 */
export function countDone(doses: Dose[]): string {
  return `${doses.filter((d) => d.status === 'taken').length}/${doses.length}`
}

/** 회차가 울릴 시각: 미뤘으면 미룬 시각, 아니면 약 시각 */
export function dueAt(d: Dose): number {
  return d.status === 'postponed' && d.movedAt ? Date.parse(d.movedAt) : localToDate(d.plannedAt).getTime()
}

/** D-617-03: 다음 = 답하지 않은 회차 중 가장 먼저 울릴 것(미룬 회차가 목록 앞에 있어도 시각 순서로) */
export function nextDose(doses: Dose[]): Dose | undefined {
  return doses.filter((d) => !done(d)).sort((a, b) => dueAt(a) - dueAt(b))[0]
}

/** D-617-03: 오늘 펼침은 약 시각 순서(미룬 시각으로 섞이지 않게) */
export function byPlanned(doses: Dose[]): Dose[] {
  return [...doses].sort((a, b) => localToDate(a.plannedAt).getTime() - localToDate(b.plannedAt).getTime())
}

/** 오늘 펼침 줄의 상태: 먹었어요 · 안 먹어요 · 미뤘으면 '1:06에 다시' · 아직 */
export function todayState(d: Dose): string {
  if (d.status === 'taken') return '먹었어요'
  if (d.status === 'not_taken') return '안 먹어요'
  if (d.status === 'postponed' && d.movedAt) return `${hhmm(d.movedAt)}에 다시`
  return '아직'
}

/** D-617-04: 답한 회차마다 그 바로 뒤 약 시각의 회차(없으면 줄 없음) — 나중에 미루거나 답해도 지난 말은 그대로.
 * D-617-10: 답한 시각(answeredAt, 회차 id → ms)에 이미 지난 뒤 회차는 then을 비운다('알려 드릴게요' 없이 한 마디만) */
export function afterLines(
  doses: Dose[],
  answeredAt: Record<string, number> = {},
  madeAt: Record<string, number> = {},
): { done: Dose; then: Dose | null }[] {
  const list = byPlanned(doses)
  return list.flatMap((d, i) => {
    if (!done(d)) return []
    const at = localToDate(d.plannedAt).getTime()
    const when = answeredAt[d.id]
    // D-634 재시험(D-617-04): 답한 뒤에 넣은 약(일정을 만든 때 > 답한 때)은 그때 한 말의 '뒤 약'이 될 수 없다
    const then = list
      .slice(i + 1)
      .find(
        (x) =>
          localToDate(x.plannedAt).getTime() > at && !(when && madeAt[x.scheduleId] && madeAt[x.scheduleId] > when),
      )
    if (!then) return []
    return [{ done: d, then: when && localToDate(then.plannedAt).getTime() <= when ? null : then }]
  })
}

/** 같은 시각 회차들의 같은 말(답 · 뒤 약 시각이 같음)은 처음 하나만(R-1230-01). 답이 다르면(먹음 · 안 먹음) 둘 다 */
export function oneAfterEach(lines: ReturnType<typeof afterLines>): ReturnType<typeof afterLines> {
  const seen = new Set<string>()
  return lines.filter(({ done: d, then }) => {
    const key = [d.plannedAt, d.status, then?.plannedAt, then && slotName(then)].join('|')
    return !seen.has(key) && Boolean(seen.add(key))
  })
}

/** 일정 줄 → 만든 시각(ms). 회차의 scheduleId로 찾는다(D-617-04) */
export function madeAtOf(rows: Row[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const r of rows) {
    const v = r.created_at
    const ms = typeof v === 'number' ? v : Date.parse(String(v ?? ''))
    if (Number.isFinite(ms) && ms > 0) out[String(r.id)] = ms
  }
  return out
}

/** 회차 기록 줄 → 답한 시각(ms): 고친 시각(updated_at) · 먹은 시각 · 만든 시각 중 있는 것 */
export function answeredAtOf(rows: Row[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const r of rows) {
    const v = r.updated_at ?? r.taken_at ?? r.created_at
    const ms = typeof v === 'number' ? v : Date.parse(String(v ?? ''))
    if (Number.isFinite(ms) && ms > 0) out[String(r.id)] = ms
  }
  return out
}

/** G-05: 지금 물을 회차(약 시각이 된 것) 중 가장 늦은 것보다 앞에, 답 없이 지난 회차가 있으면 그 둘(하루 중 가장 이른 앞 약) */
export function earlierMissed(doses: Dose[], nowMs: number): { earlier: Dose; later: Dose } | null {
  const due = byPlanned(doses).filter((d) => !done(d) && localToDate(d.plannedAt).getTime() <= nowMs)
  return due.length > 1 ? { earlier: due[0], later: due[due.length - 1] } : null
}
