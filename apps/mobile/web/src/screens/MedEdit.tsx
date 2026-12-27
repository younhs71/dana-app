import { useEffect, useRef, useState, type PointerEvent as DragEvent } from 'react'
import { useApp, useCanWrite, useWriteState, useRows } from '../app/context'
import { now as nowMs } from '../app/clock'
import { josa, ro } from '../app/josa'
import { addDays, hhmm, localToDate, minutesUntil, monthDay } from '../app/time'
import type { Row } from '../bridge/core'
import { canMove, moveFrom, moveMed } from '../data/medMove'
import { currentItems, itemLiveOn, itemPeriodFrom, stopMed } from '../data/medPeriod'
import { cellKey, cellName, cellOf, cellWord, liveCells, movePauses, type Cell } from '../data/pauses'
import { SLOT_LABEL, type Slot } from '../data/planner'
import { newId, todayIso } from '../data/store'
import { shortDay, writeLine } from '../data/recordLines'
import { Chips, Field, Next, PEN, Screen, Sheet } from '../ui/kit'
import { TimeSheet } from '../ui/TimeSheet'
import { ampmLabel } from '../app/timePick'

/** 지금부터 그날 그 시각까지 몇 분(지났으면 0 이하) */
const minutesTo = (day: string, time: string) => minutesUntil(new Date(`${day}T${time}:00`).getTime(), nowMs())

/**
 * B3 M7 묶음 고치기(와이어프레임 B4 v4.5): M6 시각 카드 하나(같은 시각 · 식전/식후의 일정들)를 고친다.
 * 시각 ± · 이번만/이후 모두 · 묶음 안의 약(양 · 이력 · 그만 먹기 M9) · 약별 메모 · 저장.
 */
