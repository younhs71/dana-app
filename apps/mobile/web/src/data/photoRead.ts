import { checkNames, mergeEchoes, type Checked, type DrugDict } from './drugDict'
import { parseEnvelope, type Envelope, type OcrLine } from './envelope'
import { fromNano, mixNano } from './nano'

/** 사진 읽기 결과(규칙, 필요하면 Nano로 한 번 더) */
export interface PhotoRead {
  envelope: Envelope
  meds: Checked[]
  /** Nano로 다시 읽은 결과를 썼나 */
  viaNano: boolean
}

/** 약 이름을 하나도 못 찾았나: 약이 없거나, 사전이 있는데 확실히 맞춘 이름이 하나도 없을 때 */
export function namesMissing(meds: Checked[], hasDict: boolean): boolean {
  return meds.length === 0 || (hasDict && meds.every((m) => m.needsCheck))
}

const sure = (ms: Checked[]) => ms.filter((m) => !m.needsCheck).length

/**
 * 규칙으로 읽고(빠름), 약 이름을 못 찾았을 때만 기기 안 Gemini Nano로 한 번 더 읽는다(팀장 결정 12/7).
 * Nano 결과는 확실히 맞춘 이름이 더 많을 때만 쓴다(사전이 없으면 약이 더 많을 때). 사진은 끝나면 지운다
 */
export async function readEnvelope(
  lines: OcrLine[],
  today: string,
  dict: DrugDict | null,
  native: {
    askNano: () => Promise<{ unavailable?: boolean; text?: string | null }>
    dropPhoto: () => Promise<void>
    /** Nano로 다시 읽기 시작할 때(화면에 '한 번 더 읽는 중') */
    onNano?: () => void
  },
): Promise<PhotoRead> {
  const envelope = parseEnvelope(lines, today)
  const meds = mergeEchoes(checkNames(envelope, dict))
  if (!namesMissing(meds, !!dict)) {
    native.dropPhoto().catch(() => undefined)
    return { envelope, meds, viaNano: false }
  }
  native.onNano?.()
  // 옛 앱(askNano 없음)·Nano 없는 폰·실패 → 규칙 결과 그대로
  const n = await native.askNano().catch(() => null)
  native.dropPhoto().catch(() => undefined)
  if (!n?.text) return { envelope, meds, viaNano: false }
  const nano = fromNano(n.text)
  const mixed = envelope.meds.length
    ? mixNano(envelope, nano)
    : { ...envelope, meds: nano.meds, received: envelope.received ?? nano.received }
  const mixedMeds = mergeEchoes(checkNames(mixed, dict))
  const better = dict ? sure(mixedMeds) > sure(meds) : mixedMeds.length > meds.length
  return better ? { envelope: mixed, meds: mixedMeds, viaNano: true } : { envelope, meds, viaNano: false }
}
