import { Capacitor, registerPlugin } from '@capacitor/core'

/**
 * 아픈 곳 사진 · 동영상 플러그인(FR-SYE-006). 안드로이드: com/yoonmaru/dana/bridge/DanaMediaPlugin.kt
 * 있는지는 플러그인 이름으로 확인한다(브리지 판을 올리지 않음 — 옛 APK도 화면 묶음을 계속 받는다).
 */
export type CaptureSource = 'photo' | 'video' | 'gallery'

export type Captured = {
  cancelled?: boolean
  kind?: 'photo' | 'video'
  /** 줄인 JPEG base64(긴 변 1600, 찍은 곳 정보 없음) */
  jpeg?: string
  ms?: number
  bytes?: number
  /** 정한 길이보다 길어 앞부분만 남김 */
  cut?: boolean
}

/** sent: 앨범을 공유 창에서 보낸 적이 있음(albumShare가 있는 앱만 준다) */
export type AlbumStats = { photos: number; videos: number; bytes: number; sent?: boolean }

export interface DanaMediaPlugin {
  capture(options: { source: CaptureSource; seconds: number }): Promise<Captured>
  /** 고른 사진을 갤러리 '다나' 앨범으로(서버에 올리지 않음) */
  photoKeep(options: { id: string; recordId: string; jpeg: string }): Promise<unknown>
  /** here: 갤러리에 아직 있음 */
  photos(): Promise<{ items: { id: string; recordId: string; here: boolean }[] }>
  photoGet(options: { id: string }): Promise<{ jpeg?: string | null }>
  photoDelete(options: { id: string }): Promise<unknown>
  photosShare(options: { recordId: string }): Promise<{ gone: boolean }>
  /** 고르는 중이던 영상을 갤러리 '다나' 앨범으로(서버에 올리지 않음) */
  videoKeep(options: { recordId: string }): Promise<unknown>
  videoDraftDrop(): Promise<unknown>
  /** here: 갤러리에 아직 있음 */
  videos(): Promise<{ items: { recordId: string; ms: number; bytes: number; here: boolean }[] }>
  videoOpen(options: { recordId: string }): Promise<{ gone: boolean }>
  videoShare(options: { recordId: string }): Promise<{ gone: boolean }>
  videoDelete(options: { recordId: string }): Promise<unknown>
  /** 앨범에 앱이 넣은 것 모두 */
  albumStats(): Promise<AlbumStats>
  albumDeleteAll(): Promise<unknown>
  /** 앨범 모두를 폰 공유 창으로(albumStats().sent가 있는 앱만) */
  albumShare?(): Promise<{ gone: boolean }>
}

export const DanaMedia = registerPlugin<DanaMediaPlugin>('DanaMedia')

export const hasDanaMedia = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('DanaMedia')
