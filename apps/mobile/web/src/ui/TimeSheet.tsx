/**
 * TP1 시각 고르기 공통 시트(와이어프레임 B4 v4.8 TP1 · TP1c, 화면명세 v4.11 2.3a,
 * 디자인퍼블리싱가이드 v1.7 4-10 · dana-b4.css v1.5).
 * 앱 안에서 시각을 고르는 곳은 모두 이 시트를 부른다(폰 기본 시각 고르기 · 원형 시계 · input type=time 쓰지 않음).
 * 휠(오전/오후 · 시 · 5분) + ±10/30분 + 닫기/정하기만(희성님 12/18 단순화 · 와이어프레임 B4 v4.8 · 명세 v4.11 2.3a).
 * 부른 화면이 제목 · 부제를 정하고, '이 시각으로 정하기'를 누르면 5분 단위 'HH:MM'을 돌려받는다.
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { fromMin, fromWheel, hourPm, later, shiftTime, start5, toMin, wheelOf } from '../app/timePick'
import { Sheet } from './kit'
import { logChange, noteStep, startSteps, takeSteps } from '../data/changeLog'

type Item = { key: string; label: string; value: number; off: boolean }

/** 휠 한 줄(오전/오후 · 시 · 분): 한 행씩 끊어 멈추는 스크롤 · 행을 눌러도 고름. 가운데 행 = 지금 고른 값 */
function WheelCol(props: {
  id: string
  name: string
  items: Item[]
  sel: number
  cyclic: boolean
  /** scroll: 굴려서 멈춤 · tap: 행을 누름 */
  onPick: (v: number, how: 'scroll' | 'tap') => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const touched = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const blank = (k: string): Item => ({ key: k, label: '', value: Number.NaN, off: true })
  const rows: Item[] = props.cyclic
    ? [...props.items, ...props.items, ...props.items]
    : [blank('a'), blank('b'), ...props.items, blank('c'), blank('d')]
  const at = props.items.findIndex((x) => x.value === props.sel)
  const selIdx = (props.cyclic ? props.items.length : 2) + Math.max(0, at)
  const rowH = () => (box.current?.firstElementChild as HTMLElement | null)?.getBoundingClientRect().height || 32

  // 고른 값이 바뀌면(칩 · ± · 숫자 · 휠) 가운데 행으로 맞춘다. 사용자가 굴린 것이 아니므로 손댐 표시는 지움
  useEffect(() => {
    const el = box.current
    if (!el) return
    touched.current = false
    el.scrollTop = (selIdx - 2) * rowH()
  }, [selIdx])
  useEffect(() => () => clearTimeout(timer.current), [])

  const settle = () => {
    const el = box.current
    if (!el || !touched.current) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const it = rows[Math.round(el.scrollTop / rowH()) + 2]
      touched.current = false
      if (it && !it.off && it.value !== props.sel) props.onPick(it.value, 'scroll')
      else el.scrollTop = (selIdx - 2) * rowH()
    }, 120)
  }
  const touch = () => {
    touched.current = true
  }
  return (
    <div
      ref={box}
      className="col"
      role="group"
      aria-label={props.name}
      onScroll={settle}
      onPointerDown={touch}
      onTouchStart={touch}
      onWheel={touch}
      onClick={(e) => {
        const i = Number((e.target as HTMLElement).closest<HTMLElement>('[data-i]')?.dataset.i)
        const it = rows[i]
        if (it && !it.off) props.onPick(it.value, 'tap')
      }}
    >
      {rows.map((it, i) => {
        const d = Math.abs(i - selIdx)
        const cls = ['row', d === 0 ? 'on' : d === 1 ? 'near' : '', it.off && it.label ? 'off' : '']
        const mid = props.cyclic ? i >= props.items.length && i < props.items.length * 2 : Boolean(it.label)
        return (
          <div
            key={`${i}-${it.key}`}
            className={cls.filter(Boolean).join(' ')}
            data-i={i}
            data-testid={mid ? `${props.id}-${props.name}-${it.key}` : undefined}
            aria-current={d === 0 ? 'true' : undefined}
          >
            {it.label}
          </div>
        )
      })}
    </div>
  )
}

