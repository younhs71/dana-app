import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useApp, useCanWrite, useRows, useWriteState } from '../app/context'
import { josa } from '../app/josa'
import { placePickOn } from '../app/switches'
import type { Row } from '../bridge/core'
import { loadDict } from '../data/drugDictStore'
import {
  addPlace,
  bookOf,
  fitFirst,
  inOrder,
  isEtc,
  NAME_MAX,
  noteGone,
  oftenOf,
  orderPlaces,
  placeKey,
  refit,
  refitPlan,
  tipsOf,
  type PlaceBook,
  type Refit,
  type Tips,
} from '../data/places'
import { shown, truthy } from '../data/rows'
import { Screen, Sheet, TestScope, useGuide } from '../ui/kit'
import { LineSvg } from './HomeCards'
import { SickCardEdit } from './SickCard'

const SEARCH = 'M11 4.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13M20 20l-4.2-4.2'
/** 처음 맞출 때 사전 열기를 기다리는 가장 긴 시간. 넘으면 지금 목록 그대로 보인다 */
const WAIT_MS = 1500
/** S9 '더해 볼 만한 곳' 칩 수: 두 줄 안쪽(희성님 12/28) */
const MORE_MAX = 6

/**
 * 아픈 곳을 고르는 화면을 처음 여는 순간 목록을 병과 약에 맞춘다(명세 v4.110).
 * ready: 목록을 보여도 되는지(맞추는 동안 옛 목록이 잠깐 보였다 바뀌지 않게) · fitted: 방금 맞췄는지
 */
export function useFitFirst(person: string | null, on = true): { ready: boolean; fitted: boolean } {
  const { store, bump } = useApp()
  const can = useCanWrite(person ?? undefined)
  const active = on && placePickOn() && can && Boolean(person)
  const [state, setState] = useState({ ready: false, fitted: false })
  useEffect(() => {
    if (!active) return
    let live = true
    const inTime = () => Promise.race([loadDict(), new Promise<null>((r) => setTimeout(() => r(null), WAIT_MS))])
    fitFirst(store, person!, inTime)
      .catch(() => false)
      .then((fitted) => {
        if (fitted) bump()
        if (live) setState((s) => ({ ready: true, fitted: s.fitted || fitted }))
      })
    return () => {
      live = false
    }
  }, [active, person, store, bump])
  return active ? state : { ready: true, fitted: false }
}

