import { useEffect, useState } from 'react'
import type { ApiRequest, ApiResponse } from '../api/client'
import { DanaMedia, hasDanaMedia, type Captured, type CaptureSource, type DanaMediaPlugin } from '../bridge/media'
import type { Row } from '../bridge/core'
import { newId } from './store'

/**
 * 아픈 곳 사진 · 동영상(FR-SYE-006 · NFR-STO-001, 희성님 12/25).
 * - 사진: 서버 비공개 보관소에 암호화해 두고 가족도 본다. 올리기 전(인터넷 없음 · 새 동의 문구 전)에는 이 폰에만.
 * - 동영상: 서버에 올리지 않고 찍은 폰의 갤러리 '다나' 앨범에만.
 */
export type Photo = { id: string; recordId: string; /** 아직 이 폰에만 있음 */ local: boolean }
export type Video = { recordId: string; ms: number; bytes: number; here: boolean }
export type Media = { photos: Photo[]; video?: Video }

type Call = <T = unknown>(req: ApiRequest) => Promise<ApiResponse<T>>
type Ports = { api: Call | null; phone: DanaMediaPlugin | null }

let ports: Ports = { api: null, phone: null }
/** 서버 사진 목록(사람마다 마지막으로 받은 것) */
let lists = new Map<string, { at: number; items: Photo[] }>()
/** 서버가 '사진 보관이 든 새 동의가 필요'라고 답한 사람 */
let refused = new Set<string>()
let sending: Promise<void> | null = null
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((f) => f())

/** 목록을 다시 받는 간격 */
const LIST_MS = 30_000

/** 앱이면 서버 + 플러그인(새 APK만), 시험 · 캡처는 흉내 낸 것을 넣는다 */
export function setSymptomMedia(api: Call | null, phone: DanaMediaPlugin | null = hasDanaMedia() ? DanaMedia : null) {
  ports = { api, phone }
  lists = new Map()
  refused = new Set()
  sending = null
}

/** 이 APK에서 사진 · 동영상을 더할 수 있는지(옛 APK는 보기만) */
export const canCapture = () => ports.phone !== null
export const phoneMedia = () => ports.phone

/** 사진이 든 첫 동의 문구 판은 dana-1.2. 서버 symptom_photos.text_ok와 같은 규칙 */
export function photoTextOk(version: unknown): boolean {
  const m = /^dana-1\.(\d+)/.exec(String(version ?? ''))
  return !!m && Number(m[1]) >= 2
}

/** ok: 서버에 올림 · old: 예전 문구에 동의(새 문구 동의 필요) · off: 건강 정보 동의를 안 했거나 거둠 */
export type PhotoConsent = 'ok' | 'old' | 'off'
export function photoConsent(consents: Row[], person: string | null): PhotoConsent {
  const last = consents
    .filter((c) => c.kind === 'sensitive')
    .sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))[0]
  if (!last) return person && refused.has(person) ? 'off' : 'ok'
  if (!last.granted) return 'off'
  return photoTextOk(last.text_version) ? 'ok' : 'old'
}

/** 기록에 사진 붙이기: 먼저 폰에 두고(인터넷이 없어도 잃지 않게) 뒤에서 올린다 */
export async function keepPhotos(recordId: string, personId: string, jpegs: string[]) {
  for (const jpeg of jpegs) await ports.phone?.photoKeep({ id: newId(), recordId, personId, jpeg })
  if (jpegs.length) changed()
}

/** 폰에 남아 있는 사진 올리기(한 번에 하나). 기록이 아직 서버에 없거나 동의 전이면 그대로 두고 다음에 */
export function sendPhotos(): Promise<void> {
  sending ??= send().finally(() => {
    sending = null
  })
  return sending
}

async function send() {
  const { api, phone } = ports
  if (!api || !phone) return
  const { items } = await phone.photosPending().catch(() => ({ items: [] }))
  let sent = false
  for (const p of items) {
    const { jpeg } = await phone.photoGet({ id: p.id })
    if (!jpeg) continue
    const body = { id: p.id, record_id: p.recordId, data: jpeg }
    const r = await api<{ code?: string }>({
      method: 'POST',
      path: '/v1/symptom-photos',
      body,
      timeoutMs: 60_000,
    }).catch(() => null)
    if (!r) break // 인터넷 없음
    if (r.status === 201) {
      refused.delete(p.personId)
      const list = lists.get(p.personId)
      if (list) list.items = [...list.items, { id: p.id, recordId: p.recordId, local: false }]
      await phone.photoDrop({ id: p.id })
      sent = true
    } else if (r.data?.code === 'SYM0004') refused.add(p.personId)
  }
  if (sent) changed()
}

