import { useEffect, useState } from 'react'
import { useApp, useRelationName, useRows } from '../app/context'
import { placePickOn } from '../app/switches'
import { nowDate } from '../app/clock'
import type { Row } from '../bridge/core'
import {
  addPlace,
  askSince,
  countPlaces,
  inOrder,
  PLACE_ASKS,
  placeAsks,
  placeKey,
  readAsk,
  registerPlaces,
} from '../data/places'
import { loadDict } from '../data/drugDictStore'
import { lineBy } from '../data/recordLines'
import { runScenarios } from '../data/scenarioRun'
import { scenarioButtons, type ScenarioButton } from '../data/scenarioButtons'
import { setting } from '../data/settings'
import { Sheet, TestScope, useGuide } from '../ui/kit'
import { Say } from '../ui/yeonami'
import { moreOf, usePlaceBook } from './Places'

/** 이 방을 열 때 한 번 권할 말이 있는지 본다(run: 이 폰이 묻는 자리인지). 답: 권하는 말을 보여도 되는 폰인지 */
export function usePlaceAsks(person: string | null, run: boolean): boolean {
  const { store, bump } = useApp()
  const on = placePickOn()
  useEffect(() => {
    if (!on || !run || !person) return
    placeAsks(store, person, loadDict)
      .then((asks) => runScenarios(store, person, { placeAsks: asks }, [...PLACE_ASKS]))
      .then((n) => n && bump())
      .catch(() => undefined)
  }, [on, run, person, store, bump])
  return on
}

/** C2d 등록한 뒤: 기록 줄 + [목록 고치기] + 여남이 한마디 */
export function PlaceSet(props: { msg: Row; edit?: () => void }) {
  const relationName = useRelationName(String(props.msg.person_id))
  return (
    <>
      <div className="pill-note pl-set" data-testid="C2-record-line">
        <span>
          {String(props.msg.body ?? '')}
          {lineBy(props.msg, String(props.msg.person_id), relationName)}
        </span>
        {props.edit && (
          <button className="pl-go" data-testid="C2d-edit" onClick={props.edit}>
            목록 고치기 ›
          </button>
        )}
      </div>
      <Say>등록해 뒀어요. 다음에 적을 때 맨 앞에 보여 드릴게요</Say>
    </>
  )
}

/**
 * C2w 자주 아픈 곳 등록 권하기(SC19) · C2m 새 약 뒤 적을 곳 더하기(SC20)의 말풍선 속.
 * canAnswer: 목록을 고칠 수 있는 사람(본인 · 대신 적기가 켜진 보호자)에게만 단추
 */
export function PlaceAsk(props: { msg: Row; canAnswer: boolean }) {
  const app = useApp()
  const { msg } = props
  const person = String(msg.person_id)
  const code = String(msg.scenario_code)
  const def = useRows('scenario_def', { code })[0]
  const ask = readAsk(msg.body, def?.text)
  const names = ask.places.map((p) => p.name)
  const [pick, setPick] = useState(false)
  const [busy, setBusy] = useState(false)
  const open = msg.state === 'open'
  const buttons = scenarioButtons(code, def?.buttons)

  async function done(b: ScenarioButton, work?: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    try {
      await work?.()
      await app.store.write('chat_message', { id: msg.id, state: 'answered' })
      app.people.metric('scenario_answered', { code, answer: String(Math.max(0, buttons.indexOf(b))) })
      app.bump()
    } finally {
      setBusy(false)
    }
  }
  const each = async (visible: boolean) => {
    for (const n of names) await addPlace(app.store, person, n, { visible })
  }
  function answer(b: ScenarioButton) {
    if (b.action === 'register_places') return done(b, () => registerPlaces(app.store, person, app.me!, names))
    if (b.action === 'pick_places') return setPick(true)
    if (b.action === 'add_places') return done(b, () => each(true))
    if (b.action === 'hide_places') return done(b, () => each(false))
    return done(b)
  }
  const later = buttons.filter((b) => b.action === 'later')
  const picking = buttons.find((b) => b.action === 'pick_places')
  return (
    <div className="pl-ask" data-testid={code === 'SC19' ? 'C2w-ask' : 'C2m-ask'}>
      <strong className="sc-q">{ask.head}</strong>
      {code === 'SC19' ? (
        <dl className="pl-count">
          {ask.places.map((p) => (
            <div key={p.name}>
              <dt>{p.name}</dt>
              {p.n !== null && <dd>{p.n}번</dd>}
            </div>
          ))}
        </dl>
      ) : (
        <div className="pl-chips">
          {names.map((n) => (
            <span key={n} className="pl-chip">
              {n}
            </span>
          ))}
        </div>
      )}
      {open && <p>{ask.note}</p>}
      {open && props.canAnswer && (
        <>
          <div className="sc-btns">
            {buttons
              .filter((b) => b.action !== 'later')
              .map((b, i) => (
                <button
                  key={b.label}
                  className={i === 0 ? 'btn s pri' : 'btn s'}
                  disabled={busy}
                  onClick={() => void answer(b)}
                >
                  {b.label}
                </button>
              ))}
          </div>
          {later.map((b) => (
            <button key={b.label} className="pl-later" disabled={busy} onClick={() => void answer(b)}>
              {b.label}
            </button>
          ))}
        </>
      )}
      {pick && (
        <PickSheet
          person={person}
          onClose={() => setPick(false)}
          onOk={(list) => {
            setPick(false)
            if (picking) void done(picking, () => registerPlaces(app.store, person, app.me!, list))
          }}
        />
      )}
    </div>
  )
}

