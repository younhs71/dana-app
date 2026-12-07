import type { Envelope } from './envelope'

/** 사진 읽기 결과에서 사람이 꼭 봐야 할 것(일부만 읽힌 경우) — MA2·OM3 안내 문구 */
export interface ReadNotice {
  /** 이름을 다시 봐야 하는 약 수(사전에 없거나 비슷한 이름만 있음) */
  checkNames: number
  /** 하루 몇 번·며칠분을 둘 다 못 읽은 약 수(사진 전체 값도 없을 때) */
  noSchedule: number
  /** 받은 날(조제일)을 못 읽음 */
  noReceived: boolean
  /** 화면에 그대로 보여 줄 문장들(빈 배열이면 다 읽음) */
  lines: string[]
}

export function readNotice(
  e: Envelope,
  meds: { needsCheck?: boolean; times: number | null; days: number | null }[],
): ReadNotice {
  const checkNames = meds.filter((m) => m.needsCheck).length
  const noSchedule = meds.filter((m) => (m.times ?? e.timesPerDay) === null && (m.days ?? e.days) === null).length
  const noReceived = !e.received
  const lines: string[] = []
  if (checkNames) lines.push(`${checkNames}개는 이름을 다시 봐 주세요('확인 필요' 표시).`)
  if (noSchedule)
    lines.push(
      noSchedule === meds.length
        ? '하루 몇 번·며칠분은 읽지 못했어요. 다음 화면에서 골라 주세요.'
        : `${noSchedule}개는 하루 몇 번·며칠분을 읽지 못했어요. 다음 화면에서 채워 주세요.`,
    )
  if (noReceived) lines.push('받은 날을 찾지 못해 오늘로 넣었어요. 다르면 다음 화면에서 바꿔 주세요.')
  return { checkNames, noSchedule, noReceived, lines }
}