export type TimeSheetProps = {
  /** 시트 제목(부른 화면이 정함: '아침은 몇 시에 먹나요?' · '언제 먹었어요?') */
  title: string
  /** 제목 아래 한 줄(부른 화면이 정함) */
  sub?: string
  /** 부른 화면의 지금 값 'HH:MM'(5분 단위가 아니면 가장 가까운 5분 칸에서 시작) */
  value: string
  /** TP1c 지난 시각만: 이 시각('HH:MM')보다 뒤는 회색 · 안 눌림 · 숫자로 적어도 안 넘어감 */
  max?: string | null
  /** TP1c 끝난 시각(S1 · R3 '언제 나았어요?'): 고를 수 있는 시각만 true. 나머지는 회색 · 안 눌림 */
  allow?: (t: string) => boolean
  /** 화면 이름표(TP1 · TP1b · TP1c) */
  screenId?: string
  onPick: (t: string) => void
  onClose: () => void
}

export function TimeSheet(props: TimeSheetProps) {
  const [value, setValue] = useState(() => start5(props.value, props.max))
  const w = wheelOf(value)
  const tooLate = (t: string) => later(t, props.max) || (props.allow ? !props.allow(t) : false)
  const id = props.screenId ?? (props.max || props.allow ? 'TP1c' : 'TP1')
  // 진단 기록(R-1220-04): 연 값 → 휠 · ±분으로 바뀐 차례 → 정하기를 남긴다(약 이름 · 제목 글은 넣지 않음)
  useEffect(() => startSteps(id, value), []) // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (t: string, how: string) => {
    if (tooLate(t)) return noteStep(`${how} blocked`)
    noteStep(`${how} ${t}`)
    setValue(t)
  }
  const hour24 = (pm: boolean, h12: number) => (h12 % 12) + (pm ? 12 : 0)
  // 한 시간 · 반나절 안의 5분 칸 가운데 고를 수 있는 것
  const open = (from: number, to: number) =>
    Array.from({ length: (to - from) / 5 }, (_, i) => fromMin(from + i * 5)).filter((t) => !tooLate(t))
  const hourOpen = (h: number) => open(h * 60, h * 60 + 60)
  /** 시 · 오전/오후를 바꾼 자리가 막혔으면 그 안에서 고를 수 있는 가장 가까운 칸으로(끝난 시각에서만) */
  const near = (t: string, from: number, to: number) => {
    if (!props.allow || !tooLate(t)) return t
    const gap = (x: string) => Math.abs(toMin(x) - toMin(t))
    return open(from, to).sort((a, b) => gap(a) - gap(b))[0] ?? t
  }

  const ampmItems: Item[] = [
    { key: 'am', label: '오전', value: 0, off: open(0, 720).length === 0 },
    { key: 'pm', label: '오후', value: 1, off: open(720, 1440).length === 0 },
  ]
  const hourItems: Item[] = Array.from({ length: 12 }, (_, i) => i + 1).map((h) => ({
    key: String(h),
    label: `${h}시`,
    value: h,
    off: hourOpen(hour24(w.pm, h)).length === 0,
  }))
  const minItems: Item[] = Array.from({ length: 12 }, (_, i) => i * 5).map((m) => ({
    key: String(m),
    label: `${m}분`,
    value: m,
    off: tooLate(fromMin(hour24(w.pm, w.h12) * 60 + m)),
  }))
  const curMin = Number(value.slice(3, 5))

  // 다른 시트(C10 · M8c · MN321a · R3 · F3b) 위에서도 열리므로 화면 맨 위(body)에 띄운다
  return createPortal(
    <Sheet title={props.title} onClose={props.onClose} className="time-sheet" screenId={id}>
      {props.sub && <p className="sub">{props.sub}</p>}
      <div className="time-wheel" data-testid={`${id}-wheel`}>
        <WheelCol
          id={id}
          name="오전 오후"
          items={ampmItems}
          sel={w.pm ? 1 : 0}
          cyclic={false}
          onPick={(v) =>
            pick(
              near(fromWheel({ pm: v === 1, h12: w.h12, m: curMin }), v * 720, v * 720 + 720),
              `ampm ${v === 1 ? 'pm' : 'am'}`,
            )
          }
        />
        <WheelCol
          id={id}
          name="시"
          items={hourItems}
          sel={w.h12}
          cyclic
          onPick={(v, how) => {
            // 굴려서 11시 ↔ 12시를 넘으면 오전/오후도 같이(R-1220-04). 행을 눌러 고르면 누른 그대로
            const pm = how === 'scroll' ? hourPm(w.pm, w.h12, v) : w.pm
            const from = hour24(pm, v) * 60
            pick(near(fromWheel({ pm, h12: v, m: curMin }), from, from + 60), `hour ${v} ${how}`)
          }}
        />
        <WheelCol
          id={id}
          name="분"
          items={minItems}
          sel={w.m5}
          cyclic
          onPick={(v) => pick(fromWheel({ pm: w.pm, h12: w.h12, m: v }), `min ${v}`)}
        />
      </div>
      <div>
        <p className="ts-cap">지금 고른 시각에서 옮기기</p>
        <div className="step-row">
          {[-60, -30, 30, 60].map((m) => (
            <button
              key={m}
              type="button"
              data-testid={`${id}-step-${m}`}
              disabled={tooLate(shiftTime(value, m))}
              onClick={() => pick(shiftTime(value, m), `step ${m > 0 ? '+' : ''}${m}`)}
            >
              {`${m < 0 ? '−' : '+'}${Math.abs(m) === 60 ? '1시간' : `${Math.abs(m)}분`}`}
            </button>
          ))}
        </div>
      </div>
      <div className="btn-row ts-foot">
        <button
          type="button"
          className="btn l"
          data-testid={`${id}-close`}
          onClick={() => {
            noteStep('close')
            takeSteps()
            props.onClose()
          }}
        >
          닫기
        </button>
        <button
          type="button"
          className="btn primary l"
          data-testid={`${id}-ok`}
          onClick={() => {
            noteStep(`ok ${value}`)
            logChange({ screen: id, what: 'time.pick', from: props.value || null, to: value, via: takeSteps() })
            props.onPick(value)
          }}
        >
          이 시각으로 정하기
        </button>
      </div>
    </Sheet>,
    document.body,
  )
}