export function TimeEdit(props: { scheduleIds: string[]; onBack: () => void; history: (medId: string) => void }) {
  const app = useApp()
  const can = useCanWrite()
  const denied = useWriteState() === 'no'
  const where = app.person ? { person_id: app.person } : null
  const all = useRows('dose_schedule', where)
  const schedules = all.filter((s) => props.scheduleIds.includes(String(s.id)))
  const items = useRows('schedule_item', where)
  const meds = useRows('medication', where)
  const life = useRows('life_time', where)
  const today = todayIso()
  const first = schedules[0]
  const timeOf = (s: Row) => String(s.fixed_time ?? life.find((l) => l.slot === s.slot)?.at_time ?? '').slice(0, 5)
  const base = first ? timeOf(first) : ''
  const [at, setAt] = useState<string | null>(null)
  const [pick, setPick] = useState(false)
  const [when, setWhen] = useState<'once' | 'all'>('all')
  // D-1226-22(희성님 12/26 카드): 옮길 회차가 없으면 '이번만'을 끄고 이유를 보인다. null = 아직 확인 중
  const [openToday, setOpenToday] = useState<boolean | null>(null)
  // D-1226-39: '이번만'으로 옮긴 회차는 아직 남은 약이고, 옮긴 시각을 보인다(다시 옮길 수 있음)
  const [movedTo, setMovedTo] = useState('')
  const cur = movedTo || base
  const time = at ?? cur
  const ids = props.scheduleIds.join()
  useEffect(() => {
    let live = true
    app.store
      .doses(today, app.person!)
      .then((ds) => {
        if (!live) return
        const open = ds.filter((d) => (!d.status || d.status === 'postponed') && ids.split(',').includes(d.scheduleId))
        setOpenToday(open.length > 0)
        const moved = open.find((d) => d.status === 'postponed' && d.movedAt)
        setMovedTo(moved ? hhmm(String(moved.movedAt)) : '')
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [app.store, app.person, app.tick, today, ids])
  const past = Boolean(time && time !== cur && minutesTo(today, time) < 1)
  const noOnce =
    openToday === false
      ? '오늘 남은 약이 없어 이번만은 바꿀 수 없어요'
      : past
        ? '이미 지난 시각이라 이번만은 바꿀 수 없어요'
        : ''
  const [memo, setMemo] = useState<Record<string, string>>({})
  const [amountOf, setAmountOf] = useState<Row | null>(null)
  const [stopOf, setStopOf] = useState<Row | null>(null)
  const [saved, setSaved] = useState('')
  // 아직 시작 전인 카드(M6 '내일부터' · CR-09 첫날 지난 칸은 다음 날부터)는 그 시작일의 약을 보인다
  const starts = schedules.map((s) => String(s.starts_date ?? '')).filter((d) => d > today)
  const seenOn = schedules.length > 0 && starts.length === schedules.length ? starts.sort()[0] : today
  // 내일부터 이 묶음으로 옮겨 온 약도 보인다(옮겨 간 약은 빠짐)
  // D-1226-48: 약 떨어지는 날은 '내 약' 카드(M6)와 같게 오늘(카드 시작일) 기준 — 오늘이 마지막 날인 약을 내일부터 옮겨도
  // 목록에는 보이는데 [고치기]에는 없던 것. 일정 줄의 기간은 그 줄이 시작하는 날로 본다
  const nowItems = currentItems(items, today).filter((i) => {
    const med = meds.find((m) => m.id === i.medication_id)
    const day = String(i.starts_date ?? '') > seenOn ? String(i.starts_date) : seenOn
    return itemLiveOn(i, undefined, day) && (!med?.ends_date || String(med.ends_date) >= seenOn)
  })
  const inCell = nowItems.filter((i) => props.scheduleIds.includes(String(i.schedule_id)))
  const cellMeds = meds.filter((m) => inCell.some((i) => i.medication_id === m.id) && !m.deleted_at)
  // ≡ 끌어서 다른 묶음으로(B4 M7). [저장]을 눌러야 옮겨진다
  const [moves, setMoves] = useState<Record<string, Cell>>({})
  const [moveOf, setMoveOf] = useState<Row | null>(null)
  const bundles = useRows('med_bundle', where)
  const mine = first ? cellKey(cellOf(first)) : ''
  const others = liveCells(
    all,
    new Set(bundles.filter((b) => b.status === 'active').map((b) => String(b.id))),
    today,
    life,
  ).filter((c) => cellKey(c) !== mine)
  const cellTime = (c: Cell) => c.fixed_time ?? String(life.find((l) => l.slot === c.slot)?.at_time ?? '').slice(0, 5)
  /** 그 묶음으로 옮길 수 없는 까닭(없으면 '') */
  const noMove = (m: Row, c: Cell): string => {
    const own = inCell.filter((i) => i.medication_id === m.id).map((i) => all.find((s) => s.id === i.schedule_id))
    if (own.some((s) => s && !canMove(s))) return '쉬는 날이 있는 약이라 옮길 수 없어요'
    const has = nowItems.some(
      (i) =>
        i.medication_id === m.id &&
        all.some(
          (s) =>
            s.id === i.schedule_id &&
            (!s.ends_date || String(s.ends_date) >= seenOn) &&
            cellKey(cellOf(s)) === cellKey(c),
        ),
    )
    return has ? '이미 이 약이 있어요' : ''
  }
  const put = (m: Row, c: Cell | null) =>
    setMoves((x) => {
      const rest = Object.fromEntries(Object.entries(x).filter(([k]) => k !== String(m.id)))
      return c ? { ...rest, [String(m.id)]: c } : rest
    })
  const drag = useRowDrag((id, key) => {
    const m = cellMeds.find((x) => x.id === id)
    const c = others.find((x) => cellKey(x) === key)
    if (m && c && !noMove(m, c)) put(m, c)
  })
  const [memoFor, setMemoFor] = useState<string | null>(null)
  const memoMed = cellMeds.find((m) => m.id === memoFor) ?? cellMeds[0]
  const slotName = first?.slot ? SLOT_LABEL[first.slot as Slot] : '직접'
  const step = (min: number) => {
    const [h, m] = time.split(':').map(Number)
    const t = (((h * 60 + m + min) % 1440) + 1440) % 1440
    setAt(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`)
  }

  async function moveOnce(s: Row) {
    const d = (await app.store.doses(today, app.person!)).find(
      (x) => x.scheduleId === s.id && (!x.status || x.status === 'postponed'),
    )
    const min = minutesTo(today, time)
    if (d && min >= 1) await app.store.answer(d.id, 'later', { minutes: min, personId: app.person! })
  }
  /** D-056 '이후 모두': 오늘 이 때를 이미 적었거나 지났으면 오늘까지 + 내일부터 새 일정으로 나눈다 */
  async function moveAll(s: Row) {
    const d = (await app.store.doses(today, app.person!)).find((x) => x.scheduleId === s.id)
    if (!d || (d.status === null && localToDate(d.plannedAt).getTime() > nowMs())) {
      await app.store.write('dose_schedule', { id: s.id, slot: null, fixed_time: time })
      return
    }
    const tomorrow = addDays(today, 1)
    await app.store.write('dose_schedule', { id: s.id, ends_date: today })
    const id = newId()
    await app.store.write('dose_schedule', {
      person_id: app.person!,
      id,
      bundle_id: s.bundle_id,
      slot: null,
      fixed_time: time,
      meal: s.meal ?? 'any',
      alert_mode: s.alert_mode ?? 'sound',
      starts_date: tomorrow,
      ends_date: s.ends_date && String(s.ends_date) >= tomorrow ? s.ends_date : null,
      repeat_kind: s.repeat_kind ?? 'daily',
      repeat_n: s.repeat_n ?? null,
      repeat_weekdays: s.repeat_weekdays ?? null,
      repeat_day_from: s.repeat_day_from ?? null,
      repeat_day_to: s.repeat_day_to ?? null,
    })
    // 방금 다른 묶음으로 옮긴 약은 빼고(끝난 날이 들어감) — 저장소에서 다시 읽는다
    for (const it of (await app.store.select('schedule_item', { schedule_id: s.id })).filter((i) => !i.deleted_at))
      if (!it.ends_date || String(it.ends_date) >= tomorrow)
        await app.store.write('schedule_item', {
          person_id: app.person!,
          id: newId(),
          schedule_id: id,
          medication_id: it.medication_id,
          amount: it.amount ?? null,
          ...itemPeriodFrom(it, tomorrow), // A-2: 약마다 기간은 새 일정에도 그대로
        })
  }
  async function save() {
    for (const m of cellMeds) {
      const to = moves[String(m.id)]
      if (!to) continue
      const own = inCell.filter((i) => i.medication_id === m.id)
      const from = await moveFrom(app.store, app.person!, String(own[0].schedule_id), base, cellTime(to), today)
      await moveMed(app.store, {
        person: app.person!,
        medId: String(m.id),
        itemIds: own.map((i) => String(i.id)),
        to,
        from: from > seenOn ? from : seenOn,
      })
      await writeLine(app.store, {
        person: app.person,
        me: app.me,
        kind: 'med_edit',
        vals: { what: String(m.name), before: cellWord(cellOf(first)), after: cellWord(to) },
      })
    }
    // 약이 모두 옮겨 간 일정은 끝났으니 시각을 바꾸지 않는다(지난 기록의 시각이 바뀌지 않게)
    const stay = schedules.filter((s) => inCell.some((i) => i.schedule_id === s.id && !moves[String(i.medication_id)]))
    // '이번만'은 지금 보이는 시각에서, '이후 모두'는 원래 시각에서 달라졌을 때
    if (time && time !== (when === 'once' ? cur : base)) {
      for (const s of stay) await (when === 'once' ? moveOnce(s) : moveAll(s))
      if (when === 'all') await movePauses(app.store, app.person!, stay.map(cellOf), time, today)
    }
    // 명세 v4.28 #7: '이후 모두'로 시각을 바꾸면 대화방 기록 줄(이번만은 미룸과 같아 줄 없음)
    if (time && base && time !== base && when === 'all' && stay.length)
      await writeLine(app.store, {
        person: app.person,
        me: app.me,
        kind: 'med_edit',
        vals: { what: first?.slot ? `${slotName} 약` : '약', before: hhmm(base), after: hhmm(time) },
      })
    for (const [id, text] of Object.entries(memo))
      await app.store.write('medication', { id, memo: text.trim() || null })
    app.bump()
    props.onBack()
  }
  async function stop(m: Row, from: string) {
    // A-2: 그 약의 일정 줄만 끝냄(같은 때의 다른 약 · 알림 시각은 그대로). 약 떨어지는 날(medication.ends_date)은 안 건드림
    await stopMed(app.store, String(m.id), addDays(from, -1), items, all, meds)
    await writeLine(app.store, {
      person: app.person,
      me: app.me,
      kind: 'med_stop',
      vals: { what: String(m.name), after: shortDay(from) },
    })
    app.bump()
    setStopOf(null)
    setSaved(`${String(m.name)} · ${monthDay(from)}부터 그만 먹어요`)
  }

  if (!first) return <Screen id="M7" title="묶음 고치기" onBack={props.onBack} children={null} />
  return (
    <Screen
      id="M7"
      title={`${slotName} 묶음 고치기`}
      onBack={props.onBack}
      footer={
        can ? (
          <button
            className="btn primary"
            data-testid="M7-save"
            disabled={when === 'once' && Boolean(noOnce)}
            onClick={() => void save()}
          >
            저장
          </button>
        ) : undefined
      }
    >
      {denied && (
        <p className="notice" role="status" data-testid="M7-readonly">
          보기만이라 바꿀 수 없어요
        </p>
      )}
      <p className="label">시각</p>
      <div className="stepper">
        <button aria-label="30분 앞으로" disabled={!can} onClick={() => step(-30)}>
          −
        </button>
        {/* 와이어프레임 B4 v4.7 M7: 가운데 시각 + 연필 → TP1 시각 고르기 · 양옆 −/+ 30분씩 */}
        <button
          className="m7-clock"
          data-testid="M7-time"
          disabled={!can}
          aria-label={`${slotName} 시각 ${time ? ampmLabel(time) : ''} 바꾸기`}
          onClick={() => setPick(true)}
        >
          <output>
            {slotName} {time ? ampmLabel(time) : '-'}
          </output>
          {PEN}
        </button>
        <button aria-label="30분 뒤로" disabled={!can} onClick={() => step(30)}>
          +
        </button>
      </div>
      {pick && (
        <TimeSheet
          title={`${slotName} 시각 바꾸기`}
          value={time}
          onClose={() => setPick(false)}
          onPick={(t) => {
            setAt(t)
            setPick(false)
          }}
        />
      )}
      <p className="label">바꾼 시각을 언제부터</p>
      <div className="btn-row">
        <button
          className={when === 'once' ? 'btn s primary off-why' : 'btn s off-why'}
          data-testid="M7-once"
          disabled={Boolean(noOnce)}
          onClick={() => setWhen('once')}
        >
          이번만
        </button>
        <button className={when === 'all' ? 'btn s primary' : 'btn s'} onClick={() => setWhen('all')}>
          이후 모두
        </button>
      </div>
      {noOnce && (
        <p className="meta" role="status" data-testid="M7-no-once">
          {noOnce}
        </p>
      )}
      <p className="label">묶음 안의 약 · 끌어서 다른 묶음으로</p>
      <div className="card m6-card">
        {cellMeds.map((m) => {
          const it = inCell.find((i) => i.medication_id === m.id)
          const amount = Number(it?.amount ?? m.amount ?? 1)
          return (
            <div
              key={String(m.id)}
              className={drag.id === m.id ? 'm6-row dragging' : 'm6-row'}
              ref={drag.id === m.id ? drag.row : undefined}
              data-testid="M7-med"
            >
              <button
                className="mn-grip"
                data-testid="M7-grip"
                disabled={!can}
                aria-label={`${String(m.name)} 다른 묶음으로 옮기기`}
                onClick={() => !drag.moved() && setMoveOf(m)}
                {...(can ? drag.bind(String(m.id)) : {})}
              >
                ≡
              </button>
              <span className="grow">
                <b>{String(m.name)}</b>
                {moves[String(m.id)] && (
                  <small className="m7-to" role="status" data-testid="M7-to">
                    → {cellName(moves[String(m.id)])}
                    <button className="mn-more" onClick={() => put(m, null)}>
                      되돌리기
                    </button>
                  </small>
                )}
              </span>
              <button className="mn-more" disabled={!can} onClick={() => setAmountOf(m)}>
                {amount}
                {String(m.unit ?? '정')}
              </button>
              <button className="mn-more" onClick={() => props.history(String(m.id))}>
                이력
              </button>
              <button className="m6-pause" disabled={!can} data-testid="M7-stop" onClick={() => setStopOf(m)}>
                그만 먹기
              </button>
            </div>
          )
        })}
      </div>
      {drag.id && (
        <div className="m7-dock" data-testid="M7-dock">
          <p>{others.length ? '옮길 묶음에 놓아 주세요' : '옮길 다른 시간 묶음이 없어요'}</p>
          <div className="m7-zones">
            {others.map((c) => {
              const why = noMove(
                cellMeds.find((m) => m.id === drag.id)!,
                c,
              )
              const on = drag.over === cellKey(c) && !why
              return (
                <div
                  key={cellKey(c)}
                  className={why ? 'm7-zone off' : on ? 'm7-zone on' : 'm7-zone'}
                  data-cell={cellKey(c)}
                >
                  <b>{cellName(c)}</b>
                  <small>{why || ampmLabel(cellTime(c))}</small>
                </div>
              )
            })}
          </div>
        </div>
      )}
      <p className="label">약별 메모</p>
      {cellMeds.length > 1 && (
        <div className="chips">
          {cellMeds.map((m) => (
            <button
              key={String(m.id)}
              className={memoMed?.id === m.id ? 'chip s on' : 'chip s'}
              onClick={() => setMemoFor(String(m.id))}
            >
              {String(m.name)}
            </button>
          ))}
        </div>
      )}
      {memoMed && (
        <Field
          value={memo[String(memoMed.id)] ?? String(memoMed.memo ?? '')}
          placeholder="예: 물을 충분히"
          disabled={!can}
          onChange={(e) => setMemo((x) => ({ ...x, [String(memoMed.id)]: e.target.value }))}
          data-testid="M7-memo"
        />
      )}
      {saved && (
        <p className="notice" role="status">
          {saved}
        </p>
      )}
      {amountOf && (
        <Sheet title={`${String(amountOf.name)} · 한 번에 얼마나`} onClose={() => setAmountOf(null)}>
          <Chips
            options={[0.5, 1, 1.5, 2, 3].map((n) => ({ value: n, label: `${n}${String(amountOf.unit ?? '정')}` }))}
            value={Number(amountOf.amount)}
            onChange={async (n) => {
              await app.store.write('medication', { id: amountOf.id, amount: n })
              for (const it of inCell.filter((i) => i.medication_id === amountOf.id))
                await app.store.write('schedule_item', { id: it.id, amount: n })
              const unit = String(amountOf.unit ?? '정')
              if (Number(amountOf.amount ?? 1) !== n)
                await writeLine(app.store, {
                  person: app.person,
                  me: app.me,
                  kind: 'med_edit',
                  vals: {
                    what: `${String(amountOf.name)} 한 번에`,
                    before: `${Number(amountOf.amount ?? 1)}${unit}`,
                    after: `${n}${unit}`,
                  },
                })
              setAmountOf(null)
              setSaved(`한 번에 ${ro(`${n}${String(amountOf.unit ?? '정')}`)} 바꿨어요 · 다음 약부터`)
              app.bump()
            }}
          />
          <p className="sub">바꾼 날은 진료 한 장에 '양 바뀜'으로 적혀요</p>
        </Sheet>
      )}
      {moveOf && (
        <Sheet title={`${String(moveOf.name)} · 어느 묶음으로`} onClose={() => setMoveOf(null)}>
          {others.length === 0 && <p className="sub">옮길 다른 시간 묶음이 없어요</p>}
          <div className="m7-zones">
            {others.map((c) => {
              const why = noMove(moveOf, c)
              return (
                <button
                  key={cellKey(c)}
                  className={why ? 'm7-zone off' : 'm7-zone'}
                  data-testid="M7-move-to"
                  disabled={Boolean(why)}
                  onClick={() => {
                    put(moveOf, c)
                    setMoveOf(null)
                  }}
                >
                  <b>{cellName(c)}</b>
                  <small>{why || ampmLabel(cellTime(c))}</small>
                </button>
              )
            })}
          </div>
          <p className="sub">저장을 누르면 옮겨져요. 지난 기록은 그대로 남아요</p>
          <button className="btn l" onClick={() => setMoveOf(null)}>
            취소
          </button>
        </Sheet>
      )}
      {stopOf && <StopSheet med={stopOf} onClose={() => setStopOf(null)} onStop={(day) => void stop(stopOf, day)} />}
    </Screen>
  )
}

/** 끄는 줄을 손가락 위로 띄우는 높이(px) — 놓을 묶음 이름이 손가락과 줄에 가리지 않게 */
const LIFT = 56

/**
 * ≡ 손잡이 끌기: 손가락을 따라 줄이 움직이고, 놓은 자리(data-cell)의 묶음을 알려 준다.
 * 조금만 움직였으면(8px 아래) 누른 것으로 보고 묶음 고르기 창을 연다(끌기 어려운 손 · 화면 낭독기용).
 */
function useRowDrag(drop: (id: string, cell: string) => void) {
  const [id, setId] = useState<string | null>(null)
  const [over, setOver] = useState('')
  const row = useRef<HTMLDivElement>(null)
  const from = useRef<{ id: string; x: number; y: number } | null>(null)
  const moved = useRef(false)
  const cellAt = (e: DragEvent) =>
    document
      .elementsFromPoint(e.clientX, e.clientY)
      .map((el) => el.closest<HTMLElement>('.m7-dock [data-cell]')?.dataset.cell)
      .find(Boolean) ?? ''
  const end = () => {
    from.current = null
    row.current?.style.removeProperty('transform')
    setId(null)
    setOver('')
  }
  return {
    id,
    over,
    row,
    moved: () => moved.current,
    bind: (med: string) => ({
      onPointerDown: (e: DragEvent<HTMLElement>) => {
        moved.current = false
        from.current = { id: med, x: e.clientX, y: e.clientY }
        e.currentTarget.setPointerCapture?.(e.pointerId)
      },
      onPointerMove: (e: DragEvent<HTMLElement>) => {
        const f = from.current
        if (!f) return
        if (!moved.current && Math.hypot(e.clientX - f.x, e.clientY - f.y) < 8) return
        if (!moved.current) setId(f.id)
        moved.current = true
        row.current?.style.setProperty('transform', `translateY(${e.clientY - f.y - LIFT}px)`)
        setOver(cellAt(e))
      },
      onPointerUp: (e: DragEvent<HTMLElement>) => {
        const cell = moved.current ? cellAt(e) : ''
        const med = from.current?.id
        end()
        if (med && cell) drop(med, cell)
      },
      onPointerCancel: end,
    }),
  }
}

/** M9 그만 먹기 · 보관(와이어프레임 B4 v4.5): 지우지 않고 보관, 언제부터 */
function StopSheet(props: { med: Row; onClose: () => void; onStop: (from: string) => void }) {
  const app = useApp()
  const taken = useRows('dose_occurrence', app.person ? { person_id: app.person } : null).some(
    (o) => o.status === 'taken',
  )
  const today = todayIso()
  const [when, setWhen] = useState<'today' | 'tomorrow' | 'pick'>('today')
  const [day, setDay] = useState('')
  const from = when === 'today' ? today : when === 'tomorrow' ? addDays(today, 1) : day
  return (
    <Sheet title={`${josa(props.med.name, '를')} 그만 먹을까요?`} onClose={props.onClose} screenId="M9">
      <div className="card">
        {taken && (
          <p>
            이 약은 <b>먹은 기록이 있어요.</b>
          </p>
        )}
        <p>
          지우지 않고 <b>보관</b>해요. 지난 기록과 진료 한 장에는 그대로 남고, 알림은 더 오지 않아요.
        </p>
      </div>
      <p className="label">언제부터</p>
      <Chips
        options={[
          { value: 'today', label: '오늘부터' },
          { value: 'tomorrow', label: '내일부터' },
          { value: 'pick', label: '날짜 고르기' },
        ]}
        value={when}
        onChange={setWhen}
      />
      {when === 'pick' && (
        <input
          className="field"
          type="date"
          aria-label="그만 먹는 날"
          data-testid="M9-date"
          min={addDays(today, 1)}
          value={day}
          onChange={(e) => setDay(e.target.value)}
        />
      )}
      <div className="btn-row">
        <button className="btn l" onClick={props.onClose}>
          그만둘래요
        </button>
        <button
          className="btn l primary"
          data-testid="M9-stop"
          disabled={!(from >= today)}
          onClick={() => props.onStop(from)}
        >
          보관하기
        </button>
      </div>
      <p className="sub">기록이 없는 약은 바로 지울 수 있어요</p>
    </Sheet>
  )
}

/** M11 용량 · 시각 바뀐 이력(와이어프레임 B4 v4.5): 약 하나의 바뀐 줄 + 바뀐 내용 더하기(kind=note) */
export function MedHistory(props: { medId: string; onBack: () => void }) {
  const app = useApp()
  const can = useCanWrite()
  const where = app.person ? { person_id: app.person } : null
  const med = useRows('medication', where).find((m) => m.id === props.medId)
  const changes = useRows('med_change', { medication_id: props.medId }, 'on_date desc', 50)
  const [add, setAdd] = useState(false)
  const [note, setNote] = useState('')
  const [day, setDay] = useState(todayIso())
  const WHY: Record<string, string> = {
    start: '처음',
    end: '그만 먹음',
    dose: '양 바뀜',
    new_bundle: '새 묶음',
    time: '시각 바뀜',
  }
  const amt = (c: Row) =>
    [c.amount ? `${Number(c.amount)}${String(med?.unit ?? '정')}` : '', c.per_day ? `하루 ${Number(c.per_day)}번` : '']
      .filter(Boolean)
      .join(' · ')
  async function save() {
    if (!med) return
    await app.store.write('med_change', {
      id: newId(),
      person_id: app.person!,
      on_date: day,
      kind: 'note',
      medication_id: med.id,
      bundle_id: med.bundle_id,
      note: note.trim(),
      amount: med.amount ?? null,
    })
    app.bump()
    setAdd(false)
    setNote('')
  }
  return (
    <Screen
      id="M11"
      title={`${String(med?.name ?? '약')} · 바뀐 이력`}
      onBack={props.onBack}
      footer={
        can ? (
          <button className="btn" data-testid="M11-add" onClick={() => setAdd(true)}>
            바뀐 내용 더하기
          </button>
        ) : undefined
      }
    >
      <p className="sub">'상세 약 기록'을 켜면 보여요</p>
      {changes.map((c) => (
        <div key={String(c.id)} className="card m8-card" data-testid="M11-row">
          <div className="m6-head m11-head">
            <b className="grow">{amt(c) || WHY[String(c.kind)] || '바뀜'}</b>
            <small className="sub">{monthDay(String(c.on_date))}부터</small>
          </div>
          <span>{String(c.note ?? WHY[String(c.kind)] ?? '')}</span>
        </div>
      ))}
      {changes.length === 0 && <p className="sub">아직 바뀐 이력이 없어요</p>}
      <p className="sub">바뀐 날은 지난 기록과 진료 한 장에 표시돼요</p>
      {add && (
        <Sheet title="바뀐 내용 더하기" onClose={() => setAdd(false)} screenId="M11a">
          <p className="label">언제부터</p>
          <label className="field filled">
            <input
              type="date"
              aria-label="바뀐 날"
              value={day}
              max={todayIso()}
              onChange={(e) => setDay(e.target.value)}
            />
          </label>
          <p className="label">무엇이 바뀌었나요</p>
          <Field
            id="m11-note"
            value={note}
            placeholder="예: 진료 뒤 처방 바뀜"
            onChange={(e) => setNote(e.target.value)}
            data-testid="M11-note"
          />
          <Next
            label="저장"
            rawTestid="M11-save"
            ask
            disabled={!note.trim()}
            why="무엇이 바뀌었는지 적어 주세요"
            focus="m11-note"
            onClick={() => save()}
          />
        </Sheet>
      )}
    </Screen>
  )
}
