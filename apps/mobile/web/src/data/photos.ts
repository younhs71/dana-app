import { useEffect, useState } from 'react'
import type { ApiRequest, ApiResponse } from '../api/client'

/**
 * 프로필 사진(B4 v4.69 X7p · X7c · X7cs · X7L, 명세 v4.63, 희성님 12/26 14:22 '서버에 저장해 가족 폰에도 보이기').
 *
 * - 올리기 · 빼기는 본인만(PUT · DELETE /v1/me/photo). 사진은 이 폰에서 가운데를 정사각형으로 잘라 256×256,
 *   30KB 이하 JPEG로 줄여(찍은 곳 · 날짜 정보 없음) 보낸다.
 * - 가족 사진은 GET /v1/photos(고친 시각 목록)로 바뀐 사람만 받아 이 폰에 둔다(폰 DB · APK 영향 없음).
 * - 브라우저(개발 · 캡처)는 서버가 없으므로 이 폰에만 둔다.
 */
type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>

export const PHOTO_SIDE = 256
export const PHOTO_MAX_BYTES = 30 * 1024

let call: Call | null = null
export function setPhotosApi(c: Call | null) {
  call = c
}

const KEY = (pid: string) => `dana.photo.${pid}`
const LIST_KEY = 'dana.photo.list'
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((f) => f())

type Kept = { at: string; jpeg: string }

function kept(pid: string): Kept | null {
  try {
    const raw = localStorage.getItem(KEY(pid))
    return raw ? (JSON.parse(raw) as Kept) : null
  } catch {
    return null
  }
}

function keep(pid: string, v: Kept | null) {
  try {
    if (v) localStorage.setItem(KEY(pid), JSON.stringify(v))
    else localStorage.removeItem(KEY(pid))
    const ids = new Set<string>(JSON.parse(localStorage.getItem(LIST_KEY) || '[]') as string[])
    if (v) ids.add(pid)
    else ids.delete(pid)
    localStorage.setItem(LIST_KEY, JSON.stringify([...ids]))
  } catch {
    /* 저장 공간이 없으면 다음에 다시 받는다 */
  }
  notify()
}

/** 이 사람 사진(data URL). 없으면 null */
export function photoOf(pid: string | null | undefined): string | null {
  if (!pid) return null
  const k = kept(pid)
  return k ? `data:image/jpeg;base64,${k.jpeg}` : null
}

/** 화면용: 사진이 바뀌면(올림 · 뺌 · 가족 사진 받음) 다시 그린다 */
export function usePhoto(pid: string | null | undefined): string | null {
  const [, set] = useState(0)
  useEffect(() => {
    const f = () => set((n) => n + 1)
    listeners.add(f)
    return () => {
      listeners.delete(f)
    }
  }, [])
  return photoOf(pid)
}

export class PhotoError extends Error {
  constructor(readonly code: 'consent' | 'network' | 'bad') {
    super(code)
  }
}

/** 사진 올리기 실패 안내(X7c) */
export const PHOTO_MESSAGE: Record<PhotoError['code'], string> = {
  consent: '가족과 같이 보기를 켜야 올릴 수 있어요',
  network: '지금은 올릴 수 없어요. 잠시 뒤에 다시 해 주세요',
  bad: '이 사진은 쓸 수 없어요. 다른 사진을 골라 주세요',
}

/** 내 사진 올리기(jpeg = 줄인 base64). 서버가 받은 뒤에만 이 폰에 둔다 */
export async function uploadPhoto(me: string, jpeg: string): Promise<void> {
  if (!call) {
    keep(me, { at: new Date().toISOString(), jpeg })
    return
  }
  const r = await call<{ updated_at?: string; code?: string }>({
    method: 'PUT',
    path: '/v1/me/photo',
    body: { jpeg },
  }).catch(() => null)
  if (!r || r.status >= 500 || r.status === 0) throw new PhotoError('network')
  if (r.data?.code === 'PHO0003') throw new PhotoError('consent')
  if (r.status >= 400) throw new PhotoError('bad')
  keep(me, { at: r.data?.updated_at ?? new Date().toISOString(), jpeg })
}

