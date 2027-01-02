import { nowDate } from '../app/clock'
import type { ApiRequest, ApiResponse } from '../api/client'
import type { Call } from './community/api'
import type { MemoComment, MemoFull, MemoTopic } from './familyMemo'

/** 캡처(?demo)와 시험에 쓰는 가족 메모 서버. 서버와 같은 모양으로 답하고 메모리에만 둔다 */
type Saved = Omit<MemoFull, 'mine' | 'comments' | 'excerpt' | 'thread'> & {
  person: string
  thread: (Omit<MemoComment, 'mine' | 'hearts' | 'liked'> & { likes: string[] })[]
}
export type MemoDemo = Call & {
  memos: Saved[]
  calls: ApiRequest[]
  /** 이 사람이 읽은 때 */
  read: Record<string, number>
  /** 다음부터 이 답으로(null이면 그대로) */
  fail: { status: number; code: string } | 'offline' | null
  /** 와이어프레임 B4 v4.139 FM1 · FM3과 같은 글 */
  seed: (person: string, mom: string, dad: string) => void
}
const PAGE = 20
const ago = (hours: number) => new Date(nowDate().getTime() - hours * 3_600_000).toISOString()

/** me: 지금 이 폰의 사람 */
export function familyMemoDemo(me: () => string): MemoDemo {
  const reply = (status: number, data: unknown = null) => ({ status, data })
  const gone = reply(404, { code: 'FAM0021' })
  const card = (m: Saved) => ({
    id: m.id,
    topic: m.topic,
    title: m.title,
    excerpt: m.body.replace(/\s+/g, ' ').slice(0, 80),
    writer: m.writer,
    mine: m.writer === me(),
    comments: m.thread.filter((c) => !c.gone).length,
    edited: m.edited,
    at: m.at,
  })
  const full = (m: Saved): MemoFull => ({
    ...card(m),
    body: m.body,
    thread: m.thread.map(({ likes, ...c }) => ({
      ...c,
      mine: c.writer === me(),
      hearts: likes.length,
      liked: likes.includes(me()),
    })),
  })
  const answer = (req: ApiRequest) => {
    const [path, query = ''] = req.path.split('?')
    const [, person, a, , cid, like] =
      /^\/v1\/people\/([^/]+)\/memos(?:\/([^/]+))?(\/comments(?:\/([^/]+)(\/like)?)?)?$/.exec(path)!.map((x) => x ?? '')
    const body = (req.body ?? {}) as Record<string, string> & { on?: boolean }
    const mine = demo.memos.filter((m) => m.person === person).sort((x, y) => y.at.localeCompare(x.at))
    const key = `${person}:${me()}`
    if (a === 'news')
      return reply(200, {
        unread: mine.filter((m) => m.writer !== me() && Date.parse(m.at) > (demo.read[key] ?? 0)).length,
        lines: mine.map(({ id, title, writer, at }) => ({ id, title, writer, at })),
      })
    if (a === 'read') {
      demo.read[key] = nowDate().getTime()
      return reply(204)
    }
    if (!a && req.method === 'GET') {
      const q = new URLSearchParams(query)
      const skip = Number(q.get('skip') ?? 0)
      const some = mine.filter((m) => !q.get('topic') || m.topic === q.get('topic'))
      return reply(200, { memos: some.slice(skip, skip + PAGE).map(card), more: some.length > skip + PAGE })
    }
    if (!a) {
      const m: Saved = {
        person,
        id: body.id,
        topic: body.topic as MemoTopic,
        title: body.title.trim(),
        body: body.body.trim(),
        writer: me(),
        edited: false,
        at: nowDate().toISOString(),
        thread: [],
      }
      demo.memos.push(m)
      return reply(200, full(m))
    }
    const m = mine.find((x) => x.id === a)
    if (!m) return gone
    if (path.includes('/comments')) {
      const c = m.thread.find((x) => x.id === cid)
      if (!cid)
        m.thread.push({
          id: body.id,
          parent: body.parent ?? null,
          writer: me(),
          text: body.text.trim(),
          likes: [],
          gone: false,
          at: nowDate().toISOString(),
        })
      else if (!c) return gone
      else if (like) c.likes = [...c.likes.filter((x) => x !== me()), ...(body.on ? [me()] : [])]
      else if (m.thread.some((x) => x.parent === cid)) Object.assign(c, { gone: true, writer: null, text: '' })
      else m.thread = m.thread.filter((x) => x !== c)
      return reply(200, full(m))
    }
    if (req.method === 'DELETE') {
      demo.memos = demo.memos.filter((x) => x !== m)
      return reply(204)
    }
    if (req.method === 'PUT')
      Object.assign(m, { topic: body.topic, title: body.title.trim(), body: body.body.trim(), edited: true })
    return reply(200, full(m))
  }
  const call = async (req: ApiRequest): Promise<ApiResponse<never>> => {
    demo.calls.push(req)
    if (demo.fail === 'offline') throw new Error('offline')
    if (demo.fail) return reply(demo.fail.status, { code: demo.fail.code }) as ApiResponse<never>
    return answer(req) as ApiResponse<never>
  }
  const demo: MemoDemo = Object.assign(call as Call, {
    memos: [],
    calls: [],
    read: {},
    fail: null,
    seed: (person: string, mom: string, dad: string) => {
      const say = (writer: string, text: string, hours: number, likes: string[] = []) => ({
        id: crypto.randomUUID(),
        parent: null,
        writer,
        text,
        likes,
        gone: false,
        at: ago(hours),
      })
      const memo = (
        id: string,
        topic: MemoTopic,
        writer: string,
        hours: number,
        title: string,
        body: string,
        thread: Saved['thread'],
      ): Saved => ({ person, id, topic, writer, title, body, edited: false, at: ago(hours), thread })
      demo.memos = [
        memo(
          'm1',
          'visit',
          mom,
          2,
          '다음 검사 전에 지킬 것',
          '전날 저녁 8시부터 아무것도 먹지 않기.\n아침 약은 검사가 끝난 뒤에 먹으라고 하셨어요.',
          [say(dad, '물은 마셔도 되는지 전화로 물어볼게요', 1.5, [mom]), say(person, '알람 맞춰 둘게', 1)],
        ),
        memo('m2', 'food', dad, 48, '입맛 없을 때 잘 먹은 것', '따뜻한 죽보다 시원한 국수를 잘 먹었어요', [
          say(mom, '이번 주말에 또 해 볼게요', 40),
        ]),
        memo('m3', 'side', person, 144, '속이 울렁거릴 때', '먹고 나서 바로 눕지 않고 앉아 있으니 덜했어요', [
          say(mom, '베개를 높여 줄게', 143),
          say(dad, '병원에도 물어보자', 142),
          say(person, '응 고마워', 141),
        ]),
      ]
    },
  })
  return demo
}
