// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { memoryPeople } from '../data/people'
import { newId } from '../data/store'
import { ChatRoom } from '../screens/ChatRoom'
import { ErrorBoundary } from '../ui/ErrorBoundary'
import { makeCtx, renderWith } from './render'

const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))

describe('D-075 열린 여남이 물음이 있는 방', () => {
  it('본인 방에 열린 SC01이 있어도 방이 그려짐(선언 전 사용으로 멈추지 않음)', async () => {
    const ctx = makeCtx()
    const people = memoryPeople(ctx.store, ctx.me)
    const me = await people.createMe({ display_name: '엄마', birth_year: 1980, relation: 'self', phone_kind: 'own' })
    ctx.me.id = me
    const room = (await ctx.store.select('chat_room', { person_id: me, kind: 'yeonami' }))[0]
    await ctx.store.write('chat_message', {
      id: newId(),
      person_id: me,
      room_id: room.id,
      sender_kind: 'yeonami',
      kind: 'question',
      scenario_code: 'SC01',
      subject_key: 'scenario:SC01:test',
      body: '새 약을 먹고 불편한 곳은 없어요?',
      state: 'open',
      quiet: false,
      created_at: new Date().toISOString(),
    })
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    renderWith(
      <ErrorBoundary>
        <ChatRoom onBack={vi.fn()} addMed={vi.fn()} go={vi.fn()} />
      </ErrorBoundary>,
      ctx,
      me,
    )
    await settle()
    expect(screen.queryByTestId('screen-error')).toBeNull()
    expect(screen.getByText(/새 약을 먹고 불편한 곳은 없어요/)).toBeTruthy()
    err.mockRestore()
  })
  it('그리다 오류가 나면 빈 화면 대신 안내', () => {
    const Boom = () => {
      throw new Error('boom')
    }
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    )
    expect(screen.getByTestId('screen-error').textContent).toContain('다시 열어 주세요')
    err.mockRestore()
  })
})
