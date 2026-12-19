import type { OcrLine } from './envelope'

/**
 * 시험용: 마지막으로 읽은 사진의 글자 줄(폰 글자 인식이 준 그대로, 좌표 포함)을 메모리에만 들고 있다.
 * MN31 · MN32 제목을 2초 길게 누르면 파일로 공유 창에 낸다(D-617-11 재현 시험용, 사진은 넣지 않음).
 * 폰 저장소 · 서버에는 남기지 않고, 다음 읽기 때 덮어쓴다.
 */
export interface ShotTrace {
  shot: number
  viaNano: boolean
  lines: OcrLine[]
}

let last: ShotTrace[] = []

export function traceStart() {
  last = []
}

export function traceShot(t: ShotTrace) {
  last.push(t)
}

export function traceText(web: string | number | null = null): string {
  return JSON.stringify({ kind: 'dana-ocr-lines', web, at: new Date().toISOString(), shots: last }, null, 1)
}

export const hasTrace = () => last.length > 0

/** 마지막 읽은 줄을 파일로 폰 공유 창에(받는 곳은 사람이 고름). 공유 창이 없는 옛 APK는 복사 */
export async function shareTrace(share: {
  appInfo: () => Promise<{ web: number }>
  shareFile: (o: { text: string; name: string; mime: string }) => Promise<void>
}) {
  if (!hasTrace()) return
  const web = await share
    .appInfo()
    .then((i) => i.web)
    .catch(() => null)
  const text = traceText(web)
  await share
    .shareFile({ text, name: 'dana-ocr-lines.json', mime: 'application/json' })
    .catch(() => navigator.clipboard?.writeText(text))
}