/** 말 사전과, 이 사람의 병 · 약에서 온 말(사전을 못 받았으면 null) */
export function usePlaceBook(person: string | null): { book: PlaceBook | null; tips: Tips } {
  const { store, tick } = useApp()
  const [got, setGot] = useState<{ book: PlaceBook | null; tips: Tips }>({
    book: null,
    tips: { conds: [], drugs: [] },
  })
  useEffect(() => {
    if (!person || !placePickOn()) return
    let live = true
    loadDict()
      .then(async (dict) => {
        const book = bookOf(dict)
        if (dict && book && live) {
          const tips = await tipsOf(store, person, dict, book)
          if (live) setGot({ book, tips })
        }
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [store, person, tick])
  return got
}

/** 권할 수 있는데 아직 목록에도 숨겨 둔 곳에도 없는 말. 병에서 온 것이 앞 */
export function moreOf(tips: Tips, rows: Row[]): string[] {
  const have = new Set(rows.map((r) => placeKey(r.name)))
  return [...new Set([...tips.conds, ...tips.drugs].map((t) => t.word.name))].filter((n) => !have.has(placeKey(n)))
}

/** S9w 왜 이 곳인가요? 어디서 온 말인지만 말하고, 어느 약인지는 적지 않는다 */
export function WhySheet(props: { names: string[]; book: PlaceBook | null; tips: Tips; onClose: () => void }) {
  const { book, tips } = props
  const base: string[] = []
  const drug: string[] = []
  const cond = new Map<string, string[]>()
  for (const name of props.names) {
    const w = book?.word(name)
    const from = tips.conds.find((t) => t.word === w)?.from
    if (!w) continue
    if (w.base !== null) base.push(name)
    else if (from?.kind === 'cond') cond.set(from.cond, [...(cond.get(from.cond) ?? []), name])
    else if (tips.drugs.some((t) => t.word === w)) drug.push(name)
    else if (w.fill !== null) base.push(name)
  }
  const rows: [string[], string][] = [
    [base, '누구에게나 보여 드려요'],
    ...[...cond].map(([c, list]): [string[], string] => [
      list,
      `${josa(c, '가')} 있는 사람들이 많이 겪는다고 답한 곳이에요`,
    ]),
    [drug, '넣으신 약의 식약처 허가 문서에 적힌 말이에요'],
  ]
  return (
    <TestScope id="S9w">
      <Sheet title="왜 이 곳인가요?" className="pl-sheet" screenId="S9w" closeX onClose={props.onClose}>
        {rows
          .filter(([list]) => list.length)
          .map(([list, text]) => (
            <div key={text} className="pl-why">
              <b>{list.join(' · ')}</b>
              <p>{text}</p>
            </div>
          ))}
        <p className="pl-note">
          약이나 병 때문인지는 다나가 알 수 없어요. 불편하면 적어 두고 의사나 약사에게 물어봐 주세요.
        </p>
        <button className="btn l primary" data-testid="S9w-ok" onClick={props.onClose}>
          알겠어요
        </button>
      </Sheet>
    </TestScope>
  )
}

/**
 * S1o 그 밖 적기. 말 사전에서 찾거나 적은 대로 쓴다. 여기서는 고르기만 하고 저장은 부른 화면이 한다
 * inList: S9에서 연 것('목록에 더하기') · rest: 칸에 못 들어간 내 목록의 곳. 적기 전에 먼저 보여 준다
 */
export function PlaceSearch(props: {
  person: string
  rows: Row[]
  inList?: boolean
  rest?: Row[]
  onPick: (name: string, keep: boolean) => void
  onClose: () => void
}) {
  const { book } = usePlaceBook(props.person)
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [keep, setKeep] = useState(true)
  const text = q.trim()
  const k = placeKey(text)
  const rows = props.rows.filter((r) => !r.deleted_at && !isEtc(r))
  // 사전에 없는, 내가 더한 곳도 찾는다
  const own = k ? rows.filter((r) => !book?.word(r.name) && placeKey(r.name).includes(k)) : []
  const hits = [
    ...own.map((r) => ({ name: String(r.name), like: null })),
    ...(book?.search(text) ?? []).map(({ word, like }) => ({ name: word.name, like })),
  ]
  const same = hits.some((h) => placeKey(h.name) === k)
  const say = (name: string, like: string | null) => {
    const row = rows.find((r) => placeKey(r.name) === placeKey(name))
    const where = row ? (shown(row) ? '지금 목록에 있어요' : '숨겨 둔 곳에 있어요') : ''
    return [like && `비슷한 말 · ${like}`, where].filter(Boolean).join(' · ')
  }
  const label = props.inList ? '목록에 더하기' : '이 곳으로 적기'
  const guide = useGuide(
    !picked,
    k || props.rest?.length ? '아래에서 한 곳을 골라 주세요' : '어디가 불편한지 적어 주세요',
    'place-q',
  )
  const choice = (name: string, title: string, sub: string) => (
    <button
      key={title}
      className="pl-res"
      role="radio"
      aria-checked={picked === name}
      data-testid="S1o-result"
      onClick={() => setPicked(name)}
    >
      <i className={picked === name ? 'pl-dot on' : 'pl-dot'} aria-hidden />
      <span>
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
    </button>
  )
  return (
    <TestScope id="S1o">
      <Sheet title="어디가 불편한가요?" className="pl-sheet" screenId="S1o" closeX onClose={props.onClose}>
        <div className="pl-search">
          <LineSvg d={SEARCH} />
          <input
            id="place-q"
            aria-label="불편한 곳"
            placeholder="예: 저려, 무릎"
            autoFocus
            value={q}
            maxLength={NAME_MAX}
            onChange={(e) => {
              setQ(e.target.value)
              setPicked(null)
            }}
          />
          {q && (
            <button aria-label="지우기" onClick={() => (setQ(''), setPicked(null))}>
              ×
            </button>
          )}
        </div>
        {!k && Boolean(props.rest?.length) && (
          <div className="pl-results" role="radiogroup" aria-label="내 목록의 다른 곳">
            {props.rest!.map((r) => choice(String(r.name), String(r.name), '지금 목록에 있어요'))}
          </div>
        )}
        {k && (
          <div className="pl-results" role="radiogroup" aria-label="찾은 곳">
            {hits.map((h) => choice(h.name, h.name, say(h.name, h.like)))}
            {!same &&
              k !== placeKey('그 밖') &&
              choice(text, `적은 대로 쓰기 '${text}'`, '목록에 없어도 그대로 남아요')}
          </div>
        )}
        {!props.inList && (
          <Toggle
            title="다음에도 보이기"
            sub="끄면 이번 기록에만 써요"
            on={keep}
            testid="S1o-keep"
            onClick={() => setKeep((v) => !v)}
          />
        )}
        {guide.note}
        <button
          className="btn l primary"
          data-testid="S1o-ok"
          {...guide.button}
          onClick={() => !guide.blocked() && props.onPick(picked!, props.inList || keep)}
        >
          {label}
        </button>
      </Sheet>
    </TestScope>
  )
}

function Toggle(props: { title: string; sub: string; on: boolean; testid: string; onClick: () => void }) {
  return (
    <button
      className="pl-line"
      role="switch"
      aria-checked={props.on}
      data-testid={props.testid}
      onClick={props.onClick}
    >
      <span>
        <b>{props.title}</b>
        <small>{props.sub}</small>
      </span>
      <i className={props.on ? 'switch on' : 'switch'} aria-hidden />
    </button>
  )
}

/** S9f 목록 새로 맞추기: 바뀔 것을 먼저 보여 주고, 눌러야 바꾼다 */
function RefitSheet(props: { plan: Refit; onOk: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const { stay, fresh, hide } = props.plan
  const rows: [string[], string][] = [
    [fresh, '새로 보여요'],
    [hide, '숨겨 둔 곳으로 가요'],
    [stay, '그대로 보여요'],
  ]
  return (
    <TestScope id="S9f">
      <Sheet title="이렇게 바꿀까요?" className="pl-sheet" screenId="S9f" closeX onClose={props.onClose}>
        {rows
          .filter(([list]) => list.length)
          .map(([list, text]) => (
            <div key={text} className="pl-why">
              <b>{list.join(' · ')}</b>
              <p>{text}</p>
            </div>
          ))}
        <p className="pl-note">적은 기록은 그대로 남아요. 숨긴 곳은 언제든 다시 보이게 할 수 있어요.</p>
        <button
          className="btn l primary"
          data-testid="S9f-ok"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            void props.onOk().finally(() => setBusy(false))
          }}
        >
          이대로 바꾸기
        </button>
        <button className="btn text" data-testid="S9f-no" onClick={props.onClose}>
          그대로 둘게요
        </button>
      </Sheet>
    </TestScope>
  )
}

/** S9 아픈 곳 목록 설정: 보여요 · 더해 볼 만한 곳 · 숨겨 둔 곳 */
export function PlaceLists(props: { onBack: () => void }) {
  const app = useApp()
  const person = app.person!
  const can = useCanWrite(person)
  const denied = useWriteState(person) === 'no'
  const all = inOrder(useRows('symptom_place', { person_id: person }, 'sort_order')).filter((r) => !isEtc(r))
  const often = oftenOf(useRows('chat_message', { person_id: person }, 'created_at desc', 500))
  const { book, tips } = usePlaceBook(person)
  const [edit, setEdit] = useState<string | null>(null)
  const [why, setWhy] = useState(false)
  const [find, setFind] = useState(false)
  const [open, setOpen] = useState(false)
  const see = all.filter(shown)
  const hidden = all.filter((r) => !shown(r))
  const more = moreOf(tips, all).slice(0, MORE_MAX)
  const editing = all.find((r) => r.id === edit)
  const [plan, setPlan] = useState<Refit | null>(null)
  const [fit, setFit] = useState(false)
  useEffect(() => {
    let live = true
    if (book)
      refitPlan(app.store, person, book, tips)
        .then((p) => live && setPlan(p))
        .catch(() => undefined)
    return () => {
      live = false
    }
  }, [app.store, app.tick, person, book, tips])
  const add = async (name: string) => {
    await addPlace(app.store, person, name)
    app.bump()
  }
  const sub = (r: Row) =>
    [
      often.has(placeKey(r.name)) && '자주 아픈 곳',
      truthy(r.important) && '중요 증상',
      Boolean(r.sick_card || r.guide) && '아플 때 카드',
    ]
      .filter(Boolean)
      .join(' · ')
  return (
    <Screen
      id="S9"
      title="아픈 곳 목록 설정"
      onBack={props.onBack}
      footer={
        <button className="btn l primary" data-testid="S9-add" disabled={!can} onClick={() => setFind(true)}>
          ＋ 다른 곳 더하기
        </button>
      }
    >
      {denied && (
        <p className="notice" role="status" data-testid="S9-readonly">
          보기만이라 바꿀 수 없어요
        </p>
      )}
      <fieldset className="plain pl-list" disabled={!can}>
        <p className="pl-lab">
          <span>기록할 때 보여요 · {see.length}개</span>
          {see.length > 1 && <em>≡ 끌어서 순서</em>}
        </p>
        <OrderList
          key={see.map((r) => r.id).join()}
          rows={see}
          sub={sub}
          onOpen={setEdit}
          onOrder={async (ids) => {
            await orderPlaces(app.store, await app.store.select('symptom_place', { person_id: person }), ids)
            app.bump()
          }}
        />
        {plan && (
          <div className="card pl-hidden">
            <button className="pl-row" data-testid="S9-refit" onClick={() => setFit(true)}>
              <b>목록 새로 맞추기</b>
              <small>병과 약에 맞춰요 ›</small>
            </button>
          </div>
        )}
        {more.length > 0 && (
          <>
            <p className="pl-lab">
              <span>더해 볼 만한 곳</span>
              <button data-testid="S9-why" onClick={() => setWhy(true)}>
                왜 이 곳인가요? ›
              </button>
            </p>
            <div className="pl-chips">
              {more.map((n) => (
                <button key={n} className="pl-chip" data-testid="S9-more" onClick={() => void add(n)}>
                  ＋ {n}
                </button>
              ))}
            </div>
          </>
        )}
        {hidden.length > 0 && (
          <div className="card pl-hidden">
            <button className="pl-row" aria-expanded={open} data-testid="S9-hidden" onClick={() => setOpen((v) => !v)}>
              <b>숨겨 둔 곳</b>
              <small>{open ? '접기' : `${hidden.map((r) => String(r.name)).join(' · ')} ›`}</small>
            </button>
            {open &&
              hidden.map((r) => (
                <button key={r.id} className="pl-row" data-testid="S9-hidden-place" onClick={() => setEdit(r.id)}>
                  <b>{String(r.name)}</b>
                  <span aria-hidden>›</span>
                </button>
              ))}
          </div>
        )}
      </fieldset>
      {editing && <PlaceEdit place={editing} person={person} onClose={() => setEdit(null)} />}
      {can && fit && plan && (
        <RefitSheet
          plan={plan}
          onClose={() => setFit(false)}
          onOk={async () => {
            await refit(app.store, person, plan)
            setFit(false)
            app.bump()
          }}
        />
      )}
      {why && <WhySheet names={more} book={book} tips={tips} onClose={() => setWhy(false)} />}
      {find && (
        <PlaceSearch
          person={person}
          rows={all}
          inList
          onClose={() => setFind(false)}
          onPick={async (name) => {
            await add(name)
            setFind(false)
          }}
        />
      )}
    </Screen>
  )
}

/** ≡을 끌거나(손가락) 위 · 아래 단추로(화면 읽기 · 자판) 차례를 바꾸는 목록 */
function OrderList(props: {
  rows: Row[]
  sub: (r: Row) => string
  onOpen: (id: string) => void
  onOrder: (ids: string[]) => Promise<void>
}) {
  const [ids, setIds] = useState(props.rows.map((r) => r.id))
  const [drag, setDrag] = useState<string | null>(null)
  const [said, setSaid] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const list = ids.map((id) => props.rows.find((r) => r.id === id)!).filter(Boolean)
  const moved = (id: string, to: number) => {
    const next = ids.filter((x) => x !== id)
    next.splice(to, 0, id)
    return next
  }
  const step = (r: Row, by: number) => {
    const to = ids.indexOf(r.id) + by
    if (to < 0 || to >= ids.length) return
    const next = moved(r.id, to)
    setIds(next)
    setSaid(`${String(r.name)} ${to + 1}번째`)
    void props.onOrder(next)
  }
  const move = (e: PointerEvent) => {
    if (!drag || !box.current) return
    const seats = [...box.current.children].map((c) => c.getBoundingClientRect())
    const to = seats.findIndex((s) => e.clientY < s.bottom)
    const at = to < 0 ? seats.length - 1 : to
    if (ids[at] !== drag) setIds(moved(drag, at))
  }
  const drop = () => {
    if (!drag) return
    setDrag(null)
    if (ids.some((id, i) => id !== props.rows[i]?.id)) void props.onOrder(ids)
  }
  const keys = (e: KeyboardEvent, r: Row) => {
    const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    if (!by) return
    e.preventDefault()
    step(r, by)
  }
  return (
    <>
      <div className="card pl-order" ref={box} data-testid="S9-order">
        {list.map((r) => (
          <div key={r.id} className={drag === r.id ? 'pl-row drag' : 'pl-row'}>
            <button
              className="pl-grip"
              aria-label={`${String(r.name)} 순서 바꾸기`}
              data-testid="S9-grip"
              onKeyDown={(e) => keys(e, r)}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId)
                setDrag(r.id)
              }}
              onPointerMove={move}
              onPointerUp={drop}
              onPointerCancel={drop}
            >
              ≡
            </button>
            <button className="pl-name" data-testid="S9-name" onClick={() => props.onOpen(r.id)}>
              <span>
                <b>{String(r.name)}</b>
                {props.sub(r) && <small>{props.sub(r)}</small>}
              </span>
              <span aria-hidden>›</span>
            </button>
            <button className="pl-sr" onClick={() => step(r, -1)}>
              {String(r.name)} 위로
            </button>
            <button className="pl-sr" onClick={() => step(r, 1)}>
              {String(r.name)} 아래로
            </button>
          </div>
        ))}
      </div>
      <p className="pl-sr" role="status">
        {said}
      </p>
    </>
  )
}

