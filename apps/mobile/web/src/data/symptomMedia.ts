import { useEffect, useState } from 'react'
import { DanaMedia, hasDanaMedia, type Captured, type CaptureSource, type DanaMediaPlugin } from '../bridge/media'
import { newId } from './store'

/**
 * 아픈 곳 사진 · 동영상(FR-SYE-006, 희성님 12/25): 서버에 올리지 않고 찍은 폰의 갤러리 '다나' 앨범에만 둔다.
 * 이 파일은 서버를 부르지 않는다. 가족에게는 폰 공유 창으로 사람이 직접 보낸다.
 */
export type Photo = { id: string; recordId: string; /** 갤러리에 아직 있음 */ here: boolean }
export type Video = { recordId: string; ms: number; bytes: number; here: boolean }
export type Media = { photos: Photo[]; video?: Video }

let phone: DanaMediaPlugin | null = null
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((f) => f())

/** 앱이면 플러그인(새 APK만), 시험 · 캡처는 흉내 낸 것을 넣는다 */
export function setSymptomMedia(to: DanaMediaPlugin | null = hasDanaMedia() ? DanaMedia : null) {
  phone = to
}

/** 이 APK에서 사진 · 동영상을 더할 수 있는지 */
export const canCapture = () => phone !== null
export const phoneMedia = () => phone

/** 기록에 사진 붙이기 */
export async function keepPhotos(recordId: string, jpegs: string[]) {
  for (const jpeg of jpegs) await phone?.photoKeep({ id: newId(), recordId, jpeg })
  if (jpegs.length) changed()
}

/** 기록 id → 이 폰에 있는 사진 · 동영상 */
export function useSymptomMedia(records: string[], tick: number): Map<string, Media> {
  const [map, setMap] = useState<Map<string, Media>>(new Map())
  const [n, setN] = useState(0)
  const key = records.join()
  useEffect(() => {
    const f = () => setN((x) => x + 1)
    listeners.add(f)
    return () => {
      listeners.delete(f)
    }
  }, [])
  useEffect(() => {
    if (!phone || !key) return
    let live = true
    const wanted = new Set(key.split(','))
    void Promise.all([phone.photos().catch(() => null), phone.videos().catch(() => null)]).then(([photos, videos]) => {
      if (!live) return
      const out = new Map<string, Media>()
      const of = (id: string) => out.get(id) ?? out.set(id, { photos: [] }).get(id)!
      for (const p of photos?.items ?? []) if (wanted.has(p.recordId)) of(p.recordId).photos.push(p)
      for (const v of videos?.items ?? []) if (wanted.has(v.recordId)) of(v.recordId).video = v
      setMap(out)
    })
    return () => {
      live = false
    }
  }, [key, tick, n])
  return map
}

/** 사진 한 장(data URL). 갤러리에서 지웠으면 null */
export async function loadPhoto(id: string): Promise<string | null> {
  const data = (await phone?.photoGet({ id }))?.jpeg
  return data ? `data:image/jpeg;base64,${data}` : null
}

export async function deletePhotos(ids: string[]) {
  for (const id of ids) await phone?.photoDelete({ id })
  changed()
}

export async function deleteVideo(recordId: string) {
  await phone?.videoDelete({ recordId })
  changed()
}

/** 기록을 적지 못했을 때 방금 앨범에 넣은 것을 되돌린다 */
export async function undoKeep(recordId: string) {
  const { items } = (await phone?.photos().catch(() => null)) ?? { items: [] }
  await deletePhotos(items.filter((p) => p.recordId === recordId).map((p) => p.id))
  await deleteVideo(recordId)
}

export async function deleteAlbum() {
  await phone?.albumDeleteAll()
  changed()
}

/** 32초 → '0:32' */
export function clock(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function megabytes(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / 1024 / 1024))}MB`
}

/** 시험 · 캡처(?demo)용 폰 흉내: 메모리에만 */
export function memoryPhone(next: (source: CaptureSource) => Captured): DanaMediaPlugin {
  const photos = new Map<string, Photo & { jpeg: string }>()
  const videos = new Map<string, Video>()
  let draft: { ms: number; bytes: number } | null = null
  const seen = async ({ recordId }: { recordId: string }) => ({ gone: !videos.get(recordId)?.here })
  return {
    async capture({ source }) {
      const c = next(source)
      if (c.kind === 'video') draft = { ms: c.ms ?? 0, bytes: c.bytes ?? 0 }
      return c
    },
    async photoKeep(p) {
      photos.set(p.id, { ...p, here: true })
    },
    photos: async () => ({ items: [...photos.values()] }),
    async photoGet({ id }) {
      const p = photos.get(id)
      return { jpeg: p?.here ? p.jpeg : null }
    },
    async photoDelete({ id }) {
      photos.delete(id)
    },
    photosShare: async ({ recordId }) => ({
      gone: ![...photos.values()].some((p) => p.recordId === recordId && p.here),
    }),
    async videoKeep({ recordId }) {
      if (draft) videos.set(recordId, { recordId, ...draft, here: true })
      draft = null
    },
    async videoDraftDrop() {
      draft = null
    },
    videos: async () => ({ items: [...videos.values()] }),
    videoOpen: seen,
    videoShare: seen,
    async videoDelete({ recordId }) {
      videos.delete(recordId)
    },
    async albumStats() {
      const v = [...videos.values()].filter((x) => x.here)
      const p = [...photos.values()].filter((x) => x.here)
      return { photos: p.length, videos: v.length, bytes: v.reduce((a, x) => a + x.bytes, 0) }
    },
    async albumDeleteAll() {
      photos.clear()
      videos.clear()
    },
  }
}

/** 캡처(?demo): 사진은 토큰 색 네모 한 장, 동영상은 32초 */
export function demoPhone(): DanaMediaPlugin {
  return memoryPhone((source) => {
    if (source === 'video') return { kind: 'video', ms: 32_000, bytes: 9 * 1024 * 1024 }
    const c = document.createElement('canvas')
    c.width = 480
    c.height = 360
    const g = c.getContext('2d')!
    g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--line')
    g.fillRect(0, 0, c.width, c.height)
    return { kind: 'photo', jpeg: c.toDataURL('image/jpeg').split(',')[1] }
  })
}
