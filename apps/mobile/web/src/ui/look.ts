/**
 * X6 화면 꾸미기(B2 v1.0, 이 폰에만): 색 7종 · 캐릭터 4종 · 야간 · 움직임 · 크게 보기 · 앱 잠금.
 * 값은 폰 저장소에 두고 앱을 열 때 <html data-*>로 바로 입힌다(가족은 각자 자기 폰에서 고른다).
 * 앱 잠금은 처음에 꺼져 있고, 설정에서 켠다(12/5 팀장).
 */
import { useSyncExternalStore } from 'react'

export type Pal = 'apricot' | 'record' | 'forest' | 'ocean' | 'lavender' | 'rose' | 'milk'
export type Char = 'yeonam' | 'ieum' | 'mongsil' | 'none'
export type Night = 'off' | 'on' | 'system'
export type Motion = 'calm' | 'normal' | 'lively'

export interface Look {
  pal: Pal
  char: Char
  night: Night
  /** null이면 그 사람의 나이에 맞춘 값(person.motion: less → 차분하게) */
  motion: Motion | null
  large: boolean
  lock: boolean
  /** OP9 보는 방식: 한 화면에 모두 / 한 단계씩(13세 이하 · 설정 elder_from_age 이상 미리 고름) */
  view: 'all' | 'step'
}

export const PALS: [Pal, string, string][] = [
  ['apricot', '살구', '#cf6414'],
  ['record', '기록지', '#b23a2a'],
  ['forest', '숲', '#3f8f47'],
  ['ocean', '바다', '#2c82c0'],
  ['lavender', '라벤더', '#8460c6'],
  ['rose', '장미', '#d04a6a'],
  ['milk', '우유', 'linear-gradient(135deg, #ffffff 50%, #cf6414 50%)'],
]
export const CHARS: [Char, string][] = [
  ['yeonam', '여남이'],
  ['ieum', '이음이'],
  ['mongsil', '몽실이'],
  ['none', '없음'],
]

export const DEFAULT_LOOK: Look = {
  pal: 'apricot',
  char: 'yeonam',
  night: 'off',
  motion: null,
  large: false,
  lock: false,
  view: 'all',
}
const KEY = 'dana.look'

function read(): Look {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Look>
    const v = { ...DEFAULT_LOOK, ...o }
    if (!PALS.some((p) => p[0] === v.pal)) v.pal = 'apricot'
    if (!CHARS.some((c) => c[0] === v.char)) v.char = 'yeonam'
    if (!['off', 'on', 'system'].includes(v.night)) v.night = 'off'
    if (v.motion !== null && !['calm', 'normal', 'lively'].includes(v.motion)) v.motion = null
    return v
  } catch {
    return { ...DEFAULT_LOOK }
  }
}

let current = read()
const listeners = new Set<() => void>()

export function getLook(): Look {
  return current
}

/** 사람의 기본 움직임(person.motion)을 앱이 알게 되면 넣어 준다 */
let personMotion: Motion = 'normal'
export function setPersonMotion(m: 'less' | 'normal' | string | null | undefined, kid = false) {
  personMotion = kid ? 'lively' : m === 'less' ? 'calm' : 'normal'
  applyLook()
}

export function applyLook(v: Look = current) {
  const root = document.documentElement
  root.dataset.pal = v.pal
  const dark =
    v.night === 'on' ||
    (v.night === 'system' && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches)
  if (dark) root.dataset.night = ''
  else delete root.dataset.night
  root.dataset.motion = v.motion ?? personMotion
  root.dataset.view = v.view
  if (v.large) root.dataset.large = ''
  else delete root.dataset.large
}

export function setLook(patch: Partial<Look>) {
  current = { ...current, ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    // 저장이 안 되면 지금 화면에만
  }
  applyLook()
  listeners.forEach((f) => f())
}

export function useLook(): Look {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    () => current,
  )
}