/** S9e 한 곳을 눌렀을 때: 보이기 · 중요 증상 · 아플 때 카드 · 지우기 */
function PlaceEdit(props: { place: Row; person: string; onClose: () => void }) {
  const app = useApp()
  const { place: p } = props
  const [card, setCard] = useState(false)
  const [drop, setDrop] = useState(false)
  const visible = shown(p)
  const important = truthy(p.important)
  if (card) return <SickCardEdit place={p} onClose={() => setCard(false)} />
  if (drop)
    return (
      <Sheet title={`${josa(p.name, '를')} 지울까요?`} onClose={() => setDrop(false)}>
        <p className="sub">목록에서 없어지고 되돌릴 수 없어요. 지금까지 적은 기록은 그대로 남아요.</p>
        <button
          className="btn warn"
          data-testid="S9e-delete-ok"
          onClick={async () => {
            await app.store.write('symptom_place', { id: p.id }, { delete: true })
            noteGone(props.person, p.name)
            app.bump()
            props.onClose()
          }}
        >
          지울게요
        </button>
        <button className="btn text" onClick={() => setDrop(false)}>
          그대로 둘게요
        </button>
      </Sheet>
    )
  const save = async (row: Partial<Row>) => {
    await app.store.write('symptom_place', { id: p.id, ...row })
    app.bump()
  }
  return (
    <TestScope id="S9e">
      <Sheet title={String(p.name)} className="pl-sheet" screenId="S9e" closeX onClose={props.onClose}>
        <div>
          <Toggle
            title="기록할 때 보이기"
            sub="끄면 숨겨 둔 곳으로 가요 · 기록은 남아요"
            on={visible}
            testid="S9e-visible"
            onClick={() =>
              // 다시 보이면 맨 뒤(그 밖 앞)로
              visible
                ? void save({ visible: false })
                : void addPlace(app.store, props.person, String(p.name)).then(app.bump)
            }
          />
          <Toggle
            title="중요 증상으로"
            sub="기록할 때 시간을 재요 · 의료진 안내에 따라 켜 주세요"
            on={important}
            testid="S9e-important"
            onClick={() => void save({ important: !important })}
          />
          <button className="pl-line" data-testid="S9e-card" onClick={() => setCard(true)}>
            <span>
              <b>아플 때 카드</b>
              <small>병원에서 알려 준 안내를 적어 둬요</small>
            </span>
            <span aria-hidden>›</span>
          </button>
          <button className="pl-line danger" data-testid="S9e-delete" onClick={() => setDrop(true)}>
            <span>
              <b>목록에서 지우기</b>
              <small>지금까지 적은 기록은 그대로 남아요</small>
            </span>
            <span aria-hidden>›</span>
          </button>
        </div>
      </Sheet>
    </TestScope>
  )
}
