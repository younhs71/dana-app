import { nowDate } from '../../app/clock'
import type { AvatarValue } from '../../ui/community/Avatar'
import type { CmGroup, CmRole } from './groups'
import type { RoomMessage, RoomPerson, RoomView, Sticker } from './room'

/** 메모리 모임 서버(demo.ts)의 대화방. 말은 와이어프레임 B4 v4.110 CM4와 같다 */
type Answer = { status: number; data: unknown }
type Route = [string, RegExp, (m: string[], body: Record<string, unknown>) => Answer]
export type DemoRoom = { view: RoomView; messages: RoomMessage[]; people: Record<string, RoomPerson>; seq: number }

const person = (kind: 'animal' | 'person', look: string, ground: string, mood = 'smile') =>
  (kind === 'animal'
    ? { kind, animal: look, mood, ground }
    : { kind, hair: look, skin: 's2', cloth: 'green', mood, ground }) as AvatarValue
const PEOPLE: [string, string, CmRole, AvatarValue, string, number][] = [
  ['me', '햇살', 'patient', person('animal', 'rabbit', 'peach'), '첫 입원을 준비하고 있어요', 15],
  ['p1', '도토리', 'family', person('animal', 'bear', 'sage'), '아이 곁을 지키는 엄마예요', 17],
  ['p2', '봄날', 'family', person('person', 'long', 'sky'), '치료 2년째예요. 물어봐 주세요', 17],
  ['p3', '단풍', 'patient', person('animal', 'fox', 'cream'), '천천히 나아지는 중이에요', 16],
  ['p4', '새벽', 'family', person('person', 'beanie', 'lilac'), '밤에 자주 들어와요', 15],
]
const FACES = [
  ['토닥토닥', 'bear', 'calm'],
  ['듣고 있어요', 'rabbit', 'smile'],
  ['고마워요', 'cat', 'wink'],
  ['쉬어 가요', 'dog', 'calm'],
  ['같이 있어요', 'fox', 'smile'],
  ['잘했어요', 'panda', 'wink'],
  ['괜찮아요', 'bear', 'smile'],
  ['힘들었죠', 'rabbit', 'sad'],
] as const
const stickers: Sticker[] = FACES.map(([name, animal, mood], i) => ({
  id: `s-${i}`,
  name,
  face: { kind: 'animal', animal, mood, ground: 'cream' },
}))
const TOOLS = {
  version: 'demo',
  same: false,
  packs: [
    { id: 'heart', name: '마음 전하기', stickers },
    { id: 'day', name: '하루 이야기', stickers: stickers.slice(0, 4) },
    { id: 'fun', name: '재미', stickers: stickers.slice(4) },
  ],
  starters: [
    '처음 왔어요. 인사드려요',
    '오늘 진료 다녀왔어요',
    '이럴 때 어떻게 하셨어요?',
    '먼저 겪은 분 계신가요?',
    '오늘은 조금 힘든 날이에요',
    '좋은 소식이 있어요',
  ],
}
const ok = (data: unknown): Answer => ({ status: 200, data })
const no = (code: string, more: object = {}): Answer => ({ status: 400, data: { code, ...more } })
const at = (h: number, m: number, days = 0) => {
  const d = nowDate()
  d.setDate(d.getDate() - days)
  d.setHours(h, m, 0, 0)
  return d.toISOString()
}

