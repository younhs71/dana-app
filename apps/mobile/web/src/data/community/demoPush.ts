import type { DemoRoom } from './demoRoom'
import type { PushTo } from './push'

type Answer = { status: number; data: unknown }
type Route = [string, RegExp, (m: RegExpExecArray, body: Record<string, unknown>) => Answer]
const ok = (data: unknown): Answer => ({ status: 200, data })
const gone: Answer = { status: 404, data: { code: 'CMU0018' } }

/** 알림을 누른 뒤의 답(demo.ts). 알림 번호는 'p-{갈 곳}' */
export function pushRoutes(room: (id: string) => DemoRoom | null, how: string[]): Route[] {
  const group = { id: 'all', name: '다나 모두의 방' }
  const to: Record<string, PushTo> = {
    'p-room': { to: 'room', group, ref: null },
    'p-reply': { to: 'room', group, ref: 'm-2' },
    'p-post': { to: 'post', group, ref: 'post-1' },
    'p-entry': { to: 'entry', group, ref: null },
    'p-held': { to: 'held', group, ref: null },
    'p-lived': { to: 'lived', group, ref: 'a-1' },
    'p-peer': {
      to: 'peer',
      group: { id: 'teen', name: '다나 또래 방' },
      ref: null,
      peer: { name: '하늘이', date: '2026-12-07' },
    },
  }
  const ask = { status: 'sent' }
  return [
    ['GET', /^\/pushes\/([^/]+)$/, ([, id]) => (to[id] ? ok(to[id]) : gone)],
    [
      'GET',
      /^\/lived\/a-1$/,
      () =>
        how.includes('gone')
          ? gone
          : ok({
              id: 'a-1',
              code: 'admit',
              text: '무엇을 챙겨 가면 좋을까요?',
              at: '2026-12-07T10:00:00+09:00',
              group,
              status: ask.status,
              gap_days: 7,
            }),
    ],
    [
      'POST',
      /^\/lived\/a-1\/answer$/,
      () => {
        ask.status = 'answered'
        return room(group.id) ? ok({ group: group.id }) : gone
      },
    ],
    ['POST', /^\/lived\/a-1\/skip$/, () => ok(null)],
    ['DELETE', /^\/lived$/, () => ok(null)],
  ]
}