/**
 * X7 태어난 해 고르기 창(명세 v4.24 · 공통 시각창 방식): 해 휠 + ±1 · 10년 + 닫기/정하기.
 * 1900년 ~ 올해. 고른 해(숫자)를 돌려받는다.
 */
export function YearSheet(props: {
  value: number
  max: number
  onPick: (y: number) => void
  onClose: () => void
  /** 태어난 해가 아닐 때(X7h 처음 진단받은 해) */
  title?: string
  label?: (y: number) => string
}) {
  const MIN = 1900
  const clamp = (y: number) => Math.min(props.max, Math.max(MIN, y))
  const [year, setYear] = useState(() => clamp(props.value))
  const items: Item[] = Array.from({ length: props.max - MIN + 1 }, (_, i) => MIN + i).map((y) => ({
    key: String(y),
    label: `${y}년`,
    value: y,
    off: false,
  }))
  return createPortal(
    <Sheet
      title={props.title ?? '태어난 해를 골라 주세요'}
      onClose={props.onClose}
      className="time-sheet"
      screenId="TPY"
    >
      <p className="sub">{props.label?.(year) ?? `${year}년 · ${props.max - year}세`}</p>
      <div className="time-wheel" data-testid="TPY-wheel">
        <WheelCol id="TPY" name="해" items={items} sel={year} cyclic={false} onPick={(v) => setYear(clamp(v))} />
      </div>
      <div className="step-row">
        {[-10, -1, 1, 10].map((d) => (
          <button
            key={d}
            type="button"
            data-testid={`TPY-step-${d}`}
            disabled={clamp(year + d) === year}
            onClick={() => setYear(clamp(year + d))}
          >
            {d < 0 ? `−${-d}년` : `+${d}년`}
          </button>
        ))}
      </div>
      <div className="btn-row ts-foot">
        <button type="button" className="btn l" data-testid="TPY-close" onClick={props.onClose}>
          닫기
        </button>
        <button type="button" className="btn primary l" data-testid="TPY-ok" onClick={() => props.onPick(year)}>
          이 해로 정하기
        </button>
      </div>
    </Sheet>,
    document.body,
  )
}
