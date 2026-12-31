import { writeLine } from '../data/recordLines'
import { partsOf, slotName } from '../data/twins'
import { liveItems } from '../data/medDraft'
import { askedItems } from '../data/medPeriod'
import { useState } from 'react'
import { useApp, useRows, useRowsOf } from '../app/context'
import type { Dose, Row } from '../bridge/core'
import type { Store } from '../data/store'
import { uuid5, DOSE_NAMESPACE } from '../data/uuid5'
import { Check, Sheet } from '../ui/kit'

/**
 * D-093 · DEC-024 ①(FR-LOG-006 묶음 복용과 개별 예외): 묶음 회차에 '일부만' → 먹은 약만 고르기.
 * 회차는 '먹었어요'(taken) + 고르지 않은 약마다 예외 줄(dose_exception, not_taken).
 * 모두 끄면 '안 먹어요', 모두 켜면 '먹었어요'와 같다. 아이 폰(K2)은 묶음 통째 그대로.
 */
/** doseIds: 그 약이 든 회차들(같은 시각 두 처방을 한 회차로 보일 때, D-1231-03) */
export type DoseMed = { id: string; name: string; doseIds?: string[] }

/** 그 회차에 든 약 이름들 */
export function useDoseMeds(d: Dose | undefined): DoseMed[] {
  const out: DoseMed[] = []
  for (const { item, med, doseId } of useAskedMeds(d)) {
    const id = String(item.medication_id)
    const had = out.find((m) => m.id === id)
    if (had) had.doseIds!.push(doseId)
    else out.push({ id, name: String(med?.name ?? '약'), doseIds: [doseId] })
  }
  return out
}

/**
 * 그 회차에 묻는 약 줄과 약. 회차가 바뀐 직후에는 앞 회차의 줄이 잠깐 남아 있을 수 있어 일정이 다른 줄은 뺀다
 * (D-1226-84 이어서: 새 약 알람에 앞 약의 이름이 보이면 안 된다)
 * B3: 같은 칸이라도 그날 이미 끝난 약은 빼기(일정은 칸의 가장 늦은 약까지 이어짐)
 */
export function useAskedMeds(d: Dose | undefined): { item: Row; med: Row | undefined; doseId: string }[] {
  const parts = d ? partsOf(d) : []
  const all = useRowsOf(
    'schedule_item',
    'schedule_id',
    parts.map((p) => p.scheduleId),
  )
  const meds = useRows('medication', d ? {} : null) // D-1226-53: 묶음이 다른 약도 같은 일정에 있다
  const bundles = useRows('med_bundle', d ? {} : null)
  const pauses = useRows('med_pause', d ? {} : null)
  return parts.flatMap((p) => {
    const day = p.plannedAt.slice(0, 10)
    const own = all.filter((i) => i.schedule_id === p.scheduleId)
    return askedItems(liveItems(own, meds, day), meds, bundles, pauses, day).map((item) => ({
      item,
      med: meds.find((m) => m.id === item.medication_id),
      doseId: p.id,
    }))
  })
}

/** 안 먹은 약: 약별 예외 + 한 처방만 먹었으면 안 먹은 처방의 약 */
export function useSkipped(dose: Dose, meds: DoseMed[]): { medication_id: string }[] {
  const parts = partsOf(dose)
  const rows = useRowsOf(
    'dose_exception',
    'occurrence_id',
    parts.map((p) => p.id),
  )
  const missed = dose.status === 'taken' ? parts.filter((p) => p.status === 'not_taken').map((p) => p.id) : []
  const ids = new Set([
    ...rows.filter((e) => !e.deleted_at).map((e) => String(e.medication_id)),
    ...meds.filter((m) => m.doseIds?.length && m.doseIds.every((id) => missed.includes(id))).map((m) => m.id),
  ])
  return [...ids].map((medication_id) => ({ medication_id }))
}

const exceptionId = (occurrenceId: string, medId: string) => uuid5(DOSE_NAMESPACE, `exception:${occurrenceId}:${medId}`)

/** 회차의 약별 예외를 모두 지움(묶음 통째로 다시 답할 때) */
export async function clearExceptions(store: Store, occurrenceId: string): Promise<void> {
  for (const e of await store.select('dose_exception', { occurrence_id: occurrenceId }))
    if (!e.deleted_at) await store.write('dose_exception', { id: e.id }, { delete: true })
}

/** 일부만 적기: taken = 먹은 약 id들. 여러 처방을 한 회차로 보일 때는 약마다 자기 회차에 적는다 */
export async function writePartial(
  store: Store,
  dose: Pick<Dose, 'id'> | Dose,
  meds: DoseMed[],
  taken: string[],
  opts: { personId: string; takenAt?: string; me?: string | null },
): Promise<'taken' | 'not_taken' | 'partial'> {
  if (!('plannedAt' in dose) || !dose.twins) return writeOne(store, dose, meds, taken, opts)
  const ate = meds.filter((m) => taken.includes(m.id)).length
  for (const d of dose.twins) {
    const own = meds.filter((m) => m.doseIds?.includes(d.id))
    if (own.length) await writeOne(store, d, own, taken, opts)
    // 약 줄을 못 읽은 회차도 답 없이 남기지 않는다
    else await store.answer(d.id, ate ? 'taken' : 'not_taken', { ...opts, dose: d })
  }
  return ate === 0 ? 'not_taken' : ate === meds.length ? 'taken' : 'partial'
}

