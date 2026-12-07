import { useEffect, useState } from 'react'
import { useApp } from '../app/context'
import { ro } from '../app/josa'
import { PILL_COLORS, PILL_SHAPES, type DrugHit } from '../data/drugs'
import { Sheet } from '../ui/kit'

/** 약 이름이 정해지면: 허가 목록에서 고르면 품목기준코드, 모양으로 적으면 모양(JSON) */
export interface Picked {
  name: string
  registry?: string
  shape?: string
}

const word = (list: [string, string][], v: string) => list.find(([k]) => k === v)?.[1] ?? v

/** MD1b '그래도 모르겠어요' 이름: 색·모양 → '하얀 둥근 약(새긴 글자)' */
export function shapeName(color: string, form: string, mark: string): string {
  const c = word(PILL_COLORS, color)
  const base = form === '캡슐' ? `${c} 캡슐` : `${c} ${word(PILL_SHAPES, form)} 약`
  return mark.trim() ? `${base}(${mark.trim()})` : base
}

/**
 * MD1 약 이름 찾기: 두세 글자 → 식약처 허가 목록(서버 DB) 후보 10개, 300ms 기다렸다 찾기.
 * 고르지 않고 적은 그대로 넣어도 된다(목록에 없어요). 서버에 닿지 않으면 후보 없이 그대로.
 */
