import { useState } from 'react'
import { useApp, useCanWrite, useRows } from '../app/context'
import { nowDate } from '../app/clock'
import type { Row } from '../bridge/core'
import { shortDay } from '../data/recordLines'
import {
  inWindow,
  pickLines,
  type PickLine,
  putRecords,
  SHEET_QUESTION,
  sheetWindow,
  takeOut,
  useSheetItems,
} from '../data/sheetItems'
import { newId } from '../data/store'
import { Sheet } from '../ui/kit'

export interface SheetParts {
  /** 옛 APK(표가 없음)면 false → 두 칸 모두 없음 */
  ready: boolean
  canWrite: boolean
  /** 환자 본인이 고른 것만 있나(머리 글 '내가 넣은 것' / '골라 넣은 것') */
  mine: boolean
  picks: Row[]
  lines: PickLine[]
  questions: Row[]
}

/** X9 ③ · ④에 놓을 것. records: 그 사람의 아픈 곳 기록(최근 1000줄) */
export function useSheetParts(person: string, visits: Row[], visit: Row | undefined, records: Row[]): SheetParts {
  const app = useApp()
  const items = useSheetItems(person)
  const writer = useCanWrite(person)
  const w = sheetWindow(visits, visit)
  const picks = items.picks.filter((p) => inWindow(p, w))
  return {
    ready: items.ready,
    canWrite: writer && w.open,
    mine: person === app.me && picks.every((p) => !p.created_by || p.created_by === app.me),
    picks,
    lines: pickLines(picks, records, w),
    questions: items.questions.filter((q) => inWindow(q, w)),
  }
}

/** X9 ③ 눈여겨볼 기록 · ④ 의사에게 물어볼 것. full: 의사에게 보이는 전체 화면(누르는 것 없음) */
export function SheetItemCards(props: { person: string; parts: SheetParts; full: boolean }) {
  const app = useApp()
  const { lines, questions, picks } = props.parts
  const edit = props.parts.canWrite && !props.full
  const [out, setOut] = useState<PickLine | null>(null)
  const [ask, setAsk] = useState<{ row: Row | null } | null>(null)
  if (!props.parts.ready) return null
  return (
    <>
      {(lines.length > 0 || edit) && (
        <>
          <div className="hx-sec">
            <b>
              ③ 눈여겨볼 기록
              {lines.length > 0 && (props.parts.mine ? ' · 내가 넣은 것' : ' · 골라 넣은 것')}
            </b>
          </div>
          <section className="card x9-lines" data-testid="X9-picks">
            {lines.length === 0 && (
              <p className="sub">지난 기록에서 &lsquo;진료 한 장에 넣기&rsquo;를 누르면 여기 모여요</p>
            )}
            {lines.map((l) => {
              const inner = (
                <>
                  <span className="when">{shortDay(l.date)}</span>
                  <i className="dot" aria-hidden />
                  <span className="grow">
                    <b>{l.what}</b>
                    {l.memo && <small>메모: {l.memo}</small>}
                  </span>
                  <span className="at">{l.when}</span>
                </>
              )
              return edit ? (
                <button key={l.id} className="x9-pick" data-testid="X9-pick" onClick={() => setOut(l)}>
                  {inner}
                </button>
              ) : (
                <div key={l.id} className="x9-pick" data-testid="X9-pick">
                  {inner}
                </div>
              )
            })}
          </section>
        </>
      )}
      {(questions.length > 0 || edit) && (
        <>
          <div className="hx-sec">
            <b>④ 의사에게 물어볼 것</b>
          </div>
          <section className="card x9-lines" data-testid="X9-questions">
            {questions.map((q) =>
              edit ? (
                <button key={q.id} className="x9-ask" data-testid="X9-question" onClick={() => setAsk({ row: q })}>
                  · {String(q.body)}
                </button>
              ) : (
                <p key={q.id} className="x9-ask" data-testid="X9-question">
                  · {String(q.body)}
                </p>
              ),
            )}
            {edit && (
              <button className="x9-add" onClick={() => setAsk({ row: null })}>
                ＋ 적기
              </button>
            )}
          </section>
        </>
      )}
      {out && (
        <Sheet title="이 기록을 한 장에서 뺄까요?" onClose={() => setOut(null)} screenId="X9r">
          <p className="sub">
            {shortDay(out.date)} {out.what} · 지난 기록에는 그대로 남아요
          </p>
          <button
            className="btn primary"
            onClick={async () => {
              setOut(null)
              await takeOut(app.store, picks, out.id)
              app.bump()
            }}
          >
            뺄게요
          </button>
          <button className="btn text" onClick={() => setOut(null)}>
            그대로 둘게요
          </button>
        </Sheet>
      )}
      {ask && <QuestionSheet person={props.person} row={ask.row} onClose={() => setAsk(null)} />}
    </>
  )
}

/** X9q 물어볼 것 적기 · 고치기 */
function QuestionSheet(props: { person: string; row: Row | null; onClose: () => void }) {
  const app = useApp()
  const { row } = props
  const [body, setBody] = useState(String(row?.body ?? ''))
  async function save(remove = false) {
    props.onClose()
    if (remove) await app.store.write(SHEET_QUESTION, { id: row!.id, version: row!.version }, { delete: true })
    else
      await app.store.write(
        SHEET_QUESTION,
        row
          ? { id: row.id, version: row.version, body: body.trim() }
          : { id: newId(), person_id: props.person, body: body.trim(), added_at: nowDate().toISOString() },
      )
    app.bump()
  }
  return (
    <Sheet title="의사에게 물어볼 것" onClose={props.onClose} screenId="X9q">
      <textarea
        className="field big"
        aria-label="의사에게 물어볼 것"
        autoFocus={!row}
        rows={3}
        maxLength={200}
        placeholder="약을 늘린 뒤 낮에 졸려요"
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <p className="sub">진료가 끝나면 다음 한 장은 새로 시작해요</p>
      <button className="btn primary" disabled={!body.trim()} onClick={() => save()}>
        저장
      </button>
      {row && (
        <button className="btn text" onClick={() => save(true)}>
          지우기
        </button>
      )}
    </Sheet>
  )
}

/** R1 기록 카드 단추: 다음 진료 한 장에 넣고 한 장(X9)을 연다. 이미 넣었으면 '넣었어요'(누르면 한 장으로) */
export function PutOnSheet(props: { record: Row; open: () => void }) {
  const app = useApp()
  const person = String(props.record.person_id)
  const canWrite = useCanWrite(person)
  const { picks } = useSheetItems(person)
  const visits = useRows('visit', { person_id: person })
  const w = sheetWindow(visits)
  const inIt = picks.some((p) => String(p.record_id) === props.record.id && inWindow(p, w))
  const [busy, setBusy] = useState(false)
  if (!canWrite) return null
  return (
    <button
      className="btn xs primary-soft"
      disabled={busy}
      onClick={async () => {
        if (!inIt) {
          setBusy(true)
          try {
            if (await putRecords(app.store, person, [props.record.id])) app.bump()
          } finally {
            setBusy(false)
          }
        }
        props.open()
      }}
    >
      {inIt ? '진료 한 장에 넣었어요' : '진료 한 장에 넣기'}
    </button>
  )
}
