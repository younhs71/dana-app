import { useState } from 'react'
import { useApp, useCanWrite, useRows, useWriterName } from '../app/context'
import { josa, ro } from '../app/josa'
import { addDays, fromLabel, hhmm, localToDate, monthDay } from '../app/time'
import type { Row } from '../bridge/core'
import { currentSchedules, SLOT_LABEL, type Slot } from '../data/planner'
import { newId, todayIso } from '../data/store'
import { Badge, Chips, ICONS, Screen, Sheet } from '../ui/kit'
import { now as nowMs, nowDate } from '../app/clock'

/**
 * M8 필요할 때 약: 약마다 오늘 먹은 횟수 · 마지막 시각 · '먹었어요'.
 * 적어 둔 하루 횟수를 넘으면 한 번 더 묻는다(막지 않고 안내만, 판단하지 않음).
 * 1시간 뒤 '지금은 어때요?'는 시나리오 SC02가 한다.
 */
export function PrnTake(props: { onBack: () => void; addPrn: () => void }) {
  const app = useApp()
  const where = app.person ? { person_id: app.person } : null
  const meds = useRows('medication', where).filter((m) => m.is_prn)
  const rules = useRows('prn_rule', where)
  const doses = useRows('prn_dose', where, 'taken_at desc', 200)
  const [ask, setAsk] = useState<Row | null>(null)
  const [done, setDone] = useState('')
  // I-053: 보호자 폰은 '먹였어요', 먹은 때 옆에 누가 적었는지
  const other = app.person !== app.me
  const ate = other ? '먹였어요' : '먹었어요'
  const writerName = useWriterName(app.person)
  const byWho = (d: Row) =>
    d.entered_by && d.entered_by !== app.person ? ` ${josa(writerName(String(d.entered_by)) || '가족', '가')}` : ''
  const today = todayIso()
  const todayOf = (m: Row) =>
    doses.filter((d) => d.medication_id === m.id && todayIso(new Date(String(d.taken_at))) === today)
  const maxOf = (m: Row) => Number(rules.find((r) => r.medication_id === m.id)?.max_per_day ?? 0)
  const gapOf = (m: Row) => Number(rules.find((r) => r.medication_id === m.id)?.interval_hint_min ?? 0)

  async function take(m: Row) {
    const now = nowDate().toISOString()
    await app.store.write('prn_dose', {
      id: newId(),
      person_id: app.person,
      medication_id: m.id,
      taken_at: now,
      entered_by: app.me,
      entered_via: app.person === app.me ? 'self' : 'guardian',
    })
    app.bump()
    setAsk(null)
    setDone(
      `${String(m.name)} · ${hhmm(now)} ${other ? '먹였다고' : '먹었다고'} 적었어요. 1시간 뒤에 지금은 어떤지 물어볼게요`,
    )
  }

  return (
    <Screen id="P1" title="필요할 때 약" onBack={props.onBack}>
      {meds.length === 0 ? (
        <div className="empty">
          <Badge d={ICONS.drop} />
          <p className="sub">적어 둔 필요할 때 약이 없어요</p>
          <button className="btn answer" onClick={props.addPrn}>
            필요할 때 약 넣기
          </button>
        </div>
      ) : (
        // I-013: 약마다 카드 한 장(바깥 묶음 테두리 없이)
        <>
          {meds.map((m) => {
            const t = todayOf(m)
            const max = maxOf(m)
            const rule = rules.find((r) => r.medication_id === m.id)
            const gap = Number(rule?.interval_hint_min ?? 0)
            const last = doses.find((d) => d.medication_id === m.id)
            const nextAt = gap && last ? new Date(Date.parse(String(last.taken_at)) + gap * 60_000) : null
            const early = nextAt !== null && nextAt.getTime() > nowMs()
            return (
              <div key={m.id} className="card">
                <div className="row">
                  <Badge d={ICONS.drop} small />
                  <span className="grow">
                    <strong>{String(m.name)}</strong>
                    <small className="sub" style={{ display: 'block' }}>
                      {rule?.when_text ? `${String(rule.when_text)} · ` : ''}오늘 {t.length}번
                      {max ? ` / 많아도 ${max}번` : ''}
                    </small>
                  </span>
                </div>
                {early && (
                  // MP4 약 정보에 적힌 간격으로 본 다음 시각(안내만, 막지 않음)
                  // D-045: 다음 시각을 크게 + 지난 간격 막대(B4 MP4·M8b)
                  <div className="next-ok" role="status" data-testid="P1-next">
                    <small className="sub">다음에 먹을 수 있는 때</small>
                    <strong className="next-ok-time">{hhmm(nextAt!.toISOString())}부터</strong>
                    <div className="gap-bar" aria-hidden>
                      <span
                        style={{
                          width: `${Math.min(100, Math.max(0, 100 - ((nextAt!.getTime() - nowMs()) / (gap * 60_000)) * 100))}%`,
                        }}
                      />
                    </div>
                    <small className="sub">약 정보 간격 {gap / 60}시간 · 안내만 해요</small>
                  </div>
                )}
                {t.length > 0 && (
                  <small className="sub">
                    오늘 먹은 때 · {t.map((d) => `${hhmm(String(d.taken_at))}${byWho(d)}`).join(' · ')}
                  </small>
                )}
                <button
                  className={early ? 'btn small' : 'btn small answer'}
                  onClick={() => (early || (max && t.length >= max) ? setAsk(m) : take(m))}
                >
                  지금 {ate}
                </button>
              </div>
            )
          })}
        </>
      )}
      {done && <p className="notice">{done}</p>}
      <p className="sub">의사가 다르게 말했으면 의사 말을 따르세요</p>
      {ask && (
        <Sheet title="한 번 더 볼게요" onClose={() => setAsk(null)}>
          <p>
            오늘 {todayOf(ask).length}번 적혀 있어요.
            {maxOf(ask) ? ` 받을 때 적어 둔 횟수는 하루 ${maxOf(ask)}번까지예요.` : ''}
            {gapOf(ask) ? ` 약 정보에 적힌 간격은 ${gapOf(ask) / 60}시간이에요.` : ''}
          </p>
          <p className="sub">먹기 전이라면 약사나 의사에게 한 번 물어보세요.</p>
          {/* D-061: 간격 안이면 '안 적을게요'가 먼저(주 버튼), 그래도 적기는 보통 버튼 */}
          <button className="btn primary" onClick={() => setAsk(null)}>
            안 적을게요
          </button>
          <button className="btn" onClick={() => take(ask)}>
            그래도 {other ? '먹였다고' : '먹었다고'} 적기
          </button>
        </Sheet>
      )}
    </Screen>
  )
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
  const [amountOf, setAmountOf] = useState<Row | null>(null)
  const bundle = useRows('med_bundle', { id: props.bundleId })[0]
  const where = app.person ? { person_id: app.person } : null
  const schedules = useRows('dose_schedule', { bundle_id: props.bundleId })
  const meds = useRows('medication', where).filter((m) => m.bundle_id === props.bundleId)
  const life = useRows('life_time', where)
  // M11 용량·시각 바뀐 이력(서버가 쓰는 med_change: 시작·끝·양 바뀜·새 묶음·시각 바뀜)
  const changes = useRows('med_change', { bundle_id: props.bundleId }, 'on_date desc', 50)
  const [stop, setStop] = useState(false)
  const [stopWhen, setStopWhen] = useState<'today' | 'tomorrow' | 'pick'>('today')
  const [stopDay, setStopDay] = useState('')
  const [saved, setSaved] = useState('')
  const [moving, setMoving] = useState<{ s: Row; at: string } | null>(null)
  const timeOf = (s: Row) => String(s.fixed_time ?? life.find((l) => l.slot === s.slot)?.at_time ?? '').slice(0, 5)
  const write = async (row: Partial<Row>, msg: string) => {
    await app.store.write('dose_schedule', row)
    app.bump()
    setSaved(msg)
  }
  async function onlyToday(sch: Row, at: string) {
    const today = todayIso()
    const d = (await app.store.doses(today, app.person!)).find((x) => x.scheduleId === sch.id && !x.status)
    const target = new Date(`${today}T${at}:00`).getTime()
    const min = Math.round((target - nowMs()) / 60_000)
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
      await app.store.write('schedule_item', {
        person_id: app.person!,
        id: newId(),
        schedule_id: id,
        medication_id: it.medication_id,
        amount: it.amount ?? null,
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
    app.bump()
    setStop(false)
    props.onBack()
  }
  // D-045 M9 언제부터: 내일·고른 날부터 그만 → 그 전날까지만 일정(ends_date). 그날이 지나면 '끝난 약'에 보임
  async function stopFrom(day: string) {
    const last = addDays(day, -1)
    for (const sc of schedules) await app.store.write('dose_schedule', { id: sc.id, ends_date: last })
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
    for (const sc of schedules) if (sc.ends_date) await app.store.write('dose_schedule', { id: sc.id, ends_date: null })
    app.bump()
    setSaved('다시 먹는 약으로 옮겼어요. 알림도 다시 와요')
  }

  return (
    <Screen id="M7" title={String(bundle.name)} onBack={props.onBack}>
      {!can && (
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
                  {m.ends_date ? ` · ${monthDay(String(m.ends_date))}까지` : ''}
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
                    <input
                      className="field time"
                      type="time"
                      aria-label={`${s.slot ? SLOT_LABEL[s.slot as Slot] : '직접'} 시각`}
                      value={timeOf(s)}
                      onChange={(e) => e.target.value && setMoving({ s, at: e.target.value })}
                    />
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
                data-testid="M9-date"
                min={addDays(todayIso(), 1)}
                value={stopDay}
                onChange={(e) => setStopDay(e.target.value)}
              />
            )}
            <button
              className="btn primary"
              data-testid="M9-stop"
              disabled={stopWhen === 'pick' && !(stopDay > todayIso())}
              onClick={() =>
                stopWhen === 'today' ? stopNow() : stopFrom(stopWhen === 'tomorrow' ? addDays(todayIso(), 1) : stopDay)
              }
            >
              {stopWhen === 'today' ? '지금 보관하기' : '그날부터 그만 먹기'}
            </button>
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
