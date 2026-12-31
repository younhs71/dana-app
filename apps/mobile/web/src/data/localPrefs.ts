import { Capacitor } from '@capacitor/core'
import { useCallback, useEffect, useState } from 'react'
import { DanaCore, type LocalKey } from '../bridge/core'
import { isIosShell } from '../ui/ios'
import { setting } from './settings'

/**
 * 이 폰에만 두는 설정(구앱 설정 반영 Q-45 — 서버로 보내지 않음).
 * 앱 안(새 APK, appInfo().local): 폰 DB(SQLCipher)의 local_meta. 옛 APK · 브라우저(개발): 화면 저장소.
 * 알람 설정(ring · pre_min · again_min)을 바꾸면 폰이 앞으로의 알람을 다시 건다.
 */
type Info = Awaited<ReturnType<typeof DanaCore.appInfo>>
let infoP: Promise<Info | null> | null = null

const ASK_MS = 2_000
const ASK_TIMES = 5

/** 답이 안 오면 다시 묻는다. 이 답을 기다리는 곳(가입 · 설정)이 끝없이 멈추지 않게, 끝내 없으면 null(다음에 다시 물음) */
function askInfo(): Promise<Info | null> {
  return new Promise((resolve) => {
    let left = ASK_TIMES
    let timer: ReturnType<typeof setTimeout>
    const done = (i: Info | null) => {
      clearTimeout(timer)
      resolve(i)
    }
    const ask = () => {
      if (left-- <= 0) {
        infoP = null
        return done(null)
      }
      timer = setTimeout(ask, ASK_MS)
      void (async () => DanaCore.appInfo())().then(done, () => done(null))
    }
    ask()
  })
}

/**
 * 화면을 다시 읽은 뒤(초기화 · 풀린 폰 · 새 화면 적용) 폰에 하는 첫 물음은 답을 잃을 수 있다: Capacitor는 물음을 먼저
 * 넘기고 나서 답 보낼 곳을 새 화면으로 바꿔, 답이 더 빠르면 사라진 앞 화면으로 간다(8.6.2 MessageHandler).
 * 그래서 버려도 되는 물음을 맨 먼저 하나 보낸다. 다른 물음보다 앞서야 한다(main.tsx).
 */
export function openBridge(): void {
  if (Capacitor.isNativePlatform()) void DanaCore.appInfo().catch(() => undefined)
}

/** 이 APK의 판 · 덧붙인 기능(한 번만 묻는다) */
export function appFeatures(): Promise<Info | null> {
  if (!Capacitor.isNativePlatform()) return Promise.resolve(null)
  infoP ??= askInfo()
  return infoP
}

/**
 * 판을 새로 묻는다(X14 앱 정보). 새 화면으로 처음 켜면 화면 판이 확정(webReady)되기 전에 물은 값이
 * 남아 앞 판 숫자가 보이므로, 판을 보여 주는 화면은 이것을 쓴다(D-1226-27)
 */
export function freshFeatures(): Promise<Info | null> {
  infoP = null
  return appFeatures()
}

/** 시험용: 기능 표시를 다시 묻게 */
export function resetAppFeatures() {
  infoP = null
}

const KEY = (k: LocalKey) => `dana.local.${k}`
const listeners = new Set<() => void>()

export async function localGet(key: LocalKey): Promise<string | null> {
  const info = await appFeatures()
  if (info?.local) return (await DanaCore.localGet({ key }).catch(() => ({ value: null }))).value
  if (key === 'capture_block' && info) return info.captureBlockDefault ? '1' : '0'
  try {
    return localStorage.getItem(KEY(key))
  } catch {
    return null
  }
}

export async function localSet(key: LocalKey, value: string): Promise<void> {
  const info = await appFeatures()
  if (info?.local) await DanaCore.localSet({ key, value })
  else
    try {
      localStorage.setItem(KEY(key), value)
    } catch {
      // 저장이 안 되면 지금 화면에만
    }
  listeners.forEach((f) => f())
}