async function writeOne(
  store: Store,
  dose: Pick<Dose, 'id'> | Dose,
  meds: DoseMed[],
  taken: string[],
  opts: { personId: string; takenAt?: string; me?: string | null },
): Promise<'taken' | 'not_taken' | 'partial'> {
  const ate = meds.filter((m) => taken.includes(m.id))
  const past = { personId: opts.personId, me: opts.me, dose: 'plannedAt' in dose ? dose : undefined }
  if (ate.length === 0) {
    await store.answer(dose.id, 'not_taken', past)
    await clearExceptions(store, dose.id)
    return 'not_taken'
  }
  await store.answer(dose.id, 'taken', { ...past, takenAt: opts.takenAt })
  if (ate.length === meds.length) {
    await clearExceptions(store, dose.id)
    return 'taken'
  }
  const old = await store.select('dose_exception', { occurrence_id: dose.id })
  for (const m of meds) {
    const has = old.find((e) => e.medication_id === m.id && !e.deleted_at)
    if (taken.includes(m.id)) {
      if (has) await store.write('dose_exception', { id: has.id }, { delete: true })
    } else if (!has)
      // D-095: (회차, 약)은 한 줄뿐(UNIQUE · 같은 id) — 한 번 지운 줄 위에 다시 쓰므로 지운 표시를 꼭 비운다
      await store.write('dose_exception', {
        deleted_at: null,
        id: exceptionId(dose.id, m.id),
        person_id: opts.personId,
        occurrence_id: dose.id,
        medication_id: m.id,
        status: 'not_taken',
      })
  }
  return 'partial'
}

/** 답한 회차 아래 한 줄: "2가지 중 1가지 먹음 · Mexa 안 먹음" */
export function partialLine(meds: DoseMed[], skipped: Record<string, unknown>[]): string {
  const miss = skipped.filter((e) => !e.deleted_at).map((e) => String(e.medication_id))
  if (!miss.length) return ''
  const names = meds.filter((m) => miss.includes(m.id)).map((m) => m.name)
  return `${meds.length}가지 중 ${meds.length - miss.length}가지 먹음${names.length ? ` · ${names.join(' · ')} 안 먹음` : ''}`
}

/** '일부만' 시트: 먹은 약에 체크(처음엔 모두 켬) */
export function PartialSheet(props: { dose: Dose; personId: string; onDone: () => void; onClose: () => void }) {
  const app = useApp()
  const meds = useDoseMeds(props.dose)
  const skipped = useSkipped(props.dose, meds)
  const [off, setOff] = useState<string[] | null>(null)
  const notTaken = off ?? skipped.map((e) => e.medication_id)
  const ate = meds.filter((m) => !notTaken.includes(m.id)).map((m) => m.id)
  const skippedNow = skipped.length
  return (
    <Sheet title="먹은 약만 골라 주세요" onClose={props.onClose}>
      <p className="sub">안 먹은 약은 끄면 그 약만 &lsquo;안 먹음&rsquo;으로 남아요</p>
      {meds.map((m) => {
        const on = !notTaken.includes(m.id)
        return (
          <button
            key={m.id}
            className="agree"
            data-testid={`C2-part-${m.id}`}
            aria-pressed={on}
            onClick={() => setOff(on ? [...notTaken, m.id] : notTaken.filter((x) => x !== m.id))}
          >
            <Check on={on} />
            <span className="grow">{m.name}</span>
          </button>
        )
      })}
      <button
        className="btn primary"
        data-testid="C2-part-save"
        onClick={async () => {
          await writePartial(app.store, props.dose, meds, ate, { personId: props.personId, me: app.me })
          // 명세 v4.28 #2: 이미 답한 회차의 먹은 약을 고치면 기록 줄 '아침 약 먹은 약 2가지 → 1가지 고침'
          const was = props.dose.status === 'not_taken' ? 0 : meds.length - skippedNow
          if (props.dose.status && was !== ate.length)
            await writeLine(app.store, {
              person: props.personId,
              me: app.me,
              kind: 'dose_fix',
              vals: {
                what: `${props.dose.slot ? slotName(props.dose) : '약'} 먹은 약`,
                before: `${was}가지`,
                after: `${ate.length}가지`,
              },
            })
          app.bump()
          props.onDone()
        }}
      >
        {ate.length === 0
          ? '안 먹음으로 적기'
          : ate.length === meds.length
            ? '모두 먹었다고 적기'
            : `${ate.length}가지 먹었다고 적기`}
      </button>
    </Sheet>
  )
}

/** 지난 기록 · 오늘 정리 약 줄의 '일부만' 버튼(약 2가지 이상일 때만) */
export function PartialButton(props: {
  dose: Dose
  personId: string
  label?: string
  onDone?: () => void
  /** H1 첫 카드의 글 링크 모양(B6 · 화면명세 v4.8 H1 '일부만 먹었어요') */
  link?: boolean
}) {
  const meds = useDoseMeds(props.dose)
  const [open, setOpen] = useState(false)
  if (meds.length < 2) return null
  return (
    <>
      <button
        className={props.link ? 'fc-link' : 'btn small grow'}
        data-testid={props.link ? 'H1-partial' : 'S8-partial'}
        onClick={() => setOpen(true)}
      >
        {props.label ?? '일부만'}
      </button>
      {open && (
        <PartialSheet
          dose={props.dose}
          personId={props.personId}
          onDone={() => {
            setOpen(false)
            props.onDone?.()
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

/** 약 줄 덧붙임: " · 2가지 중 1가지 먹음 · Mexa 안 먹음"(일부만일 때만) */
export function PartialNote(props: { dose: Dose }) {
  const meds = useDoseMeds(props.dose)
  const skipped = useSkipped(props.dose, meds)
  const line = props.dose.status === 'taken' ? partialLine(meds, skipped) : ''
  return line ? (
    <small className="sub" data-testid="R1-partial">
      {' '}
      · {line}
    </small>
  ) : null
}