/** S9r 골라서 등록. 두 번 이상 적은 곳은 골라진 채. 마음 · 급한 말도 적었으면 보인다 */
function PickSheet(props: { person: string; onClose: () => void; onOk: (names: string[]) => void }) {
  const recs = useRows('symptom_record', { person_id: props.person }, 'local_date desc', 500)
  const rows = inOrder(useRows('symptom_place', { person_id: props.person }, 'sort_order'))
  const { tips } = usePlaceBook(props.person)
  const wrote = countPlaces(recs, askSince(nowDate()))
  const [on, setOn] = useState<Record<string, boolean>>({})
  const picked = (name: string, n: number) => on[name] ?? n >= setting('place_ask_times_min')
  const wroteKeys = new Set(wrote.map((w) => placeKey(w.name)))
  const more = moreOf(tips, rows).filter((n) => !wroteKeys.has(placeKey(n)))
  const list = [...wrote.filter((w) => picked(w.name, w.n)).map((w) => w.name), ...more.filter((n) => on[n])]
  const flip = (name: string, now: boolean) => setOn((v) => ({ ...v, [name]: !now }))
  const guide = useGuide(!list.length, '한 곳 이상 골라 주세요')
  return (
    <TestScope id="S9r">
      <Sheet title="자주 아픈 곳 등록" className="pl-sheet" screenId="S9r" closeX onClose={props.onClose}>
        <div>
          {wrote.map((w) => {
            const now = picked(w.name, w.n)
            return (
              <button
                key={w.name}
                className="pl-pick"
                role="checkbox"
                aria-checked={now}
                data-testid="S9r-place"
                onClick={() => flip(w.name, now)}
              >
                <i className="pl-check" aria-hidden>
                  {now ? '✓' : ''}
                </i>
                <b>{w.name}</b>
                <small>일주일에 {w.n}번</small>
              </button>
            )
          })}
        </div>
        {more.length > 0 && (
          <>
            <p className="pl-lab">더 고를 수 있어요</p>
            <div className="pl-chips">
              {more.slice(0, 6).map((n) => (
                <button
                  key={n}
                  className={on[n] ? 'pl-chip on' : 'pl-chip'}
                  aria-pressed={Boolean(on[n])}
                  onClick={() => flip(n, Boolean(on[n]))}
                >
                  {on[n] ? `${n} ✓` : `＋ ${n}`}
                </button>
              ))}
            </div>
          </>
        )}
        <p className="sub">고른 곳이 맨 앞으로 와요. 나머지도 그대로 있어요.</p>
        {guide.note}
        <button
          className="btn l primary"
          data-testid="S9r-ok"
          {...guide.button}
          onClick={() => !guide.blocked() && props.onOk(list)}
        >
          {list.length}곳 등록하기
        </button>
      </Sheet>
    </TestScope>
  )
}
