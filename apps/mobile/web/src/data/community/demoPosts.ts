import { nowDate } from '../../app/clock'
import type { DemoRoom } from './demoRoom'
import type { Cell, Comment, Draft, Mark, Notice, PostFull, PostLine, Topic } from './posts'

/** 메모리 모임 서버(demo.ts)의 경험 나눔. 글은 와이어프레임 B4 v4.112 CM6 · CM7 · CME3와 같다 */
type Answer = { status: number; data: unknown }
type Route = [string, RegExp, (m: RegExpExecArray, body: Record<string, unknown>) => Answer]
const ok = (data: unknown): Answer => ({ status: 200, data })
const no = (code: string, more: object = {}): Answer => ({ status: 400, data: { code, ...more } })
const ago = (hours: number) => new Date(nowDate().getTime() - hours * 3_600_000).toISOString()

export type DemoPosts = { posts: PostFull[]; hidden: Set<string>; notices: Notice[] }
type Seed = [string, Topic, string, number, string, string, number, number, string, boolean?]
const SEEDS: Seed[] = [
  // 번호, 주제, 쓴 사람, 몇 시간 전, 제목, 무엇을 해 봤나, 도움, 나도, 치료 상황, 다른 묶음
  [
    'w1',
    'work',
    'p1',
    30,
    '학교에 병을 어떻게 알렸는지',
    '담임 선생님께 먼저 말하고, 반 친구들에게는 아이가 직접 말했어요',
    14,
    5,
    '치료 중',
  ],
  ['w2', 'med', 'p2', 52, '약 먹기 싫어할 때 해 본 것', '시간을 바꾸는 것보다 순서를 정해 준 것이 통했어요', 9, 6, ''],
  [
    'w3',
    'work',
    'p4',
    24 * 200,
    '회사에 쉬는 날을 부탁한 방법',
    '진료 날짜를 한 달 치씩 미리 알려 드렸어요',
    21,
    2,
    '',
    true,
  ],
]
const VISIT: Seed = [
  'w4',
  'visit',
  'p3',
  2,
  '입원 서류 정리하는 법',
  '저는 서류를 날짜별로 나눠 투명 파일에 넣어 갔어요',
  8,
  5,
  '치료 중',
]

export function demoPosts(r: DemoRoom, is: (w: string) => boolean): DemoPosts {
  const board = r.view.group.name.replace(/ (환우|또래).*$/, '')
  const post = ([id, topic, who, hours, title, tried, helped, too, stage, other]: Seed): PostFull => {
    const p = r.people[who]
    return {
      id,
      topic,
      board: other ? '희귀 · 유전' : board,
      role: p.role,
      age: p.age,
      condition: '',
      stage,
      audience: 'all',
      title,
      excerpt: tried.slice(0, 60),
      situation: '첫 입원을 준비했어요',
      tried,
      outcome: '검사 결과지는 맨 앞에 두니 찾기 쉬웠어요',
      again: '',
      counts: { helped, tried: too },
      marks: [],
      comments: 0,
      saved: false,
      picked: false,
      mine: who === 'me',
      at: ago(hours),
      who: p,
      thread: [],
      can_write: r.view.status === 'active' && !r.view.read_only,
      report_fold: r.view.report_fold,
      band: r.view.group.band,
    }
  }
  const visit = post(VISIT)
  const said = (id: string, who: string, text: string, parent: string | null, hearts: number): Comment => ({
    id,
    parent,
    who: r.people[who],
    writer: who === 'p3',
    text,
    hearts,
    liked: false,
    gone: false,
    at: ago(1),
  })
  visit.thread = [
    said('c1', 'p1', '파일에 날짜를 써도 좋겠네요', null, 2),
    said('c2', 'p3', '맞아요, 저도 스티커 붙였어요', 'c1', 0),
    said('c3', 'p2', '저장해 두었다가 볼게요', null, 0),
  ]
  visit.comments = 3
  const base = { source: null, checked: null, link: null, at: ago(24 * 7), posts: 0, items: [], guide: null }
  const notices: Notice[] = [
    {
      ...base,
      id: 'n-share',
      place: 'share',
      topic: null,
      title: '글 쓰기 전에 읽어 주세요',
      body: '약 이름과 용량은 적지 않아요\n겪은 일만 적어 주세요',
    },
    {
      ...base,
      id: 'n-room',
      place: 'room',
      topic: null,
      title: '또래 방 약속을 읽어 주세요',
      body: '따로 만나자는 말에 답하지 않아요',
    },
    {
      ...base,
      id: 'n-rule',
      place: 'rule',
      topic: null,
      title: '모임 약속',
      body: '약을 바꾸거나 끊으라고 권하지 않아요',
    },
    {
      ...base,
      id: 'n-guide',
      place: 'guide',
      topic: 'med',
      title: '약 먹는 때를 정하는 법',
      body: '공식 글로 이어 드려요',
      source: '[기관 이름 1]',
      checked: '2026-12-01',
      link: 'https://example.org/guide',
    },
    {
      ...base,
      id: 'n-digest',
      place: 'digest',
      topic: 'med',
      title: '약 먹는 시간, 다들 이렇게 챙겨요',
      body: '',
      posts: 9,
      items: [
        { id: 'i1', title: '밥 먹는 자리에 약을 둬요', body: '세 사람이 같은 방법을 썼어요', posts: 3 },
        { id: 'i2', title: '알림을 가족과 같이 받아요', body: '놓쳤을 때 가족이 말해 줘요', posts: 4 },
        { id: 'i3', title: '학교에서는 보건실에 맡겨요', body: '점심 약을 놓치지 않게 됐어요', posts: 2 },
      ],
      guide: { id: 'n-guide', source: '[기관 이름 1]' },
    },
  ]
  const posts = is('blank') ? [] : [...SEEDS.map(post), visit]
  return { posts, hidden: new Set(), notices }
}