/** is: demo.ts의 how 낱말(muted · paused · waiting · again · aged · few · lit · quiet · two) */
export function demoRoom(g: CmGroup, is: (w: string) => boolean): DemoRoom {
  const teen = is('teen')
  const people = Object.fromEntries(
    PEOPLE.map(([id, nickname, role, avatar, intro, age]) => [
      id,
      {
        id,
        nickname,
        role,
        avatar,
        intro: is('left') && id === 'p1' ? '' : intro,
        age: teen ? age : null,
        me: id === 'me',
        left: is('left') && id === 'p1',
      } satisfies RoomPerson,
    ]),
  )
  const line = (seq: number, who: string | null, text: string, when: string, more: Partial<RoomMessage> = {}) => ({
    id: `m-${seq}`,
    seq,
    who,
    kind: 'text' as const,
    text,
    sticker_id: null,
    reply: null,
    reactions: {},
    mine: null,
    saved: false,
    at: when,
    edited: false,
    gone: false,
    folded: false,
    care: false,
    help: false,
    lived: null,
    question_id: null,
    ...more,
  })
  const messages: RoomMessage[] = [
    line(1, 'me', 'join', at(10, 18), { kind: 'system' }),
    line(2, 'p1', '첫 입원 때 뭘 챙기셨어요?', at(10, 20)),
    line(3, 'me', '저는 서류를 날짜별로 나눠 투명 파일에 넣어 갔어요', at(10, 22), {
      reply: { id: 'm-2', nickname: '도토리', text: '첫 입원 때 뭘 챙기셨어요?', gone: false },
      reactions: { feel: 3, thanks: 1 },
    }),
    line(4, 'p2', '저희는 약 먹는 때를 저녁으로 바꿨더니 편했어요', at(10, 24), { care: true }),
  ]
  const view: RoomView = {
    group: { id: g.id, name: g.name, kind: g.kind, band: teen ? 'teen' : 'adult' },
    members: g.members,
    now: g.now,
    stage: is('two') ? 2 : 1,
    status: is('muted') ? 'muted' : 'active',
    read_only: is('aged'),
    agreed: !is('again'),
    notify: true,
    paused: is('paused'),
    place: is('waiting') ? 3 : null,
    poll_sec: 5,
    edit_min: 10,
    show_days: 7,
    keep_days: 90,
    kick_votes: 5,
    report_fold: 3,
    closed: is('closed'),
    since: at(0, 0),
    question: is('quiet') ? null : { id: 'q-1', text: '약 먹는 시간을 어떻게 기억하세요?', answers: 4, mine: false },
    light: { mine: is('lit'), count: is('few') ? null : 23 },
    asks: is('asked')
      ? [{ message_id: 'm-3', nickname: '도토리', text: '저는 서류를 날짜별로 나눠 투명 파일에 넣어 갔어요' }]
      : [],
    notice: is('notice') ? { id: 'n-room', title: '또래 방 약속을 읽어 주세요' } : null,
    rule: is('rule') ? { id: 'n-rule', title: '모임 약속' } : null,
    my_posts: 2,
    my_words: 12,
    leave_days: 7,
    more: false,
  }
  return { view, messages: is('waiting') ? [] : messages, people, seq: messages.length }
}

/** 90일 안의 옛 말(찾기 · 저장함) */
const older = (r: DemoRoom): RoomMessage[] => {
  const base = { ...r.messages[1], reactions: {}, reply: null }
  return [
    {
      ...base,
      id: 'old-1',
      seq: -1,
      who: 'p1',
      text: '입원 준비물 목록을 냉장고에 붙여 뒀어요',
      at: at(9, 0, 2),
      saved: true,
    },
    {
      ...base,
      id: 'old-2',
      seq: -2,
      who: 'p2',
      text: '입원 준비할 때 보호자 침구는 병원에 물어보세요',
      at: at(9, 0, 17),
    },
    {
      ...base,
      id: 'old-3',
      seq: -3,
      who: 'p4',
      text: '저희는 입원 준비를 일주일 전부터 했어요',
      at: at(9, 0, 54),
      saved: true,
    },
  ]
}