export function DrugNameField(props: { value: string; onChange: (v: string) => void; onPick: (p: Picked) => void }) {
  const app = useApp()
  const [hits, setHits] = useState<DrugHit[] | null>(null)
  const [chosen, setChosen] = useState('')
  useEffect(() => {
    const q = props.value.trim()
    if (q.replace(/\s/g, '').length < 2 || q === chosen) return setHits(null)
    let live = true
    const t = setTimeout(() => {
      app.people
        .searchDrugs(q)
        .then((h) => live && setHits(h))
        .catch(() => live && setHits(null))
    }, 300)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [app.people, props.value, chosen])
  return (
    <>
      <input
        className="field"
        aria-label="약 이름"
        value={props.value}
        maxLength={60}
        autoComplete="off"
        onChange={(e) => {
          setChosen('')
          props.onChange(e.target.value)
        }}
      />
      {hits && hits.length > 0 && (
        <div className="group drug-hits" role="listbox" aria-label="찾은 약">
          {hits.map((h) => (
            <button
              key={h.item_seq}
              role="option"
              aria-selected={false}
              className="row list-row"
              onClick={() => {
                setChosen(h.item_name)
                setHits(null)
                props.onPick({ name: h.item_name, registry: h.item_seq })
              }}
            >
              {h.image_url ? <img className="pill-img" src={h.image_url} alt="" loading="lazy" /> : null}
              <span className="grow">
                {h.item_name}
                <small>{h.entp_name ?? ''}</small>
              </span>
            </button>
          ))}
          <p className="sub">식약처 허가 목록에서 찾았어요. 없으면 적은 이름 그대로 넣어도 돼요</p>
          <p className="sub">사진·정보 출처: 식품의약품안전처</p>
        </div>
      )}
      {hits && hits.length === 0 && <p className="sub">목록에 없어요. 적은 이름 그대로 넣을 수 있어요</p>}
    </>
  )
}

/**
 * MD1b 모양으로 찾기: 새긴 글자 · 모양 · 색(여럿) · 제형 · 분할선 중 아는 것만 → 낱알 사진과 후보.
 * 결과는 참고 정보(약사 확인 안내). 못 찾으면 '하얀 둥근 약'처럼 모양으로 적기.
 */
export function PillFinder(props: { onPick: (p: Picked) => void; onClose: () => void }) {
  const app = useApp()
  const [mark, setMark] = useState('')
  const [shape, setShape] = useState('')
  const [colors, setColors] = useState<string[]>([])
  const [form, setForm] = useState('')
  const [line, setLine] = useState<'' | '-' | '+' | 'none'>('')
  const [hits, setHits] = useState<DrugHit[] | null>(null)
  const [busy, setBusy] = useState(false)
  const none = !mark.trim() && !shape && colors.length === 0 && !form && !line
  async function find() {
    setBusy(true)
    setHits(await app.people.identifyDrugs({ mark, shape, colors, form, line }).catch(() => null))
    setBusy(false)
  }
  // D-114: 색은 두 가지까지 — 셋째를 누르면 안내만
  const [colorNote, setColorNote] = useState(false)
  const toggle = (c: string) =>
    setColors((cs) => {
      if (cs.includes(c)) {
        setColorNote(false)
        return cs.filter((x) => x !== c)
      }
      if (cs.length >= 2) {
        setColorNote(true)
        return cs
      }
      return [...cs, c]
    })
  const chip = (on: boolean) => (on ? 'chip on' : 'chip')
  return (
    <Sheet title="모양으로 찾기" onClose={props.onClose}>
      <p className="sub">아는 것만 골라요. 새겨진 글자가 가장 잘 찾아져요</p>
      <input
        className="field"
        aria-label="새겨진 글자"
        placeholder="새겨진 글자(앞·뒤, 예: A12)"
        maxLength={20}
        value={mark}
        onChange={(e) => setMark(e.target.value)}
      />
      <p className="section">모양</p>
      <div className="chips">
        {PILL_SHAPES.map(([v, w]) => (
          <button
            key={v}
            className={chip(shape === v)}
            aria-pressed={shape === v}
            onClick={() => setShape(shape === v ? '' : v)}
          >
            {w}
          </button>
        ))}
      </div>
      <p className="section">색 · 두 가지까지</p>
      <div className="chips">
        {PILL_COLORS.map(([v, w]) => (
          <button
            key={v}
            className={chip(colors.includes(v))}
            aria-pressed={colors.includes(v)}
            onClick={() => toggle(v)}
          >
            {w}
          </button>
        ))}
      </div>
      {colorNote && (
        <p className="notice" role="status" data-testid="MD1b-color-max">
          두 가지까지 고를 수 있어요
        </p>
      )}
      <p className="section">제형 · 분할선</p>
      <div className="chips">
        {[
          ['', '모름'],
          ['정', '알약'],
          ['캡슐', '캡슐'],
        ].map(([v, w]) => (
          <button key={w} className={chip(form === v)} aria-pressed={form === v} onClick={() => setForm(v)}>
            {w}
          </button>
        ))}
        {(
          [
            ['', '선 모름'],
            ['-', '일자 선'],
            ['+', '십자 선'],
            ['none', '선 없음'],
          ] as const
        ).map(([v, w]) => (
          <button key={w} className={chip(line === v)} aria-pressed={line === v} onClick={() => setLine(v)}>
            {w}
          </button>
        ))}
      </div>
      <button className="btn primary" disabled={none || busy} onClick={find}>
        {busy ? '찾는 중…' : '약 찾기'}
      </button>
      {hits === null && !busy && !none && <p className="sub">찾기를 누르면 후보가 사진과 함께 나와요</p>}
      {hits && hits.length === 0 && <p className="sub">맞는 약을 찾지 못했어요</p>}
      {hits && hits.length > 0 && (
        <div className="group">
          {hits.map((h) => (
            <button
              key={h.item_seq}
              className="row list-row"
              onClick={() => props.onPick({ name: h.item_name, registry: h.item_seq })}
            >
              {h.image_url ? <img className="pill-img big" src={h.image_url} alt="" loading="lazy" /> : null}
              <span className="grow">
                {h.item_name}
                <small>
                  {[h.print_front, h.print_back].filter(Boolean).join(' / ')} {h.color ?? ''} {h.form ?? ''}
                </small>
              </span>
            </button>
          ))}
          <p className="notice">찾은 결과는 약을 알아보는 데 돕는 참고예요. 맞는 약인지는 약사에게 꼭 확인해 주세요</p>
          <p className="sub">사진·정보 출처: 식품의약품안전처</p>
        </div>
      )}
      <button
        className="btn text"
        disabled={!colors[0] || !shape}
        onClick={() =>
          props.onPick({
            name: shapeName(colors[0], shape, mark),
            shape: JSON.stringify({ color: colors.join(','), form: shape, mark: mark.trim() }),
          })
        }
      >
        그래도 모르겠어요 ·{' '}
        {colors[0] && shape
          ? `'${shapeName(colors[0], shape, mark)}'${ro(shapeName(colors[0], shape, mark)).slice(shapeName(colors[0], shape, mark).length)} 넣기` /* D-066 으로/로 */
          : '색과 모양을 고르면 그 이름으로 넣어요'}
      </button>
    </Sheet>
  )
}