/** 화면에서 쓰는 값 하나(읽는 동안 null) */
export function useLocalPref(key: LocalKey): [string | null, (v: string) => Promise<void>, boolean] {
  const [value, setValue] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let live = true
    const read = () =>
      localGet(key).then((v) => {
        if (!live) return
        setValue(v)
        setReady(true)
      })
    void read()
    listeners.add(read)
    return () => {
      live = false
      listeners.delete(read)
    }
  }, [key])
  const set = useCallback((v: string) => localSet(key, v), [key])
  return [value, set, ready]
}

// ── FR-NTF-014 · 015 울리는 방식 · 간격

/** n은 아이폰만: 보통 알림으로(무음 · 집중 모드에서는 소리가 안 난다) */
export type Ring = 'sv' | 'v' | 's' | 'n'
const RINGS: [Ring, string][] = [
  ['sv', '소리 + 진동'],
  ['v', '진동만'],
  ['s', '소리만'],
]
// 아이폰의 알람은 소리와 진동을 따로 고르지 못한다 → 알람으로 울릴지만 고른다(명세 v4.134)
const IOS_RINGS: [Ring, string][] = [
  ['sv', '알람으로 울리기'],
  ['n', '보통 알림으로'],
]
export const rings = () => (isIosShell() ? IOS_RINGS : RINGS)
/** 아이폰 약 알람 소리(DanaKit RingSound와 같은 이름) */
export const RING_SOUNDS: [string, string][] = [
  ['basic', '아이폰 기본'],
  ['bell', '종소리'],
  ['soft', '부드럽게'],
]
/** 고른 분이 선택지(설정값)에서 빠졌으면 가장 가까운 것(같으면 작은 것) — 폰 Knobs.pick과 같은 규칙 */
function nearest(v: string | null, choices: readonly number[], dflt: number): number {
  const want = Number(v) > 0 ? Number(v) : dflt
  return [...choices].sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b)[0] ?? dflt
}
export const ringOf = (v: string | null): Ring => rings().find(([r]) => r === v)?.[0] ?? 'sv'
export const preOf = (v: string | null) => nearest(v, setting('pre_mins_choices'), 10)
// Q-1(희성님 12/19 22:30): 다시 묻기 기본 15분 — 보호자 '약을 안 먹었을 때만'(30분)보다 먼저 환자에게 한 번 더
export const againOf = (v: string | null) => nearest(v, setting('again_mins_choices'), 15)

// ── FR-SHR-011 급할 때 걸 가족 번호(3명까지, 사람마다, 이 폰에만)

export interface FamilyPhone {
  name: string
  tel: string
  /** '이 사람 번호'(보호자 폰 S5e에서 적은 그 사람 번호). 급할 때 걸 가족이 아니라 목록 · 칸 수에서 빠진다 */
  own?: true
}
// 가족 번호 칸 수는 설정 family_phone_max(기본 3). 줄여도 이미 적은 번호는 그대로 두고 새로 더하기만 화면(Phones)이 막는다

export function parseFamily(raw: string | null): Record<string, FamilyPhone[]> {
  try {
    const o = JSON.parse(raw ?? '{}') as Record<string, FamilyPhone[]>
    return o && typeof o === 'object' ? o : {}
  } catch {
    return {}
  }
}

function phonesOf(raw: string | null, person: string | null | undefined): FamilyPhone[] {
  if (!person) return []
  const list = parseFamily(raw)[person]
  return Array.isArray(list) ? list.filter((f) => f && typeof f.tel === 'string' && f.tel) : []
}

export const familyOf = (raw: string | null, person: string | null | undefined): FamilyPhone[] =>
  phonesOf(raw, person).filter((f) => !f.own)

/** 이 폰에 적어 둔 그 사람 번호 */
export const ownPhoneOf = (raw: string | null, person: string | null | undefined): string | null =>
  phonesOf(raw, person).find((f) => f.own)?.tel ?? null

export async function saveFamily(person: string, list: FamilyPhone[]) {
  const raw = await localGet('family_phones')
  const own = phonesOf(raw, person).filter((f) => f.own)
  await localSet('family_phones', JSON.stringify({ ...parseFamily(raw), [person]: [...list, ...own] }))
}

export async function saveOwnPhone(person: string, name: string, tel: string) {
  const raw = await localGet('family_phones')
  const list: FamilyPhone[] = [...familyOf(raw, person), { name, tel, own: true }]
  await localSet('family_phones', JSON.stringify({ ...parseFamily(raw), [person]: list }))
}
