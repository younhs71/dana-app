/**
 * TP1 시각 고르기 공통 시트(와이어프레임 B4 v4.7 TP1 · TP1a · TP1b · TP1c, 화면명세 v4.10 2.3a,
 * 디자인퍼블리싱가이드 v1.6 4-10 · dana-b4.css v1.5).
 * 앱 안에서 시각을 고르는 곳은 모두 이 시트를 부른다(폰 기본 시각 고르기 · 원형 시계 · input type=time 쓰지 않음).
 * 부른 화면이 제목 · 부제 · 자주 쓰는 시각 칩을 정하고, '이 시각으로 정하기'를 누르면 'HH:MM'을 돌려받는다.
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ampmLabel, fromWheel, later, readTyped, shiftTime, toMin, wheelOf } from '../app/timePick'
import { Sheet } from './kit'

type Item = { key: string; label: string; value: number; off: boolean }

/** 휠 한 줄(오전/오후 · 시 · 분): 한 행씩 끊어 멈추는 스크롤 · 행을 눌러도 고름. 가운데 행 = 지금 고른 값 */
function WheelCol(props: {
  id: string
  name: string
  items: Item[]
  sel: number
  cyclic: boolean
  onPick: (v: number) => void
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
      if (it && !it.off && it.value !== props.sel) props.onPick(it.value)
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
        if (it && !it.off) props.onPick(it.value)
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
  /** 처음 고른 값 'HH:MM' */
  value: string
  /** ① 자주 쓰는 시각 칩 'HH:MM'(부른 화면이 정함 · 보통 6칸) */
  presets: string[]
  /** ⑤ TP1b 다른 약이 쓰는 시각(MN321a만). 비어 있으면 줄을 숨긴다 */
  others?: { time: string; name: string }[]
  /** TP1c 지난 시각만: 이 시각('HH:MM')보다 뒤는 회색 · 안 눌림 · 숫자로 적어도 안 넘어감 */
  max?: string | null
  /** 화면 이름표(TP1 · TP1b · TP1c) */
  screenId?: string
  onPick: (t: string) => void
  onClose: () => void
}

export function TimeSheet(props: TimeSheetProps) {
  const [value, setValue] = useState(
    props.value && /^\d{1,2}:\d{2}/.test(props.value) ? props.value.slice(0, 5) : '08:00',
  )
  const [typed, setTyped] = useState('')
  const w = wheelOf(value)
  const read = readTyped(typed, w.pm)
  const tooLate = (t: string) => later(t, props.max)
  const bad = read === 'bad' || (typeof read === 'string' && read !== 'bad' && tooLate(read))
  const id = props.screenId ?? (props.max ? 'TP1c' : props.others?.length ? 'TP1b' : 'TP1')
  // 칩 · 휠 · ±분 중 하나를 건드리면 숫자 칸은 지워지고 거기서부터 다시(2.3a)
  const pick = (t: string) => {
    if (tooLate(t)) return
    setTyped('')
    setValue(t)
  }
  const type = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 4)
    setTyped(digits)
    const r = readTyped(digits, w.pm)
    if (typeof r === 'string' && r !== 'bad' && !tooLate(r)) setValue(r)
  }
  const ready = !typed || (typeof read === 'string' && !bad)
  const maxMin = props.max ? toMin(props.max) : Infinity
  const hour24 = (pm: boolean, h12: number) => (h12 % 12) + (pm ? 12 : 0)

  const ampmItems: Item[] = [
    { key: 'am', label: '오전', value: 0, off: false },
    { key: 'pm', label: '오후', value: 1, off: 12 * 60 > maxMin },
  ]
  const hourItems: Item[] = Array.from({ length: 12 }, (_, i) => i + 1).map((h) => ({
    key: String(h),
    label: `${h}시`,
    value: h,
    off: hour24(w.pm, h) * 60 > maxMin,
  }))
  const minItems: Item[] = Array.from({ length: 12 }, (_, i) => i * 5).map((m) => ({
    key: String(m),
    label: `${m}분`,
    value: m,
    off: hour24(w.pm, w.h12) * 60 + m > maxMin,
  }))
  const curMin = Number(value.slice(3, 5))

  const chip = (t: string, label: string, key: string) => (
    <button
      key={key}
      type="button"
      className={['chip', t === value ? 'on' : '', tooLate(t) ? 'dis' : ''].filter(Boolean).join(' ')}
      data-testid={`${id}-chip-${key}`}
      aria-pressed={t === value}
      disabled={tooLate(t)}
      onClick={() => pick(t)}
    >
      {label}
    </button>
  )
  const others = (props.others ?? []).slice(0, 3)
  // 다른 시트(C10 · M8c · MN321a · R3 · F3b) 위에서도 열리므로 화면 맨 위(body)에 띄운다
  return createPortal(
    <Sheet title={props.title} onClose={props.onClose} className="time-sheet" screenId={id}>
      {props.sub && <p className="sub">{props.sub}</p>}
      <div>
        <p className="ts-cap">자주 쓰는 시각</p>
        <div className="chip-grid cols-3">{props.presets.map((t) => chip(t, ampmLabel(t), t.replace(':', '')))}</div>
      </div>
      {others.length > 0 && (
        <div>
          <p className="ts-cap">다른 약이 쓰는 시각</p>
          <div className="chips ts-others">
            {others.map((o) => chip(o.time, `${ampmLabel(o.time)} · ${o.name}`, `other-${o.time.replace(':', '')}`))}
          </div>
        </div>
      )}
      <div className="time-wheel" data-testid={`${id}-wheel`}>
        <WheelCol
          id={id}
          name="오전 오후"
          items={ampmItems}
          sel={w.pm ? 1 : 0}
          cyclic={false}
          onPick={(v) => pick(fromWheel({ pm: v === 1, h12: w.h12, m: curMin }))}
        />
        <WheelCol
          id={id}
          name="시"
          items={hourItems}
          sel={w.h12}
          cyclic
          onPick={(v) => pick(fromWheel({ pm: w.pm, h12: v, m: curMin }))}
        />
        <WheelCol
          id={id}
          name="분"
          items={minItems}
          sel={w.m5}
          cyclic
          onPick={(v) => pick(fromWheel({ pm: w.pm, h12: w.h12, m: v }))}
        />
      </div>
      <label className={typed ? 'field num typing' : 'field num'}>
        <span className="cap">숫자로 적기</span>
        <input
          className="val"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          placeholder="예: 0830"
          aria-label="숫자로 적기"
          data-testid={`${id}-num`}
          value={typed}
          onChange={(e) => type(e.target.value)}
        />
        {typeof read === 'string' && !bad && (
          <span className="tag confirm" data-testid={`${id}-num-result`}>
            → {ampmLabel(read)}
          </span>
        )}
      </label>
      {bad && (
        <p className="ts-bad" role="status" data-testid={`${id}-num-bad`}>
          {read === 'bad' ? '시각을 다시 적어 주세요' : '지금보다 뒤 시각은 못 골라요'}
        </p>
      )}
      <div>
        <p className="ts-cap">지금 고른 시각에서 옮기기</p>
        <div className="step-row">
          {[-30, -10, 10, 30].map((m) => (
            <button
              key={m}
              type="button"
              data-testid={`${id}-step-${m}`}
              disabled={tooLate(shiftTime(value, m))}
              onClick={() => pick(shiftTime(value, m))}
            >
              {m < 0 ? `−${-m}분` : `+${m}분`}
            </button>
          ))}
        </div>
      </div>
      <div className="btn-row ts-foot">
        <button type="button" className="btn l" data-testid={`${id}-close`} onClick={props.onClose}>
          닫기
        </button>
        <button
          type="button"
          className="btn primary l"
          data-testid={`${id}-ok`}
          disabled={!ready}
          onClick={() => props.onPick(value)}
        >
          이 시각으로 정하기
        </button>
      </div>
    </Sheet>,
    document.body,
  )
}
