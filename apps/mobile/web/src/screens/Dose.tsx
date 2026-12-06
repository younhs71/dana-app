import { useEffect, useState } from 'react'
import { nameOf, useApp, useRows, useWriterName } from '../app/context'
import { hhmm, localToDate } from '../app/time'
import { josa } from '../app/josa'
import type { Dose } from '../bridge/core'
import { SLOT_LABEL } from '../data/planner'
import { todayIso } from '../data/store'
import { Sheet } from '../ui/kit'
import { Say } from '../ui/yeonami'
import { nowDate } from '../app/clock'

/** 오늘 회차 읽기(네이티브 계산값 + 기록 상태). 쓰고 나면(bump) 다시 */
export function useDoses(date?: string): Dose[] {
  const { store, person, tick } = useApp()
  const [doses, setDoses] = useState<Dose[]>([])
  useEffect(() => {
    if (!person) return
    let live = true
    store.doses(date ?? todayIso(), person).then((d) => live && setDoses(d))
    return () => {
      live = false
    }
  }, [store, person, date, tick])
  return doses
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

export const done = (d: Dose) => d.status === 'taken' || d.status === 'not_taken'

/**
 * I-031: 이미 '먹었어요'인 회차의 시각만 고칠 때는 먹은 시각만 바꾼다 — 처음 적은 사람(entered_by·entered_via)은
 * 그대로(아이가 직접 누른 기록이 '엄마가 대신'으로 바뀌지 않게). 고친 사람은 updated_by에 남는다.
 * 아직 답이 없거나 '안 먹어요'였으면 보통 답하기(store.answer).
 */
export async function takenAt(
  store: {
    write: (t: string, r: Record<string, unknown>) => Promise<unknown>
    answer: (id: string, a: 'taken', o: { takenAt: string; personId?: string }) => Promise<void>
  },
  dose: Dose,
  iso: string,
  personId?: string,
) {
  if (dose.status === 'taken') await store.write('dose_occurrence', { id: dose.id, taken_at: iso })
  else await store.answer(dose.id, 'taken', { takenAt: iso, personId })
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
export function DoseCard(props: { dose: Dose; now?: () => Date }) {
  const app = useApp()
  const { dose } = props
  const [sheet, setSheet] = useState<'later' | 'time' | 'early' | null>(null)
  const skipped = useRows('dose_exception', { occurrence_id: dose.id })
  const occ = useRows('dose_occurrence', { id: dose.id })[0]
  const writerName = useWriterName(app.person)
  const self = app.person === app.me
  const child = app.persons.find((p) => p.id === app.person)?.relation === 'child'
  const yes = self ? '먹었어요' : child ? '먹였어요' : '대신 적기'
  const planned = localToDate(dose.plannedAt)
  const now = (props.now ?? (() => nowDate()))()

  async function answer(a: 'taken' | 'not_taken' | 'later', opts?: { takenAt?: string; minutes?: number }) {
    await app.store.answer(dose.id, a, { ...opts, personId: app.person ?? undefined })
    setSheet(null)
    app.bump()
  }

  function taken() {
    // 예정보다 1시간 넘게 이르면 한 번 더 묻는다(C1 예외)
    if (planned.getTime() - now.getTime() > 3600_000) setSheet('early')
    else void answer('taken')
  }

  if (done(dose)) {
    // D-050: 내가 적은 답만 오른쪽, 아이·다른 가족이 적은 답은 왼쪽에 누가 답했는지(D-030과 같은 기준)
    const writer = occ?.entered_by ? String(occ.entered_by) : ''
    const mine = !writer || writer === app.me
    const who = mine ? '' : writerName(writer)
    return (
      <div className={mine ? 'bubble me' : 'bubble'} aria-label={`${slotName(dose)} 기록`} data-testid="C2-answer">
        {who && <span className="sub">{josa(who, '가')} 답함</span>}
        <div>
          <strong>{dose.status === 'taken' ? '먹었어요' : '안 먹어요'}</strong>
          <span className="sub"> · {slotName(dose)}</span>
          {dose.status === 'taken' && skipped.length > 0 && (
            <span className="sub"> · {skipped.length}개는 안 먹음</span>
          )}
        </div>
        {dose.status === 'taken' && (
          <button className="btn text" onClick={() => setSheet('time')}>
            기록됨 · 시각 고치기
          </button>
        )}
        {sheet === 'time' && (
          <TakenTimeSheet
            dose={dose}
            onPick={async (iso) => {
              await takenAt(app.store, dose, iso, app.person ?? undefined)
              setSheet(null)
              app.bump()
            }}
            onClose={() => setSheet(null)}
          />
        )}
      </div>
    )
  }

  // DEC-017 ①(D-060): 예정(미룬) 시각 1시간 전부터만 답 — 그 전엔 시각만(대화방 D-004 · 오늘 정리 DEC-015와 한 기준)
  const at = dose.status === 'postponed' && dose.movedAt ? Date.parse(dose.movedAt) : planned.getTime()
  if (at - now.getTime() > 3600_000)
    return (
      <Say label={`${slotName(dose)} 물음`}>
        <div className="row" data-testid="C1-later">
          <strong className="grow">{slotName(dose)}</strong>
          <span className="when">{hhmm(dose.movedAt ?? dose.plannedAt)}</span>
        </div>
        <span className="sub">약 먹을 때가 되면 물어볼게요 · 1시간 전부터 적을 수 있어요</span>
      </Say>
    )

  return (
    <Say label={`${slotName(dose)} 물음`}>
      <div className="row">
        <strong className="grow">{slotName(dose)}</strong>
        <span className="when">{hhmm(dose.plannedAt)}</span>
      </div>
      {dose.status === 'postponed' && dose.movedAt && (
        <span className="sub">{hhmm(dose.movedAt)}에 다시 알려 드려요</span>
      )}
      <div>{self ? '먹었어요?' : `${nameOf(app.persons, app.person)} · 먹었어요?`}</div>
      <div style={{ display: 'grid', gap: 8, gridTemplateColumns: '1fr 1fr' }}>
        <button className="btn primary" style={{ gridColumn: '1 / 3', minHeight: 56 }} onClick={taken}>
          {yes}
        </button>
        <button className="btn small" onClick={() => setSheet('later')}>
          {child ? '조금 뒤에' : '조금 있다가'}
        </button>
        <button className="btn small" onClick={() => answer('not_taken')}>
          안 먹어요
        </button>
      </div>
      {sheet === 'later' && (
        <LaterSheet onPick={(m) => answer('later', { minutes: m })} onClose={() => setSheet(null)} />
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
    </Say>
  )
}

/** C9 조금 있다가: 10·20·30분·1시간·식사 뒤(30분)·직접 */
export function LaterSheet(props: { onPick: (minutes: number) => void; onClose: () => void }) {
  const [custom, setCustom] = useState(45)
  return (
    <Sheet title="언제 다시 알려 드릴까요?" onClose={props.onClose}>
      {[
        [10, '10분 뒤'],
        [20, '20분 뒤'],
        [30, '30분 뒤'],
        [60, '1시간 뒤'],
        [30, '식사 뒤'],
      ].map(([m, label]) => (
        <button key={label} className="btn" onClick={() => props.onPick(Number(m))}>
          {label}
        </button>
      ))}
      <div className="row">
        <input
          className="field grow"
          type="number"
          min={5}
          max={600}
          aria-label="직접(분)"
          value={custom}
          onChange={(e) => setCustom(Number(e.target.value))}
        />
        <button className="btn small" onClick={() => props.onPick(Math.max(5, custom))}>
          분 뒤
        </button>
      </div>
      <p className="sub">미룬 시각에 다시 알려 드려요</p>
    </Sheet>
  )
}

/** C10 먹은 시각: 지금 · 5분 전 · 10분 전 · 예정 시각 · 직접. 미래는 못 고름 */
export function TakenTimeSheet(props: {
  dose: Dose
  onPick: (iso: string) => void
  onClose: () => void
  now?: () => Date
}) {
  const now = (props.now ?? (() => nowDate()))()
  const planned = localToDate(props.dose.plannedAt)
  const [direct, setDirect] = useState(
    `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
  )
  const ago = (m: number) => new Date(now.getTime() - m * 60_000)
  const pick = (d: Date) => props.onPick((d > now ? now : d).toISOString())
  const directDate = () => {
    const [h, m] = direct.split(':').map(Number)
    const d = new Date(planned)
    d.setHours(h, m, 0, 0)
    return d
  }
  return (
    <Sheet title="언제 먹었어요?" onClose={props.onClose}>
      <div className="time-grid">
        <button className="btn answer" onClick={() => pick(now)}>
          지금
        </button>
        <button className="btn" onClick={() => pick(ago(5))}>
          5분 전
        </button>
        <button className="btn" onClick={() => pick(ago(10))}>
          10분 전
        </button>
        <button className="btn" disabled={planned > now} onClick={() => pick(planned)}>
          예정 {hhmm(props.dose.plannedAt)}
        </button>
      </div>
      <p className="section">다른 시각</p>
      <div className="row">
        <input
          className="field grow"
          type="time"
          aria-label="먹은 시각 직접"
          value={direct}
          onChange={(e) => setDirect(e.target.value)}
        />
        <button className="btn small answer" disabled={directDate() > now} onClick={() => pick(directDate())}>
          이 시각으로
        </button>
      </div>
      <p className="sub">지금보다 뒤 시각은 못 골라요 · 예정 시각과 많이 떨어지면 '나중에 적음'으로 남아요</p>
    </Sheet>
  )
}

export function countDone(doses: Dose[]): string {
  return `${doses.filter(done).length}/${doses.length}`
}

export function nextDose(doses: Dose[]): Dose | undefined {
  return doses.find((d) => !done(d))
}
