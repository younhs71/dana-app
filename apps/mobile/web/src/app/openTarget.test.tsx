// @vitest-environment jsdom
import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { localGet } from '../data/localPrefs'
import { parseOpen, useOpenTarget, useSeen } from './openTarget'

describe('D-1225-03 폰 알림을 누르면 그 대화방', () => {
  it('갈 곳 읽기: 방 · 내 방 · 소식 · 도움, 모르는 글은 무시', () => {
    expect(parseOpen('room:abc', 'me1')).toEqual({ room: 'abc' })
    expect(parseOpen('room:me', 'me1')).toEqual({ room: 'me1' })
    expect(parseOpen('room:me', null)).toBeNull()
    expect(parseOpen('news', 'me1')).toBe('news')
    expect(parseOpen('help', 'me1')).toBe('help')
    expect(parseOpen('night', 'me1')).toBe('night') // D-1226-23 밤 정리
    expect(parseOpen('club:p-1', null)).toEqual({ club: 'p-1' }) // 모임 알림(COM-6)
    expect(parseOpen('x', 'me1')).toBeNull()
  })
  it('화면이 떠 있을 때만 받는다(그 전에는 폰이 다시 건넴)', () => {
    const go = vi.fn()
    expect(window.__danaOpen).toBeUndefined()
    const h = renderHook(() => useOpenTarget(go))
    expect(window.__danaOpen!('room:abc')).toBe(true)
    expect(go).toHaveBeenCalledWith('room:abc')
    h.unmount()
    expect(window.__danaOpen).toBeUndefined()
  })
  it('소식을 보면 본 때를 이 폰에 적는다', async () => {
    renderHook(() => useSeen('seen_news'))
    await vi.waitFor(async () => expect(Number(await localGet('seen_news'))).toBeGreaterThan(0))
  })
})