/** 내 사진 빼기(서버에서도 지움) */
export async function removePhoto(me: string): Promise<void> {
  if (call) {
    const r = await call({ method: 'DELETE', path: '/v1/me/photo' }).catch(() => null)
    if (!r || r.status >= 500 || r.status === 0) throw new PhotoError('network')
  }
  keep(me, null)
}

let lastPull = 0
/** 가족 사진 맞추기: 고친 시각이 바뀐 사람만 받고, 서버에 없는 사람은 지운다. 1분 안에 또 부르면 건너뜀 */
export async function syncPhotos(force = false): Promise<void> {
  if (!call) return
  if (!force && Date.now() - lastPull < 60_000) return
  lastPull = Date.now()
  const r = await call<{ photos?: { person_id: string; updated_at: string }[] }>({
    method: 'GET',
    path: '/v1/photos',
  }).catch(() => null)
  if (!r || r.status !== 200 || !r.data?.photos) return
  const now = new Map(r.data.photos.map((p) => [p.person_id, p.updated_at]))
  let had: string[] = []
  try {
    had = JSON.parse(localStorage.getItem(LIST_KEY) || '[]') as string[]
  } catch {
    had = []
  }
  for (const pid of had) if (!now.has(pid)) keep(pid, null)
  for (const [pid, at] of now) {
    if (kept(pid)?.at === at) continue
    const g = await call<{ jpeg?: string; updated_at?: string }>({
      method: 'GET',
      path: `/v1/photos/${pid}`,
    }).catch(() => null)
    if (g?.status === 200 && g.data?.jpeg) keep(pid, { at: g.data.updated_at ?? at, jpeg: g.data.jpeg })
  }
}

/** 시험용 */
export function resetPhotos() {
  lastPull = 0
  try {
    const ids = JSON.parse(localStorage.getItem(LIST_KEY) || '[]') as string[]
    for (const id of ids) localStorage.removeItem(KEY(id))
    localStorage.removeItem(LIST_KEY)
  } catch {
    /* 없음 */
  }
  notify()
}

/**
 * 고른 사진(아무 크기 JPEG · PNG data URL 또는 base64 JPEG)을 가운데 정사각형으로 잘라 256×256 JPEG로 줄인다.
 * 30KB가 넘으면 화질을 낮춰 다시. 캔버스로 다시 그리므로 찍은 곳 · 날짜 정보(EXIF)는 남지 않는다. base64를 돌려줌
 */
export async function shrinkPhoto(src: string): Promise<string> {
  const url = src.startsWith('data:') ? src : `data:image/jpeg;base64,${src}`
  const img = await new Promise<HTMLImageElement>((ok, fail) => {
    const i = new Image()
    i.onload = () => ok(i)
    i.onerror = () => fail(new PhotoError('bad'))
    i.src = url
  })
  const side = Math.min(img.naturalWidth, img.naturalHeight)
  if (!side) throw new PhotoError('bad')
  const c = document.createElement('canvas')
  c.width = PHOTO_SIDE
  c.height = PHOTO_SIDE
  const g = c.getContext('2d')
  if (!g) throw new PhotoError('bad')
  g.drawImage(
    img,
    (img.naturalWidth - side) / 2,
    (img.naturalHeight - side) / 2,
    side,
    side,
    0,
    0,
    PHOTO_SIDE,
    PHOTO_SIDE,
  )
  for (const q of [0.82, 0.7, 0.58, 0.46, 0.34]) {
    const b64 = c.toDataURL('image/jpeg', q).split(',')[1] ?? ''
    if (b64 && (b64.length * 3) / 4 <= PHOTO_MAX_BYTES) return b64
  }
  throw new PhotoError('bad')
}