export function roomRoutes(room: (id: string) => DemoRoom | null, is: (w: string) => boolean): Route[] {
  // 신고 · 추천은 한 번씩. 멈춘 사람의 이야기도 한 번
  const sent = new Set<string>()
  const once = (key: string, data: unknown) => {
    if (sent.has(key)) return no('CMU0016')
    sent.add(key)
    return ok(data)
  }
  const mine = (r: DemoRoom) => ({
    group: { id: r.view.group.id, name: r.view.group.name },
    status: is('banned') ? 'banned' : is('removed') ? 'removed' : 'muted',
    reason: is('removed') || is('banned') ? 'abuse' : 'sell',
    told: sent.has('story'),
    date: is('removed') ? '2027-01-25' : null,
  })
  const R = '^\\/groups\\/([^/]+)\\/'
  const re = (rest: string) => new RegExp(`${R}${rest}$`)
  const on = (
    rest: string,
    method: string,
    run: (r: DemoRoom, m: string[], b: Record<string, unknown>) => Answer,
  ): Route => [
    method,
    re(rest),
    (m, b) => {
      const r = room(m[1])
      return r ? run(r, m, b) : no('CMU0006')
    },
  ]
  const page = (r: DemoRoom, messages: RoomMessage[]) => ok({ messages, people: r.people, more: false })
  const find = (r: DemoRoom, id: string) => [...r.messages, ...older(r)].find((m) => m.id === id)
  const people = (r: DemoRoom) => Object.values(r.people)
  return [
    ['GET', /^\/stickers$/, () => ok(TOOLS)],
    on('room', 'GET', (r) =>
      ok({ ...r.view, messages: r.messages.filter((m) => !r.people[m.who ?? '']?.hidden), people: r.people }),
    ),
    on('messages', 'GET', (r) => page(r, [])),
    on('messages', 'POST', (r, _, b) => {
      const text = String(b.text ?? '')
      if (/\d{3}-?\d{4}|\[전화번호\]/.test(text)) return no('CMU0012')
      const to = b.reply_to ? find(r, String(b.reply_to)) : null
      const m: RoomMessage = {
        ...r.messages[1],
        id: String(b.id),
        seq: ++r.seq,
        who: 'me',
        kind: b.sticker_id ? 'sticker' : b.lived ? 'lived' : 'text',
        text,
        sticker_id: (b.sticker_id as string) ?? null,
        reply: to
          ? { id: to.id, nickname: r.people[to.who ?? '']?.nickname ?? '다나 운영팀', text: to.text, gone: false }
          : null,
        reactions: {},
        mine: null,
        at: nowDate().toISOString(),
        question_id: (b.question_id as string) ?? null,
      }
      r.messages.push(m)
      if (m.question_id && r.view.question) r.view.question = { ...r.view.question, answers: 5, mine: true }
      return page(r, [m])
    }),
    on('messages\\/([^/]+)', 'PATCH', (r, [, , id], b) => {
      const m = find(r, id)
      if (!m) return no('CMU0018')
      Object.assign(m, { text: b.text, edited: true })
      return page(r, [m])
    }),
    on('messages\\/([^/]+)', 'DELETE', (r, [, , id]) => {
      const m = find(r, id)
      if (!m) return no('CMU0018')
      Object.assign(m, { text: '', gone: true, reactions: {} })
      return page(r, [m])
    }),
    on('messages\\/([^/]+)\\/around', 'GET', (r, [, , id]) => page(r, [find(r, id)!])),
    on('messages\\/([^/]+)\\/reaction', 'PUT', (r, [, , id], b) => {
      const m = find(r, id)!
      if (m.mine) m.reactions = { ...m.reactions, [m.mine]: (m.reactions[m.mine] ?? 1) - 1 }
      m.mine = b.code as RoomMessage['mine']
      if (m.mine) m.reactions = { ...m.reactions, [m.mine]: (m.reactions[m.mine] ?? 0) + 1 }
      return page(r, [m])
    }),
    on('messages\\/([^/]+)\\/reactions', 'GET', (r, [, , id]) => {
      const codes = ['feel', 'feel', 'feel', 'thanks']
      const [, ...others] = people(r)
      const order = [others[0], others[1], others[3], others[2]]
      return ok({ counts: find(r, id)!.reactions, people: order.map((p, i) => ({ ...p, code: codes[i] })) })
    }),
    on('messages\\/([^/]+)\\/save', 'PUT', (r, [, , id], b) => {
      find(r, id)!.saved = Boolean(b.on)
      return ok(null)
    }),
    on('saved', 'GET', (r) =>
      page(r, [...r.messages.filter((m) => m.saved || m.id === 'm-4'), ...older(r).filter((m) => m.saved)]),
    ),
    on('search', 'POST', (r, _, b) => {
      const key = String(b.word).replace(/\s/g, '')
      const all = [...r.messages].reverse().concat(b.all ? older(r) : older(r).slice(0, 1))
      return page(
        r,
        all.filter((m) => m.kind === 'text' && m.text.replace(/\s/g, '').includes(key)),
      )
    }),
    on('people', 'GET', (r) => ok({ now: people(r).slice(0, 4), others: people(r).slice(4) })),
    on('people\\/([^/]+)', 'GET', (r, [, , id]) =>
      r.people[id]
        ? ok({ ...r.people[id], shown: id === 'p1' && !r.people[id].left ? { since: '1년쯤' } : {} })
        : no('CMU0018'),
    ),
    on('people\\/([^/]+)\\/hide', 'PUT', (r, [, , id], b) => {
      r.people[id].hidden = Boolean(b.on)
      return ok(null)
    }),
    on('reports', 'POST', (r, _, b) => {
      const folded =
        ['sell', 'money', 'privacy'].includes(String(b.reason)) && !['person', 'group'].includes(String(b.kind))
      const said = once(`${b.kind} ${b.id}`, { folded })
      const m = r.messages.find((x) => x.id === b.id)
      if (said.status === 200 && m && folded) Object.assign(m, { folded: true, text: '' })
      return said
    }),
    on('votes', 'POST', (_, __, b) => once(`vote ${b.person}`, { ok: true })),
    on('case', 'GET', (r) => ok(mine(r))),
    on('case\\/story', 'POST', (r) => {
      if (sent.has('story')) return no('CMU0020')
      sent.add('story')
      return ok(mine(r))
    }),
    on('notify', 'PUT', (r, _, b) => {
      r.view.notify = Boolean(b.on)
      return ok(null)
    }),
    on('light', 'PUT', (r, _, b) => {
      const was = r.view.light!
      const count = was.count === null ? null : was.count + (b.on ? 1 : -1)
      r.view.light = { mine: Boolean(b.on), count }
      return ok(r.view.light)
    }),
  ]
}
