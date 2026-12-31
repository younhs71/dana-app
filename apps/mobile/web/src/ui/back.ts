import { useEffect, useRef } from 'react'

/**
 * 폰 뒤로 버튼(안드로이드) 한 곳에서 처리.
 * - 화면(Screen)의 '‹'와 같은 동작을 한다(level 1).
 * - 화면에 '‹'가 없으면 바깥 틀(level 0)이 받는다: 쌓인 화면 → 첫 탭 → 앱을 뒤로 보냄.
 * - 처리기가 false를 돌려주면 폰이 앱을 뒤로 보낸다(끄지 않음 — 알람은 그대로).
 * 같은 수준에서는 나중에 붙은 것이 먼저. 수준을 나눈 까닭: React는 자식 effect가 부모보다 먼저 돈다.
 */
type Entry = { level: number; seq: number; run: () => boolean }
const entries: Entry[] = []
let seq = 0

/** 처리기를 붙이고, 떼는 함수를 돌려준다 */
export function addBack(level: number, run: () => boolean): () => void {
  const e: Entry = { level, seq: ++seq, run }
  entries.push(e)
  return () => {
    const i = entries.indexOf(e)
    if (i >= 0) entries.splice(i, 1)
  }
}

export function useBack(handler: (() => boolean) | undefined, level = 1) {
  const ref = useRef(handler)
  ref.current = handler
  const on = handler !== undefined
  useEffect(() => (on ? addBack(level, () => ref.current?.() ?? false) : undefined), [on, level])
}

/**
 * 머리 줄을 따로 그리는 화면(모임)과 방 안에 열린 판의 뒤로(명세 v4.135). 없으면 한 번에 모임 밖까지 나간다.
 * 안드로이드 뒤로 버튼과 아이폰 왼쪽 끝 밀기가 같이 쓴다
 */
export const useGoBack = (go: (() => void) | undefined, level = 1) =>
  useBack(
    go
      ? () => {
          go()
          return true
        }
      : undefined,
    level,
  )

// BACK-08 연속 누름: 짧은 사이에 두 번 오면 두 번째는 '처리함'으로 삼켜 앱이 뒤로 가지 않게
let last = 0
const REPEAT_MS = 300
/** 시험용: 연속 누름 시계를 처음으로 */
export function resetBackClock() {
  last = 0
}

/** 폰이 부른다. true = 앱 안에서 처리함 */
export function runBack(now = Date.now()): boolean {
  if (now - last < REPEAT_MS) return true
  last = now
  let top: Entry | undefined
  for (const e of entries) if (!top || e.level > top.level || (e.level === top.level && e.seq > top.seq)) top = e
  return top ? top.run() : false
}

declare global {
  interface Window {
    __danaBack?: () => boolean
  }
}
if (typeof window !== 'undefined') window.__danaBack = runBack
