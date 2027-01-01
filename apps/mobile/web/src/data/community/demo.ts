import { nowDate } from '../../app/clock'
import type { ApiRequest, ApiResponse } from '../../api/client'
import type { Call } from './api'
import { demoPosts, postRoutes, type DemoPosts } from './demoPosts'
import { pushRoutes } from './demoPush'
import { demoRoom, roomRoutes, type DemoRoom } from './demoRoom'
import type {
  CmGroup,
  CmRole,
  Entry,
  EntryCheck,
  GroupKind,
  GroupList,
  GroupRequest,
  MyProfile,
  Profile,
} from './groups'

/**
 * 캡처(?demo)와 시험에 쓰는 모임 서버. 서버와 같은 모양으로 답하고 메모리에만 둔다(앱 안에서는 쓰지 않는다).
 * 이름 · 병은 와이어프레임 B4 v4.110처럼 [ ] 표기만 쓴다.
 * how: patient 환자 폰 / teen 14~19살 / empty 아직 소개 없음 / new 가입 전 / year 태어난 해를 안 적음 / joined 이미 들어감
 * / two 2단계, 대화방은 demoRoom의 낱말
 */
type Answer = { status: number; data: unknown }
const ok = (data: unknown): Answer => ({ status: 200, data })
const no = (code: string, more: object = {}): Answer => ({ status: 400, data: { code, ...more } })

const NAMES: [string, [number, number], [number, number]][] = [
  // 큰 묶음, [환우 모임 사람 · 지금], [환우 가족 모임 사람 · 지금]. 사람이 없으면 아직 안 연 모임
  ['암 · 혈액', [23, 6], [18, 4]],
  ['이식 · 투석', [30, 9], [9, 1]],
  ['희귀 · 유전', [0, 0], [0, 0]],
  ['면역 · 관절 · 장', [12, 1], [0, 0]],
]
const RULES = { wait_open_max: 10, keep_days: 90, kick_votes: 5 }

export type Demo = Call & {
  /** 들어간 모임의 대화방 */
  room: (id: string) => (DemoRoom & { share: DemoPosts }) | null
  /** 시험이 들여다보는 값 */
  groups: CmGroup[]
  calls: ApiRequest[]
  profile: Profile | null
  requests: GroupRequest[]
  /** 다음 부르기를 이 답으로 */
  fail: Answer | 'offline' | null
}