const line = (p: PostFull): PostLine => ({ ...p, comments: p.thread.filter((c) => !c.gone).length })

export function postRoutes(room: (id: string) => (DemoRoom & { share: DemoPosts }) | null, how: string[]): Route[] {
  type Room = NonNullable<ReturnType<typeof room>>
  const on = (
    rest: string,
    method: string,
    run: (r: Room, m: RegExpExecArray, b: Record<string, unknown>) => Answer,
  ): Route => [
    method,
    new RegExp(`^\\/groups\\/([^/]+)\\/${rest}$`),
    (m, b) => {
      const r = room(m[1])
      return r ? run(r, m, b) : no('CMU0006')
    },
  ]
  const seen = (r: Room) => r.share.posts.filter((p) => !r.share.hidden.has(p.who?.id ?? ''))
  const one = (r: Room, id: string) => seen(r).find((p) => p.id === id)
  const full = (p: PostFull | undefined, more: object = {}) =>
    p ? ok({ ...p, comments: line(p).comments, ...more }) : no('CMU0018')
  const page = (posts: PostFull[]) => ok({ posts: posts.map(line), more: false })
  const fill = (p: PostFull, b: Record<string, unknown>) => {
    const d = b as unknown as Draft
    if (/\[전화번호\]/.test(JSON.stringify(d))) return false
    Object.assign(p, { title: d.title, topic: d.topic, audience: d.audience, excerpt: d.tried.slice(0, 60) })
    for (const c of ['situation', 'tried', 'outcome', 'again'] satisfies Cell[]) p[c] = d[c]
    return true
  }
  return [
    on('posts', 'GET', (r, m) => {
      const q = new URLSearchParams(m.input?.split('?')[1] ?? '')
      const topic = q.get('topic')
      const mine = r.share.posts.find((p) => p.id === 'w4')?.board
      const list = q.get('item')
        ? seen(r).slice(0, 3)
        : topic
          ? seen(r)
              .filter((p) => p.topic === topic)
              .sort((a, b) => b.counts.helped + b.counts.tried - a.counts.helped - a.counts.tried)
          : seen(r).filter((p) => p.board === mine && p.id !== 'w4')
      const digest = r.share.notices.find((n) => n.place === 'digest' && (!topic || n.topic === topic))
      const notice = r.share.notices.find((n) => n.place === 'share')!
      return ok({
        posts: list.map(line),
        more: false,
        board: mine ?? '',
        can_write: r.view.status === 'active' && !r.view.read_only,
        write_days: how.includes('fresh') ? 3 : 0,
        role: r.people.me.role,
        band: r.view.group.band,
        notice: { id: notice.id, title: notice.title },
        digest:
          digest && !how.includes('blank')
            ? { id: digest.id, title: digest.title, posts: digest.posts, at: digest.at }
            : null,
      })
    }),
    on('posts', 'POST', (r, _, b) => {
      const again = r.share.posts.find((p) => p.id === b.id)
      if (again) return full(again)
      const p: PostFull = {
        ...r.share.posts[0],
        id: String(b.id),
        stage: '',
        counts: { helped: 0, tried: 0 },
        marks: [],
        saved: false,
        mine: true,
        role: r.people.me.role,
        age: r.people.me.age,
        who: r.people.me,
        thread: [],
        at: nowDate().toISOString(),
      }
      if (!fill(p, b)) return no('CMU0012')
      r.share.posts.unshift(p)
      r.view.my_posts += 1
      r.view.asks = r.view.asks.filter((a) => a.message_id !== b.from_message)
      return full(p, { help: false })
    }),
    on('posts\\/search', 'POST', (r, _, b) => {
      const key = String(b.word).replace(/\s/g, '')
      return page(seen(r).filter((p) => (p.title + p.tried).replace(/\s/g, '').includes(key)))
    }),
    on('posts\\/saved', 'GET', (r) => page(seen(r).filter((p) => p.saved))),
    on('posts\\/([^/]+)', 'GET', (r, [, , id]) => full(one(r, id))),
    on('posts\\/([^/]+)', 'PUT', (r, [, , id], b) => (fill(one(r, id)!, b) ? full(one(r, id)) : no('CMU0012'))),
    on('posts\\/([^/]+)', 'DELETE', (r, [, , id]) => {
      r.share.posts = r.share.posts.filter((p) => p.id !== id)
      return ok(null)
    }),
    on('posts\\/([^/]+)\\/marks\\/([^/]+)', 'PUT', (r, [, , id, code], b) => {
      const p = one(r, id)!
      const was = p.marks.includes(code as Mark)
      if (was !== b.on) p.counts[code as Mark] += b.on ? 1 : -1
      p.marks = [...p.marks.filter((c) => c !== code), ...(b.on ? [code as Mark] : [])]
      return full(p)
    }),
    on('posts\\/([^/]+)\\/save', 'PUT', (r, [, , id], b) => {
      one(r, id)!.saved = Boolean(b.on)
      return ok(null)
    }),
    on('posts\\/([^/]+)\\/hide', 'PUT', (r, [, , id], b) => {
      const who = r.share.posts.find((p) => p.id === id)!.who!.id
      if (b.on) r.share.hidden.add(who)
      else r.share.hidden.delete(who)
      return ok(null)
    }),
    on('posts\\/([^/]+)\\/comments', 'POST', (r, [, , id], b) => {
      const p = one(r, id)!
      const text = String(b.text)
      if (/\[전화번호\]/.test(text)) return no('CMU0012')
      p.thread.push({
        id: String(b.id),
        parent: (b.parent as string) ?? null,
        who: r.people.me,
        writer: p.mine,
        text,
        hearts: 0,
        liked: false,
        gone: false,
        at: nowDate().toISOString(),
      })
      return full(p, { help: false })
    }),
    on('posts\\/([^/]+)\\/comments\\/([^/]+)', 'DELETE', (r, [, , id, cid]) => {
      const p = one(r, id)!
      p.thread = p.thread.filter((c) => c.id !== cid)
      return full(p)
    }),
    on('posts\\/([^/]+)\\/comments\\/([^/]+)\\/like', 'PUT', (r, [, , id, cid], b) => {
      const c = one(r, id)!.thread.find((x) => x.id === cid)!
      if (c.liked !== b.on) c.hearts += b.on ? 1 : -1
      c.liked = Boolean(b.on)
      return full(one(r, id))
    }),
    on('notices\\/([^/]+)', 'GET', (r, [, , id]) => {
      const n = r.share.notices.find((x) => x.id === id)
      return n ? ok(n) : no('CMU0018')
    }),
    on('messages\\/([^/]+)\\/ask', 'POST', () => (how.includes('askedtwice') ? no('CMU0020') : ok(null))),
    on('messages\\/([^/]+)\\/ask\\/decline', 'POST', (r, [, , id]) => {
      r.view.asks = r.view.asks.filter((a) => a.message_id !== id)
      return ok(null)
    }),
  ]
}
