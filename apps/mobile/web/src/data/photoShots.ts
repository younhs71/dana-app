import { DanaCore } from '../bridge/core'
import { key, type Checked, type DrugDict } from './drugDict'
import type { Envelope } from './envelope'
import { readEnvelope } from './photoRead'
import { traceShot, traceStart } from './ocrTrace'

/**
 * MN1c · 사진첩 여러 장 → MN2 읽는 중(화면명세 v4.7). 사진마다 폰 안에서 읽고(ML Kit, 필요하면 Nano)
 * 같은 약은 하나로 합친다(BR-02). 사진은 폰 밖으로 보내지 않고 다 읽으면 지운다.
 */

export type ScanStep = 'flatten' | 'read' | 'match' | 'done'

export interface ReadAll {
  env: Envelope
  meds: Checked[]
}

/**
 * 사진 여러 장의 읽은 결과 합치기: 같은 약(품목 코드, 없으면 이름 사전 키)은 처음 나온 사진의 것만 쓴다.
 * 날짜 · 며칠분 · 횟수 · 병원은 먼저 읽은 값.
 * 한 사진 안의 같은 약 여러 줄(처방전 미니린 자기 전 · 점심 저녁 · 필요할 때)은 지우지 않는다 — 그 줄들은
 * medDraft.mergeSame이 약 하나 + 복용 줄 n개(필요할 때 줄은 따로)로 묶는다(D-828-02, 희성님 12/18 '약 하나로 합치기')
 */
export function mergeReads(reads: { envelope: Envelope; meds: Checked[] }[]): ReadAll {
  const owner = new Map<string, number>()
  const meds: Checked[] = []
  reads.forEach((r, i) => {
    for (const m of r.meds) {
      const k = m.itemSeq ?? key(m.name)
      if (!owner.has(k)) owner.set(k, i)
      if (owner.get(k) !== i) continue
      // 같은 사진에서 값까지 똑같이 두 번 나온 줄(표 + 안내 칸)은 하나만
      const sig = (x: Checked) => JSON.stringify([x.amount, x.times, x.days, x.when?.prn ?? false, x.when?.slots ?? []])
      if (meds.some((o) => (o.itemSeq ?? key(o.name)) === k && sig(o) === sig(m))) continue
      meds.push(m)
    }
  })
  const first = <K extends keyof Envelope>(f: K) =>
    (reads.map((r) => r.envelope[f]).find((v) => v !== null && v !== undefined) ?? null) as Envelope[K]
  return {
    meds,
    env: {
      meds,
      received: first('received'),
      days: first('days'),
      timesPerDay: first('timesPerDay'),
      hospital: first('hospital'),
      pharmacy: first('pharmacy'),
    },
  }
}

/** 사진 한 장(data URL)을 줄이고 JPEG로(긴 변 2400px, 큰 사진도 폰 안 읽기가 느려지지 않게) */
export async function shrink(dataUrl: string, max = 2400): Promise<string> {
  if (typeof document === 'undefined') return dataUrl
  const img = new Image()
  img.src = dataUrl
  await img.decode().catch(() => undefined)
  const scale = Math.min(1, max / Math.max(img.naturalWidth || 1, img.naturalHeight || 1))
  const c = document.createElement('canvas')
  c.width = Math.round((img.naturalWidth || 1) * scale)
  c.height = Math.round((img.naturalHeight || 1) * scale)
  c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.9)
}

/** 파일(사진첩) → data URL */
export const fileToDataUrl = (f: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result))
    r.onerror = () => rej(r.error)
    r.readAsDataURL(f)
  })

/**
 * 찍은(고른) 사진들을 차례로 읽는다. onStep으로 MN2 세 단계 · 몇 번째 사진을 알린다.
 * 서버 · 읽기 실패는 1번 자동으로 다시 해 보고 그래도 안 되면 던진다(ER-14 → MN2e)
 */
export async function readShots(
  shots: string[],
  today: string,
  dict: DrugDict | null,
  onStep: (step: ScanStep, index: number) => void,
  alive: () => boolean,
): Promise<ReadAll> {
  const reads: { envelope: Envelope; meds: Checked[] }[] = []
  traceStart()
  for (let i = 0; i < shots.length; i++) {
    onStep('flatten', i)
    const jpeg = await shrink(shots[i])
    if (!alive()) throw new Error('stopped')
    onStep('read', i)
    const once = () => DanaCore.readImage({ jpeg })
    const out = await once().catch(async (e: { code?: string }) => {
      if (e?.code === 'OCR_MODEL_DOWNLOADING') throw e
      return once()
    })
    if (!alive()) {
      // 멈추면 캐시에 남은 사진을 바로 지운다(읽기가 끝난 사진은 남기지 않음)
      DanaCore.dropPhoto().catch(() => undefined)
      throw new Error('stopped')
    }
    onStep('match', i)
    const r = await readEnvelope(out.lines, today, dict, {
      askNano: () => DanaCore.askNano(),
      dropPhoto: () => DanaCore.dropPhoto(),
    })
    traceShot({ shot: i, viaNano: r.viaNano, lines: out.lines })
    reads.push({ envelope: r.envelope, meds: r.meds })
  }
  onStep('done', shots.length - 1)
  return mergeReads(reads)
}