export function communityDemo(how: string | null = null): Demo {
  const is = (w: string) => (how ?? '').split(',').includes(w)
  const teen = is('teen')
  const role: CmRole = teen || is('patient') ? 'patient' : 'family'
  const joined = is('joined')
  const group = (id: string, board: string, kind: GroupKind, name: string, at: [number, number], ids: string[]) => ({
    id,
    board_id: board,
    kind,
    name,
    conditions: ids.map((condition_id) => ({ condition_id, care: 'any' as const })),
    status: at[0] ? ('open' as const) : ('ready' as const),
    order: 0,
    want: { count: at[0] ? 0 : 3, mine: false },
    members: at[0],
    now: at[1],
    full: at[0] === 30,
    waiting: at[0] === 30 ? 6 : 0,
    mine: null,
  })
  const ids = (g: number) => {
    const from = [0, 12, 18, 32][g] + 11
    return Array.from({ length: [12, 6, 14, 9][g] }, (_, i) => `demo-${from + i}`)
  }
  const groups: CmGroup[] = teen
    ? [
        group('teen', 'b-teen', 'all', '다나 또래 방', [14, 3], []),
        group(
          'peer-0',
          'b-t0',
          'peer',
          '소아암 · 혈액 또래 모임',
          [6, 1],
          Array.from({ length: 60 }, (_, i) => `demo-${i + 60}`),
        ),
      ]
    : [
        group('all', 'b-all', 'all', '다나 모두의 방', [132, 9], []),
        ...NAMES.flatMap(([name, patients, families], g) => [
          ...(role === 'patient' ? [group(`p-${g}`, `b-${g}`, 'patient', `${name} 환우 모임`, patients, ids(g))] : []),
          group(`f-${g}`, `b-${g}`, 'family', `${name} 환우 가족 모임`, families, ids(g)),
        ]),
      ]
  groups.forEach((g, i) => (g.order = i))
  const me: Profile | null =
    is('named') || joined
      ? { nickname: '햇살', avatar: null, intro: '첫 입원을 준비하고 있어요', shown: {}, lived: [] }
      : null
  const sit = (g: CmGroup) =>
    (g.mine = { status: 'active', seated: !g.full, return_date: null, unread: 0, read_only: false })
  // talked: 말이 오간 모임 넷(대화 목록에 시각 · 안 읽은 수)
  if (joined) groups.slice(0, is('talked') ? 4 : 2).forEach(sit)
  if (is('talked'))
    groups.slice(0, 4).forEach((g, i) => {
      const at = new Date(nowDate().getTime() - [20, 95, 240, 1500][i] * 60_000).toISOString()
      if (g.mine) g.mine = { ...g.mine, last_at: at, unread: i ? 0 : 12 }
    })
  for (const status of ['muted', 'removed', 'banned'] as const)
    if (is(status) && groups[1].mine)
      groups[1].mine = { ...groups[1].mine, status, return_date: status === 'removed' ? '2027-01-25' : null }

  const checks = (): EntryCheck[] => [
    { key: 'account', ok: !is('new') },
    teen
      ? { key: 'teen', ok: true }
      : { key: 'adult', ok: !is('year'), ...(is('year') ? { need_birth_year: true } : {}) },
    ...(is('days') ? [{ key: 'days' as const, ok: !is('new'), days: 3, date: null }] : []),
  ]
  const profile = (): MyProfile => ({
    role,
    lived_on: is('two'),
    band: teen ? 'teen' : 'adult',
    need: 1,
    age: teen ? 15 : null,
    profile: self.profile,
  })
  const rooms = new Map<string, DemoRoom & { share: DemoPosts }>()
  const room = (id: string) => {
    const g = find(id)
    if (!g?.mine) return null
    if (!rooms.has(id)) {
      const r = demoRoom(g, is)
      rooms.set(id, { ...r, share: demoPosts(r, is) })
    }
    return rooms.get(id)!
  }
  const routes: [string, RegExp, (m: RegExpExecArray, body: Record<string, unknown>) => Answer][] = [
    [
      'GET',
      /^\/groups$/,
      () =>
        ok({
          role,
          band: teen ? 'teen' : 'adult',
          profile: Boolean(self.profile),
          stage: is('two') ? 2 : 1,
          profile_need: 1,
          rec_max: 3,
          wait_open_max: RULES.wait_open_max,
          groups,
        } satisfies GroupList),
    ],
    ['POST', /^\/groups\/([^/]+)\/want$/, ([, id]) => want(id, true)],
    ['DELETE', /^\/groups\/([^/]+)\/want$/, ([, id]) => want(id, false)],
    [
      'GET',
      /^\/groups\/([^/]+)\/entry$/,
      ([, id]) => {
        const g = find(id)
        if (!g) return no('CMU0001')
        const list = checks()
        return ok({
          group: { id, name: g.name, kind: g.kind, band: teen ? 'teen' : 'adult' },
          role,
          checks: list,
          ready: list.every((c) => c.ok),
          consent: { agreed: false },
          profile: Boolean(self.profile),
          members: g.members,
          now: g.now,
          full: g.full,
          waiting: g.waiting,
          ...RULES,
        } satisfies Entry)
      },
    ],
    [
      'POST',
      /^\/groups\/([^/]+)\/join$/,
      ([, id]) => {
        const g = find(id)
        if (!g || !self.profile) return no('CMU0001')
        sit(g)
        g.members += 1
        return ok({ status: 'active', room_id: g.full ? null : `r-${id}`, waiting: g.full })
      },
    ],
    [
      'POST',
      /^\/groups\/([^/]+)\/leave$/,
      ([, id]) => {
        const g = find(id)
        if (g) g.mine = null
        return ok(null)
      },
    ],
    ...roomRoutes(room, is),
    ...postRoutes(room, (how ?? '').split(',')),
    ...pushRoutes(room, (how ?? '').split(',')),
    ['GET', /^\/profile$/, () => ok(profile())],
    [
      'PUT',
      /^\/profile$/,
      (_, b) => {
        const { nickname, avatar, intro, lived, ...shown } = b as Pick<
          Profile,
          'nickname' | 'avatar' | 'intro' | 'lived'
        >
        if (nickname === '봄날') return no('CMU0009')
        self.profile = { nickname, avatar, intro, lived, shown }
        return ok(profile())
      },
    ],
    ['GET', /^\/requests$/, () => ok({ requests: self.requests })],
    [
      'POST',
      /^\/requests$/,
      (_, b) => {
        const same = self.requests.some((r) => r.typed_name && r.typed_name === b.typed_name)
        if (same) return no('CMU0020')
        self.requests.push({
          id: `q-${self.requests.length + 1}`,
          condition_id: (b.condition_id as string) ?? null,
          typed_name: (b.typed_name as string) ?? '',
          status: 'waiting',
          waiting: 4,
        })
        return ok({ requests: self.requests })
      },
    ],
    [
      'DELETE',
      /^\/requests\/([^/]+)$/,
      ([, id]) => {
        self.requests = self.requests.filter((r) => r.id !== id)
        return ok(null)
      },
    ],
  ]
  const find = (id: string) => groups.find((g) => g.id === id)
  function want(id: string, on: boolean): Answer {
    const g = find(id)
    if (!g) return no('CMU0001')
    if (on !== g.want.mine) g.want = { count: g.want.count + (on ? 1 : -1), mine: on }
    return ok(g.want)
  }
  const call = async (req: ApiRequest): Promise<ApiResponse<unknown>> => {
    self.calls.push(req)
    const failed = self.fail
    self.fail = null
    if (failed === 'offline') throw new Error('offline')
    if (failed) return failed as ApiResponse<unknown>
    const path = req.path.replace('/v1/community', '')
    for (const [method, re, answer] of routes) {
      const m = method === req.method && re.exec(path.split('?')[0])
      if (m) m.input = path
      // 화면이 받은 값을 고쳐도 서버 값은 그대로이게 복사해서 준다
      if (m) return structuredClone(answer(m, (req.body ?? {}) as Record<string, unknown>)) as ApiResponse<unknown>
    }
    return no('CMU0001') as ApiResponse<unknown>
  }
  const self = Object.assign(call, {
    groups,
    room,
    calls: [],
    profile: me,
    requests: [],
    fail: null,
  }) as unknown as Demo
  return self
}
