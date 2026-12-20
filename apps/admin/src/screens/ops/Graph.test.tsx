// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Graph } from './Graph'

describe('구조 그래프', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('받은 그림을 스크립트만 허용한 샌드박스 iframe에 넣는다', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<p>그래프</p>', { status: 200 }))
    render(<Graph go={() => {}} />)
    const frame = await screen.findByTitle('구조 그래프')
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame.getAttribute('srcdoc')).toContain('그래프')
  })

  it('못 받으면 안내를 보인다', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 404 }))
    render(<Graph go={() => {}} />)
    expect(await screen.findByRole('alert')).toBeTruthy()
  })
})
