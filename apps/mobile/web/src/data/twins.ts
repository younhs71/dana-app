import { hhmm, localToDate } from '../app/time'
import type { Dose } from '../bridge/core'
import { SLOT_LABEL } from './planner'
import type { AnswerOpts, Store } from './store'

/**
 * R-1230-02(희성님 12/31): 처방을 다른 날 넣으면 같은 시각에 회차가 처방마다 하나씩 생겨 같은 약을 두 번 물었다.
 * 폰 DB의 회차 · 기록은 그대로 두고, 화면에서만 한 회차로 보이고 한 번 답하면 모든 회차에 적는다.
 */

export function slotName(d: Pick<Dose, 'slot'> & Partial<Pick<Dose, 'plannedAt'>>): string {
  if (d.slot) return `${SLOT_LABEL[d.slot]} 약`
  // I-022: 직접 정한 시각의 회차는 그 때(새벽·아침·낮·저녁)로 — '13:30 약' 대신 '낮 약'
  if (d.plannedAt) {
    const h = Number(hhmm(d.plannedAt).split(':')[0])
    return `${h < 5 ? '새벽' : h < 11 ? '아침' : h < 17 ? '낮' : h < 21 ? '저녁' : '밤'} 약`
  }
  return '약'
}

/** 화면의 한 회차가 대표하는 폰 DB의 회차들(하나면 자기 자신) */
export const partsOf = (d: Dose): Dose[] => d.twins ?? [d]

/** 답함 · 미룸 · 아직. 네이티브는 답하지 않은 약의 status를 빼고 보낸다(undefined) */
const kindOf = (d: Dose) =>
  d.status === 'taken' || d.status === 'not_taken' ? 'done' : d.status === 'postponed' ? 'later' : 'open'

/** 한 번에 미뤄도 회차마다 따로 적혀 미룬 시각이 조금 어긋날 수 있다 */
const SAME_LATER_MS = 90_000

function same(a: Dose, b: Dose): boolean {
  if (kindOf(a) !== kindOf(b) || slotName(a) !== slotName(b)) return false
  if (localToDate(a.plannedAt).getTime() !== localToDate(b.plannedAt).getTime()) return false
  if (kindOf(a) !== 'later') return true
  return Math.abs(Date.parse(a.movedAt ?? a.plannedAt) - Date.parse(b.movedAt ?? b.plannedAt)) <= SAME_LATER_MS
}

/**
 * 같은 때 · 같은 시각의 회차를 하나로. 한쪽만 답했으면 합치지 않는다(남은 것을 물어야 한다).
 * 한 처방만 먹었으면 '먹었어요 · 일부만'이라 먹은 회차가 대표다.
 */
export function joinDoses(doses: Dose[]): Dose[] {
  const groups: Dose[][] = []
  for (const d of doses) {
    const g = groups.find((x) => same(x[0], d))
    if (g) g.push(d)
    else groups.push([d])
  }
  return groups.map((g) => {
    if (g.length === 1) return g[0]
    const lead = g.find((d) => d.status === 'taken') ?? g[0]
    return { ...lead, quiet: g.every((d) => d.quiet), twins: g }
  })
}

/** 한 번 답하면 대표하는 회차 모두에 적는다 */
export async function answerAll(
  store: Pick<Store, 'answer'>,
  dose: Dose,
  answer: 'taken' | 'not_taken' | 'later',
  opts?: AnswerOpts,
): Promise<void> {
  for (const d of partsOf(dose)) await store.answer(d.id, answer, opts?.dose ? { ...opts, dose: d } : opts)
}