async function serverPhotos(person: string): Promise<Photo[]> {
  const old = lists.get(person)
  if (!ports.api || (old && Date.now() - old.at < LIST_MS)) return old?.items ?? []
  const r = await ports
    .api<{ items: { id: string; record_id: string }[] }>({
      method: 'GET',
      path: `/v1/symptom-photos?person_id=${person}`,
    })
    .catch(() => null)
  const items =
    r?.status === 200 && r.data
      ? r.data.items.map((p) => ({ id: p.id, recordId: p.record_id, local: false }))
      : (old?.items ?? [])
  lists.set(person, { at: Date.now(), items })
  return items
}

/** 기록 id → 사진 · 동영상. 폰에 있는 것부터 바로, 서버 목록은 받는 대로 */
export function useSymptomMedia(person: string | null, records: string[], tick: number): Map<string, Media> {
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
    if (!person || !key) return
    let live = true
    const wanted = new Set(key.split(','))
    void (async () => {
      const [pending, videos] = await Promise.all([
        ports.phone?.photosPending().catch(() => null),
        ports.phone?.videos().catch(() => null),
      ])
      const show = (server: Photo[]) => {
        if (!live) return
        const out = new Map<string, Media>()
        const of = (id: string) => out.get(id) ?? out.set(id, { photos: [] }).get(id)!
        const local = (pending?.items ?? []).map((p) => ({ id: p.id, recordId: p.recordId, local: true }))
        const onServer = new Set(server.map((p) => p.id))
        for (const p of [...server, ...local.filter((l) => !onServer.has(l.id))])
          if (wanted.has(p.recordId)) of(p.recordId).photos.push(p)
        for (const v of videos?.items ?? []) if (wanted.has(v.recordId)) of(v.recordId).video = v
        setMap(out)
      }
      show(lists.get(person)?.items ?? [])
      show(await serverPhotos(person))
    })()
    return () => {
      live = false
    }
  }, [person, key, tick, n])
  return map
}

/** 사진 한 장(data URL). 서버 사진은 볼 때마다 받고 폰에 두지 않는다 */
export async function loadPhoto(p: Photo): Promise<string | null> {
  const data = p.local
    ? (await ports.phone?.photoGet({ id: p.id }))?.jpeg
    : (await ports.api?.<{ data?: string }>({ method: 'GET', path: `/v1/symptom-photos/${p.id}` }))?.data?.data
  return data ? `data:image/jpeg;base64,${data}` : null
}

export async function deletePhoto(p: Photo): Promise<boolean> {
  if (p.local) await ports.phone?.photoDrop({ id: p.id })
  else {
    const r = await ports.api?.({ method: 'DELETE', path: `/v1/symptom-photos/${p.id}` }).catch(() => null)
    if (r?.status !== 204 && r?.status !== 404) return false
    for (const l of lists.values()) l.items = l.items.filter((x) => x.id !== p.id)
  }
  changed()
  return true
}

/** 기록을 지우면 아직 안 올린 사진도 지운다(서버 사진은 서버가). 영상은 갤러리에 그대로 */
export async function dropPending(recordId: string) {
  const { items } = (await ports.phone?.photosPending().catch(() => null)) ?? { items: [] }
  for (const p of items) if (p.recordId === recordId) await ports.phone?.photoDrop({ id: p.id })
}

export async function deleteVideo(recordId: string) {
  await ports.phone?.videoDelete({ recordId })
  changed()
}

export async function deleteAllVideos() {
  await ports.phone?.videosDeleteAll()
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
  const photos = new Map<string, { recordId: string; personId: string; jpeg: string }>()
  const videos = new Map<string, Video>()
  let draft: { ms: number; bytes: number } | null = null
  const ok = async () => undefined
  const seen = async ({ recordId }: { recordId: string }) => ({ gone: !videos.get(recordId)?.here })
  return {
    async capture({ source }) {
      const c = next(source)
      if (c.kind === 'video') draft = { ms: c.ms ?? 0, bytes: c.bytes ?? 0 }
      return c
    },
    async photoKeep({ id, ...p }) {
      photos.set(id, p)
    },
    photosPending: async () => ({
      items: [...photos].map(([id, p]) => ({ id, recordId: p.recordId, personId: p.personId })),
    }),
    photoGet: async ({ id }) => ({ jpeg: photos.get(id)?.jpeg }),
    async photoDrop({ id }) {
      photos.delete(id)
    },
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
    async videoStats() {
      const here = [...videos.values()].filter((v) => v.here)
      return { count: here.length, bytes: here.reduce((a, v) => a + v.bytes, 0) }
    },
    async videosDeleteAll() {
      videos.clear()
      return ok()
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
