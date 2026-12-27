import { useState } from 'react'
import { useApp, useCanWrite, useWriteState, useRows } from '../app/context'
import { ro } from '../app/josa'
import { addDays, fromLabel, hhmm, localToDate, minutesUntil, monthDay } from '../app/time'
import type { Row } from '../bridge/core'
import { bundleSchedules, itemPeriodFrom, medLastDay, stopMed } from '../data/medPeriod'
import { currentSchedules, SLOT_LABEL, type Slot } from '../data/planner'
import { newId, todayIso } from '../data/store'
import { shortDay, writeLine, type LineKind, type LineVals } from '../data/recordLines'
import { Badge, Chips, ICONS, Next, PEN, Screen, Sheet } from '../ui/kit'
import { TimeSheet } from '../ui/TimeSheet'
import { ampmLabel } from '../app/timePick'
import { now as nowMs, nowDate } from '../app/clock'

/**
 * M8 필요할 때 약: 약마다 오늘 먹은 횟수 · 마지막 시각 · '먹었어요'.
 * 적어 둔 하루 횟수를 넘으면 한 번 더 묻는다(막지 않고 안내만, 판단하지 않음).
 * 1시간 뒤 '지금은 어때요?'는 시나리오 SC02가 한다.
 */
export function PrnTake(props: { onBack: () => void; addPrn: () => void }) {
  const app = useApp()
  const where = app.person ? { person_id: app.person } : null
  const meds = useRows('medication', where).filter((m) => m.is_prn && !m.deleted_at)
  const rules = useRows('prn_rule', where)
  const doses = useRows('prn_dose', where, 'taken_at desc', 200)
  const [pick, setPick] = useState<string | null>(null)
  const [ask, setAsk] = useState(false)
  const [when, setWhen] = useState<string | null>(null) // 먹은 시각 고르기 시트(M8 아래 링크)
  const [done, setDone] = useState('')
  // I-053: 보호자 폰은 '먹였어요'
  const other = app.person !== app.me
  const ate = other ? '먹였어요' : '먹었어요'
  const today = todayIso()
  const m = meds.find((x) => x.id === pick) ?? meds[0]
  const rest = meds.filter((x) => x !== m)
  const ruleOf = (x: Row) => rules.find((r) => r.medication_id === x.id)
  const ruleLine = (x: Row) => {
    const r = ruleOf(x)
    return [
      r?.max_per_day ? `하루 ${Number(r.max_per_day)}번까지` : '',
      r?.interval_hint_min ? `${Number(r.interval_hint_min) / 60}시간 간격` : '',
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const todayOf = (x: Row) =>
    doses.filter((d) => d.medication_id === x.id && todayIso(new Date(String(d.taken_at))) === today)
  const last = m ? doses.find((d) => d.medication_id === m.id) : undefined
  const lastToday = m ? todayOf(m)[0] : undefined

  /** M8c: 하루 횟수를 넘었거나 간격 안이면 한 번 더 묻기(막지 않음) */
  function needAsk(x: Row, at: number): boolean {
    const r = ruleOf(x)
    const max = Number(r?.max_per_day ?? 0)
    const gap = Number(r?.interval_hint_min ?? 0)
    if (max && todayOf(x).length >= max) return true
    return Boolean(gap && last && at - Date.parse(String(last.taken_at)) < gap * 60_000)
  }
  async function take(x: Row, at: number) {
    const iso = new Date(at).toISOString()
    await app.store.write('prn_dose', {
      id: newId(),
      person_id: app.person,
      medication_id: x.id,
      taken_at: iso,
      entered_by: app.me,
      entered_via: app.person === app.me ? 'self' : 'guardian',
    })
    // 명세 v4.28 #3: '두통약 1정 · 10:12 기록됨'(먹은 시각)
    await writeLine(app.store, {
      person: app.person,
      me: app.me,
      kind: 'prn',
      vals: { what: `${String(x.name)} ${Number(x.amount ?? 1)}${String(x.unit ?? '정')}`, at: hhmm(iso) },
    })
    app.bump()
    setAsk(false)
    setWhen(null)
    setDone(`${String(x.name)} · ${hhmm(iso)} ${other ? '먹였다고' : '먹었다고'} 적었어요`)
  }
  const tryTake = (at: number) => (m ? (needAsk(m, at) ? setAsk(true) : void take(m, at)) : undefined)

  if (!m)
    return (
      <Screen id="M8" title="필요할 때 약" onBack={props.onBack}>
        <div className="empty">
          <Badge d={ICONS.drop} />
          <p className="sub">적어 둔 필요할 때 약이 없어요</p>
          <button className="btn answer" onClick={props.addPrn}>
            필요할 때 약 넣기
          </button>
        </div>
      </Screen>
    )
  const ago = lastToday ? agoText(nowMs() - Date.parse(String(lastToday.taken_at))) : ''
  const gapH = Number(ruleOf(m)?.interval_hint_min ?? 0) / 60
  return (
    <Screen
      id="M8"
      title="필요할 때 약"
      onBack={props.onBack}
      footer={
        <>
          <button className="btn primary" data-testid="M8-take" onClick={() => tryTake(nowMs())}>
            지금 {ate}
          </button>
          <button className="link" data-testid="M8-when" onClick={() => setWhen('now')}>
            먹은 시각 고르기
          </button>
        </>
      }
    >
      <div className="card m8-card" data-testid="M8-med">
        <b className="m8-name">{String(m.name)}</b>
        <small className="sub">{[ruleLine(m), '의사가 정해 준 값'].filter(Boolean).join(' · ')}</small>
        <div className="m8-tiles">
          <span>
            오늘 <b>{todayOf(m).length}번</b>
          </span>
          <span>
            마지막 <b>{last ? ampmOf(String(last.taken_at)) : '-'}</b>
          </span>
        </div>
      </div>
      <p className="card m8-note">1시간 뒤 '좀 나아졌어요?' 물어요</p>
      {done && (
        <p className="notice" role="status">
          {done}
        </p>
      )}
      {rest.length > 0 && (
        <>
          <p className="label">다른 필요할 때 약</p>
          {rest.map((x) => (
            <button key={String(x.id)} className="card m8-other" onClick={() => setPick(String(x.id))}>
              <b className="grow">{String(x.name)}</b>
              <small className="sub">{ruleLine(x).split(' · ')[0]}</small>
            </button>
          ))}
        </>
      )}
      {when && !ask && (
        <Sheet title="먹은 시각" onClose={() => setWhen(null)} screenId="M8t">
          <WhenChips value={when} onChange={setWhen} />
          <button className="btn primary" onClick={() => tryTake(whenAt(when))}>
            {other ? '먹였다고' : '먹었다고'} 적기
          </button>
        </Sheet>
      )}
      {ask && (
        <Sheet title="한 번 더 볼게요" onClose={() => setAsk(false)} screenId="M8c">
          <div className="card m8-card">
            <b>{String(m.name)}</b>
            <small className="sub">{[ruleLine(m), '의사가 정해 준 값'].filter(Boolean).join(' · ')}</small>
          </div>
          {/* A-1(희성님 12/13 재결정): 와이어프레임 원본대로 빨강 경고 칸(danger-box) — 색 규칙보다 원본 우선 */}
          <div className="danger-box m8-why" data-testid="M8c-why">
            <b>
              오늘 {todayOf(m).length}번 적혀 있어요{ago ? ` · ${ago}` : ''}
            </b>
            <div>
              {gapH ? `적어 둔 간격은 ${gapH}시간이에요. ` : ''}그래도 {other ? '먹였다고' : '먹었다고'} 적을까요?
            </div>
          </div>
          <p className="label">먹은 시각</p>
          <WhenChips value={when ?? 'now'} onChange={setWhen} />
          <div className="btn-row">
            <button className="btn l" data-testid="M8c-no" onClick={() => setAsk(false)}>
              안 적을게요
            </button>
            <button className="btn l primary" data-testid="M8c-yes" onClick={() => void take(m, whenAt(when ?? 'now'))}>
              그래도 {other ? '먹였다고' : '먹었다고'} 적기
            </button>
          </div>
        </Sheet>
      )}
    </Screen>
  )
}

/** 먹은 시각 칩: 지금 · 10분 전 · 30분 전 · 직접 ›(TP1c 시각 고르기, 와이어프레임 B4 v4.7 M8c) */
function WhenChips(props: { value: string; onChange: (v: string) => void }) {
  const opts: [string, string][] = [
    ['now', '지금'],
    ['10', '10분 전'],
    ['30', '30분 전'],
  ]
  const direct = !opts.some(([v]) => v === props.value)
  // '직접 ›' → TP1c 시각 고르기(지난 시각만 · 오늘)
  const [sheet, setSheet] = useState(false)
  const d = nowDate()
  const now = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return (
    <div className="chips m8-when">
      {opts.map(([v, label]) => (
        <button key={v} className={props.value === v ? 'chip on' : 'chip'} onClick={() => props.onChange(v)}>
          {label}
        </button>
      ))}
      <button className={direct ? 'chip on' : 'chip'} data-testid="M8c-direct" onClick={() => setSheet(true)}>
        {direct ? ampmLabel(props.value) : '직접 ›'}
      </button>
      {sheet && (
        <TimeSheet
          title="언제 먹었어요?"
          sub={`지금(${ampmLabel(now)})보다 뒤 시각은 못 골라요`}
          value={direct ? props.value : now}
          max={now}
          onClose={() => setSheet(false)}
          onPick={(t) => {
            props.onChange(t)
            setSheet(false)
          }}
        />
      )}
    </div>
  )
}

function whenAt(v: string): number {
  if (v === 'now') return nowMs()
  if (/^\d+$/.test(v)) return nowMs() - Number(v) * 60_000
  const d = nowDate()
  const [h, mi] = v.split(':').map(Number)
  d.setHours(h, mi, 0, 0)
  return d.getTime()
}

function agoText(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000))
  const h = Math.floor(min / 60)
  return h ? `${h}시간 ${min % 60}분 전` : `${min}분 전`
}

function ampmOf(iso: string): string {
  const t = hhmm(iso)
  const [h, m] = t.split(':').map(Number)
  return `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')}`
}

/**
 * M7 묶음 고치기 · M9 그만 먹기: 때마다 시각(이번만/이후 모두, FR-NTF-002) · 소리/조용히, 묶음 그만 먹기(보관).
 * 그만 먹으면 지우지 않고 '끝난 약'으로 보관한다 — 지난 기록과 진료 한 장에는 그대로 남고 알림만 멈춘다.
 */
const CHANGE: Record<string, string> = {
  start: '먹기 시작',
  end: '그만 먹음',
  dose: '양 바뀜',
  new_bundle: '새 묶음',
  time: '시각 바뀜', // I-019
}

export function BundleEdit(props: { bundleId: string; onBack: () => void }) {
  const app = useApp()
  const can = useCanWrite()
  const denied = useWriteState() === 'no'
  const [amountOf, setAmountOf] = useState<Row | null>(null)
  const bundle = useRows('med_bundle', { id: props.bundleId })[0]
  const where = app.person ? { person_id: app.person } : null
  const allMeds = useRows('medication', where)
  const meds = allMeds.filter((m) => m.bundle_id === props.bundleId)
  const bItems = useRows('schedule_item', where)
  // D-1226-54: 같은 때에 넣은 다른 묶음과 함께 쓰는 일정도 이 묶음 것
  const schedules = bundleSchedules(props.bundleId, useRows('dose_schedule', where), bItems, allMeds)
  const life = useRows('life_time', where)
  // M11 용량·시각 바뀐 이력(서버가 쓰는 med_change: 시작·끝·양 바뀜·새 묶음·시각 바뀜)
  const changes = useRows('med_change', { bundle_id: props.bundleId }, 'on_date desc', 50)
  const [stop, setStop] = useState(false)
  const [stopWhen, setStopWhen] = useState<'today' | 'tomorrow' | 'pick'>('today')
  const [stopDay, setStopDay] = useState('')
  const [saved, setSaved] = useState('')
  const [moving, setMoving] = useState<{ s: Row; at: string } | null>(null)
  // M7 시각 칸 → TP1 시각 고르기(G-C2) → 고르면 이번만/이후 모두 확인(moving)
  const [pickFor, setPickFor] = useState<Row | null>(null)
  const timeOf = (s: Row) => String(s.fixed_time ?? life.find((l) => l.slot === s.slot)?.at_time ?? '').slice(0, 5)
  const write = async (row: Partial<Row>, msg: string) => {
    await app.store.write('dose_schedule', row)
    app.bump()
    setSaved(msg)
  }
  // 명세 v4.28 2절 #7 · #8: 약 수정 · 중단 · 다시 시작은 대화방 기록 줄
  const line = (kind: LineKind, vals: LineVals) => writeLine(app.store, { person: app.person, me: app.me, kind, vals })
  const schedName = (sch: Row) => (sch.slot ? `${SLOT_LABEL[sch.slot as Slot]} 약` : String(bundle?.name ?? '약'))
  async function onlyToday(sch: Row, at: string) {
    const today = todayIso()
    const d = (await app.store.doses(today, app.person!)).find((x) => x.scheduleId === sch.id && !x.status)
    const target = new Date(`${today}T${at}:00`).getTime()
    const min = minutesUntil(target, nowMs())
    if (!d) setSaved('오늘 이 때는 이미 답했거나 없어요')
    else if (min < 1) setSaved('지난 시각이에요 · 이후 모두로 바꾸거나 대화방에서 답해 주세요')
    else {
      await app.store.answer(d.id, 'later', { minutes: min, personId: app.person! })
      app.bump()
      setSaved(`오늘만 ${at}에 알려 드려요`)
    }
    setMoving(null)
  }
  /**
   * '이후 모두'(D-056): 오늘 이 때를 이미 적었거나 시각이 지났으면 오늘 회차는 원래 시각 그대로 두고
   * 일정을 나눈다 — 지금 일정은 오늘까지(ends_date), 바꾼 시각의 새 일정은 내일부터(서버가 '시각 바뀜'을 남김).
   * 오늘 이 때가 아직이고 답도 없으면 지금처럼 그 일정의 시각만 바꾼다(오늘 알림도 옮겨 감).
   */
  async function fromNowOn(sch: Row, at: string) {
    const today = todayIso()
    const d = (await app.store.doses(today, app.person!)).find((x) => x.scheduleId === sch.id)
    const msg = `${ro(hhmm(at))} 바꿨어요 · 다음 알림부터`
    await line('med_edit', { what: schedName(sch), before: hhmm(timeOf(sch)), after: hhmm(at) })
    if (!d || (d.status === null && localToDate(d.plannedAt).getTime() > nowMs())) {
      await write({ id: sch.id, slot: null, fixed_time: at }, msg)
      return
    }
    const tomorrow = addDays(today, 1)
    await app.store.write('dose_schedule', { id: sch.id, ends_date: today })
    const items = await app.store.select('schedule_item', { schedule_id: sch.id })
    const id = newId()
    await app.store.write('dose_schedule', {
      person_id: app.person!,
      id,
      bundle_id: sch.bundle_id,
      slot: null,
      fixed_time: at,
      meal: sch.meal ?? 'any',
      alert_mode: sch.alert_mode ?? 'sound',
      starts_date: tomorrow,
      ends_date: sch.ends_date && String(sch.ends_date) >= tomorrow ? sch.ends_date : null,
    })
    for (const it of items)
      if (!it.deleted_at && (!it.ends_date || String(it.ends_date) >= tomorrow))
        await app.store.write('schedule_item', {
          person_id: app.person!,
          id: newId(),
          schedule_id: id,
          medication_id: it.medication_id,
          amount: it.amount ?? null,
          ...itemPeriodFrom(it, tomorrow), // A-2: 약마다 기간은 새 일정에도 그대로
        })
    app.bump()
    setSaved(`${ro(hhmm(at))} 바꿨어요 · 오늘 적은 것은 그대로, 내일부터`)
  }
  if (!bundle) return <Screen id="M7" title="약 고치기" onBack={props.onBack} children={null} />
  const ended =
    bundle.status === 'ended' ||
    (schedules.length > 0 && schedules.every((x) => x.ends_date && String(x.ends_date) < todayIso()))

  async function stopNow() {
    await app.store.write('med_bundle', { id: props.bundleId, status: 'ended' })
    await line('med_stop', { what: String(bundle.name), after: shortDay(todayIso()) })
    app.bump()
    setStop(false)
    props.onBack()
  }
  // D-045 M9 언제부터: 내일·고른 날부터 그만 → 그 전날까지만 일정(ends_date). 그날이 지나면 '끝난 약'에 보임
  async function stopFrom(day: string) {
    const last = addDays(day, -1)
    for (const sc of schedules) {
      // D-1226-54: 함께 쓰는 일정은 이 묶음 약 줄만 끝낸다(남는 약이 없을 때만 일정도)
      if (!sc.shared) await app.store.write('dose_schedule', { id: sc.id, ends_date: last })
      else
        for (const med of new Set(sc.own.map((i) => String(i.medication_id))))
          await stopMed(app.store, med, last, bItems, [sc], allMeds)
    }
    await line('med_stop', { what: String(bundle.name), after: shortDay(day) })
    app.bump()
    setStop(false)
    setSaved(`${monthDay(day)}부터 그만 먹어요 · ${monthDay(last)}까지 알려 드려요`)
  }
  const lastDay =
    schedules.length && schedules.every((x) => x.ends_date)
      ? String(
          schedules
            .map((x) => x.ends_date)
            .sort()
            .reverse()[0],
        )
      : ''
  async function restart() {
    await app.store.write('med_bundle', { id: props.bundleId, status: 'active' })
    // M9 날짜로 끝낸 일정도 다시 열어 둠
    for (const sc of schedules) {
      if (!sc.ends_date) continue
      if (sc.shared) for (const i of sc.own) await app.store.write('schedule_item', { id: i.id, ends_date: null })
      await app.store.write('dose_schedule', { id: sc.id, ends_date: null })
    }
    await line('med_resume', { what: String(bundle.name) })
    app.bump()
    setSaved('다시 먹는 약으로 옮겼어요. 알림도 다시 와요')
  }

  return (
    <Screen id="M7" title={String(bundle.name)} onBack={props.onBack}>
      {denied && (
        <p className="notice" role="status" data-testid="M7-readonly">
          보기만이라 바꿀 수 없어요
        </p>
      )}
      <fieldset className="plain" disabled={!can}>
        {!ended && lastDay && (
          <p className="room-band" role="status" data-testid="M7-until">
            {monthDay(lastDay)}까지 먹어요 · 그 뒤로는 알림이 없어요
          </p>
        )}
        <p className="section">약</p>
        <div className="group">
          {meds.map((m) => (
            <div key={m.id} className="row place-row">
              <Badge d={ICONS.pill} small />
              <span className="grow">
                <strong>{String(m.name)}</strong>
                <small className="sub" style={{ display: 'block' }}>
                  한 번에 {Number(m.amount)}
                  {String(m.unit)}
                  {medLastDay(m, bItems) ? ` · ${monthDay(String(medLastDay(m, bItems)))}까지` : ''}
                </small>
              </span>
              {/* I-045: 한 번 양 바꾸기(바뀐 이력 '양 바뀜' — 서버가 남김) */}
              {!ended && (
                <button className="btn small" data-testid={`M7-amount-${String(m.id)}`} onClick={() => setAmountOf(m)}>
                  양 바꾸기
                </button>
              )}
            </div>
          ))}
        </div>
        {!ended && schedules.length > 0 && (
          <>
            <p className="section">먹는 때 · 시각을 바꾸면 이번만/이후 모두를 골라요</p>
            {/* D-058: 나뉜 일정의 앞 일정(오늘까지)은 고칠 칸으로 두지 않음 */}
            {currentSchedules(schedules, todayIso())
              .sort((a, b) => timeOf(a).localeCompare(timeOf(b))) // I-034: 먹는 때 칸을 시각순으로
              .map((s) => (
                <div key={s.id} className="card">
                  <div className="row">
                    <strong className="grow">
                      {s.slot ? SLOT_LABEL[s.slot as Slot] : '직접 시각'}
                      {s.from && <small className="sub"> · {fromLabel(s.from, todayIso())}</small>}
                    </strong>
                    <button
                      className="field filled pick m7-time"
                      aria-label={`${s.slot ? SLOT_LABEL[s.slot as Slot] : '직접'} 시각 ${ampmLabel(timeOf(s))} 바꾸기`}
                      data-testid={`M7-time-${String(s.id)}`}
                      onClick={() => setPickFor(s)}
                    >
                      {ampmLabel(timeOf(s))}
                      {PEN}
                    </button>
                  </div>
                  <Chips
                    options={[
                      { value: 'sound', label: '소리 알람' },
                      { value: 'quiet', label: '조용한 알림' },
                    ]}
                    value={String(s.alert_mode ?? 'sound')}
                    onChange={(v) =>
                      write(
                        { id: s.id, alert_mode: v },
                        v === 'quiet' ? '조용한 알림으로 바꿨어요' : '소리 알람으로 바꿨어요',
                      )
                    }
                  />
                </div>
              ))}
            <p className="sub">생활 시간을 따르던 때도 여기서 바꾸면 이 약만 그 시각으로 울려요</p>
          </>
        )}
        {changes.length > 0 && (
          <>
            <p className="section">바뀐 이력</p>
            <div className="group">
              {changes.map((c) => (
                <div key={c.id} className="row place-row">
                  <span className="when">{monthDay(String(c.on_date))}</span>
                  <span className="grow">
                    {String(meds.find((m) => m.id === c.medication_id)?.name ?? '묶음')} ·{' '}
                    {CHANGE[String(c.kind)] ?? ''}
                  </span>
                </div>
              ))}
            </div>
            <p className="sub">바뀐 날은 진료 한 장(보여 줄 한 장)에도 적혀요</p>
          </>
        )}
        {saved && <p className="notice">{saved}</p>}
        {ended ? (
          <button className="btn answer" onClick={restart}>
            다시 먹기 시작
          </button>
        ) : (
          <button className="btn" onClick={() => setStop(true)}>
            그만 먹기
          </button>
        )}
        {pickFor && (
          <TimeSheet
            title={`${pickFor.slot ? SLOT_LABEL[pickFor.slot as Slot] : '직접'} 시각 바꾸기`}
            value={timeOf(pickFor)}
            onClose={() => setPickFor(null)}
            onPick={(t) => {
              const s = pickFor
              setPickFor(null)
              if (t !== timeOf(s)) setMoving({ s, at: t })
            }}
          />
        )}
        {moving && (
          <Sheet title={`${ro(hhmm(moving.at))} 바꿀까요?`} onClose={() => setMoving(null)}>
            <button
              className="btn primary"
              onClick={async () => {
                await fromNowOn(moving.s, moving.at)
                setMoving(null)
              }}
            >
              이후 모두
            </button>
            <button className="btn" onClick={() => onlyToday(moving.s, moving.at)}>
              오늘 한 번만
            </button>
            <p className="sub">오늘 한 번만 고르면 오늘 그 때 알림만 옮기고, 내일부터는 원래 시각이에요</p>
          </Sheet>
        )}
        {stop && (
          <Sheet title="이 약을 그만 먹을까요?" onClose={() => setStop(false)}>
            <p>
              지우지 않고 <strong>보관</strong>해요. 지난 기록과 진료 한 장에는 그대로 남고, 알림은 더 오지 않아요.
            </p>
            <p className="sub">'끝난 약'에서 다시 먹기 시작할 수 있어요</p>
            <p className="section">언제부터 그만 먹나요?</p>
            <Chips
              options={[
                { value: 'today', label: '오늘부터' },
                { value: 'tomorrow', label: '내일부터' },
                { value: 'pick', label: '날짜 고르기' },
              ]}
              value={stopWhen}
              onChange={setStopWhen}
            />
            {stopWhen === 'pick' && (
              <input
                className="field"
                type="date"
                aria-label="그만 먹는 날"
                id="m9-date"
                data-testid="M9-date"
                min={addDays(todayIso(), 1)}
                value={stopDay}
                onChange={(e) => setStopDay(e.target.value)}
              />
            )}
            <Next
              rawTestid="M9-stop"
              label={stopWhen === 'today' ? '지금 보관하기' : '그날부터 그만 먹기'}
              ask
              disabled={stopWhen === 'pick' && !(stopDay > todayIso())}
              why="내일이나 그 뒤 날을 골라 주세요"
              focus="m9-date"
              onClick={() =>
                stopWhen === 'today' ? stopNow() : stopFrom(stopWhen === 'tomorrow' ? addDays(todayIso(), 1) : stopDay)
              }
            />
            <button className="btn" onClick={() => setStop(false)}>
              그만둘래요
            </button>
          </Sheet>
        )}
      </fieldset>
      {amountOf && (
        <Sheet title={`${String(amountOf.name)} · 한 번에 얼마나`} onClose={() => setAmountOf(null)}>
          <Chips
            options={[0.5, 1, 1.5, 2, 3].map((n) => ({ value: n, label: `${n}${String(amountOf.unit ?? '정')}` }))}
            value={Number(amountOf.amount)}
            onChange={async (n) => {
              await app.store.write('medication', { id: amountOf.id, amount: n })
              const unit = String(amountOf.unit ?? '정')
              if (Number(amountOf.amount) !== n)
                await line('med_edit', {
                  what: `${String(amountOf.name)} 한 번에`,
                  before: `${Number(amountOf.amount ?? 1)}${unit}`,
                  after: `${n}${unit}`,
                })
              setAmountOf(null)
              setSaved(`한 번에 ${ro(`${n}${String(amountOf.unit ?? '정')}`)} 바꿨어요 · 다음 약부터`)
              app.bump()
            }}
          />
          <p className="sub">바꾼 날은 진료 한 장에 '양 바뀜'으로 적혀요</p>
        </Sheet>
      )}
    </Screen>
  )
}
