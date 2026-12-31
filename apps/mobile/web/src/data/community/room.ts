import { useCallback, useEffect, useRef, useState } from 'react'
import { nowDate } from '../../app/clock'
import { newId } from '../store'
import { CmError, cmDelete, cmGet, cmPatch, cmPost, cmPut } from './api'
import type { AvatarValue } from '../../ui/community/Avatar'
import type { ReactionId } from '../../ui/community/talk'
import type { CmRole, GroupKind, LivedCode, ShownKey } from './groups'

/** 모임 대화(서버 dana/routers/community_talk.py와 같은 모양). 말은 폰에 저장하지 않는다 — 화면을 닫으면 사라진다 */
export type RoomPerson = {
  id: string
  nickname: string
  avatar: AvatarValue | null
  role: CmRole
  age: number | null
  intro: string
  me: boolean
  hidden?: boolean
  /** 탈퇴했지만 쓴 말과 글이 남은 사람 */
  left?: boolean
  shown?: Partial<Record<ShownKey, string>>
}
export type RoomMessage = {
  id: string
  seq: number
  /** 소개 번호. 없으면 운영팀 */
  who: string | null
  kind: 'text' | 'sticker' | 'system' | 'operator' | 'lived'
  /** system이면 join · rename */
  text: string
  sticker_id: string | null
  reply: null | { id: string | null; nickname: string; text: string; gone: boolean }
  reactions: Partial<Record<ReactionId, number>>
  mine: ReactionId | null
  saved: boolean
  at: string
  edited: boolean
  gone: boolean
  folded: boolean
  /** 아래에 '의사 · 약사와 상의해요' 한 줄 */
  care: boolean
  /** 쓴 사람에게만: 도움받을 곳 */
  help: boolean
  lived: LivedCode | null
  question_id: string | null
}
type Page = { messages: RoomMessage[]; people: Record<string, RoomPerson>; more?: boolean }
export type RoomView = {
  group: { id: string; name: string; kind: GroupKind; band: 'adult' | 'teen' }
  members: number
  now: number
  stage: 1 | 2 | 3
  status: 'active' | 'muted'
  read_only: boolean
  /** 운영팀이 닫은 모임: 읽기만 */
  closed: boolean
  agreed: boolean
  notify: boolean
  paused: boolean
  /** 대화방 자리를 기다리는 차례. 앉아 있으면 null */
  place: number | null
  poll_sec: number
  edit_min: number
  show_days: number
  keep_days: number
  kick_votes: number
  /** 이 수만큼 신고되면 접는다 */
  report_fold: number
  since: string
  question: null | { id: string; text: string; answers: number; mine: boolean }
  light: null | { mine: boolean; count: number | null }
  asks: { message_id: string; nickname: string; text: string }[]
  more: boolean
  /** 운영팀 공지 한 줄 · 운영팀이 올린 모임 약속(없으면 앱에 든 약속) */
  notice: { id: string; title: string } | null
  rule: { id: string; title: string } | null
  /** 이 모임에 쓴 내 경험글 수 */
  my_posts: number
  /** 나갈 때 지울 수 있는 말: 최근 leave_days일 동안 내가 쓴 수 */
  my_words: number
  leave_days: number
}
export type SayBody = {
  text?: string
  sticker_id?: string
  reply_to?: string
  question_id?: string
  lived?: LivedCode
}
/** 아직 서버에 닿지 않은 내 말 */
export type Pending = {
  id: string
  body: SayBody
  reply: { nickname: string; text: string } | null
  at: string
  failed: boolean
}

const at = (id: string, rest: string) => `/groups/${id}/${rest}`
export const loadPeople = (id: string) => cmGet<{ now: RoomPerson[]; others: RoomPerson[] }>(at(id, 'people'))
export const loadPerson = (id: string, ref: string) => cmGet<RoomPerson>(at(id, `people/${ref}`))
export const hidePerson = (id: string, ref: string, on: boolean) => cmPut(at(id, `people/${ref}/hide`), { on })
export const loadReacted = (id: string, mid: string) =>
  cmGet<{ counts: Partial<Record<ReactionId, number>>; people: (RoomPerson & { code: ReactionId })[] }>(
    at(id, `messages/${mid}/reactions`),
  )
export const saveMessage = (id: string, mid: string, on: boolean) => cmPut(at(id, `messages/${mid}/save`), { on })
/** '글로 남겨 주세요' 부탁하기 · 받은 부탁 물리기(부탁한 사람에게 알리지 않는다) */
export const askPost = (id: string, mid: string) => cmPost(at(id, `messages/${mid}/ask`))
export const declineAsk = (id: string, mid: string) => cmPost(at(id, `messages/${mid}/ask/decline`))
export const loadSaved = (id: string) => cmGet<Page>(at(id, 'saved'))
export const searchTalk = (id: string, word: string, all: boolean) => cmPost<Page>(at(id, 'search'), { word, all })
export const loadAround = (id: string, mid: string) => cmGet<Page>(at(id, `messages/${mid}/around`))
export const setNotify = (id: string, on: boolean) => cmPut(at(id, 'notify'), { on })
export const setLight = (id: string, on: boolean) => cmPut<NonNullable<RoomView['light']>>(at(id, 'light'), { on })

/** 서버에 닿지 못한 것(다시 보내기)과 서버가 거절한 것(쓰던 글로 돌려줌)을 가른다 */
const unreached = (e: unknown) => !(e instanceof CmError) || e.code === 'offline' || /^http5/.test(e.code)

export type RoomState = {
  room: RoomView | null
  lines: RoomMessage[]
  people: Record<string, RoomPerson>
  pending: Pending[]
  /** 처음 여는 데 실패한 까닭 */
  failed: unknown
  /** 열려 있는데 새 말을 못 받는 중 */
  stale: boolean
  reload: () => Promise<void>
  /** 바뀐 것만 지금 받기 */
  poll: () => Promise<void>
  older: () => Promise<void>
  /** 보낸다. 서버가 거절하면 그 까닭을 던지고, 닿지 못하면 '다시 보내기'로 남긴다 */
  say: (body: SayBody, reply?: Pending['reply']) => Promise<void>
  again: (p: Pending) => Promise<void>
  drop: (p: Pending) => void
  edit: (id: string, text: string) => Promise<void>
  remove: (id: string) => Promise<void>
  react: (id: string, code: ReactionId | null) => Promise<void>
  patch: (next: Partial<RoomView>) => void
}

/** 화면이 켜진 동안 poll_sec마다 바뀐 말만 받는다. 화면을 나가거나 폰을 내려 두면 멈춘다 */
export function useRoom(id: string): RoomState {
  const [room, setRoom] = useState<RoomView | null>(null)
  const [people, setPeople] = useState<Record<string, RoomPerson>>({})
  const [lines, setLines] = useState<RoomMessage[]>([])
  const [pending, setPending] = useState<Pending[]>([])
  const [failed, setFailed] = useState<unknown>(null)
  const [stale, setStale] = useState(false)
  const since = useRef<string | null>(null)
  /** 처음부터 다시 받은 횟수. 그 전에 떠난 답은 버린다 */
  const turn = useRef(0)

  const put = useCallback((page: Page, fresh = false) => {
    setPeople((old) => ({ ...(fresh ? {} : old), ...page.people }))
    setLines((old) => {
      const by = new Map((fresh ? [] : old).map((m) => [m.id, m]))
      for (const m of page.messages) by.set(m.id, m)
      return [...by.values()].sort((a, b) => a.seq - b.seq)
    })
    const came = new Set(page.messages.map((m) => m.id))
    setPending((old) => (old.some((p) => came.has(p.id)) ? old.filter((p) => !came.has(p.id)) : old))
  }, [])

  const get = useCallback(
    async (fresh: boolean) => {
      const mine = fresh ? ++turn.current : turn.current
      const from = fresh ? null : since.current
      const {
        messages,
        people: seen,
        ...view
      } = await cmGet<RoomView & Page>(at(id, 'room') + (from ? `?since=${encodeURIComponent(from)}` : ''))
      if (mine !== turn.current) return
      since.current = view.since
      // 바뀐 것만 받은 답의 more는 언제나 false라 처음 값을 지킨다
      setRoom((old) => ({ ...view, more: from ? (old?.more ?? false) : Boolean(view.more) }))
      put({ messages, people: seen }, !from)
    },
    [id, put],
  )
  const reload = useCallback(async () => {
    try {
      await get(true)
      setFailed(null)
      setStale(false)
    } catch (e) {
      setFailed(e)
    }
  }, [get])
  const poll = useCallback(async () => {
    if (!since.current) return reload()
    try {
      await get(false)
      setStale(false)
    } catch (e) {
      if (unreached(e)) setStale(true)
      else setFailed(e) // 내보내졌거나 모임이 닫힘
    }
  }, [get, reload])
  useEffect(() => void reload(), [reload])

  const every = (room?.poll_sec ?? 0) * 1000
  useEffect(() => {
    if (!every || failed) return
    let live = true
    let timer = 0
    const next = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(async () => {
        if (document.visibilityState !== 'hidden') await poll()
        if (live) next()
      }, every)
    }
    const back = () => {
      if (document.visibilityState === 'hidden') return
      void poll()
      next()
    }
    next()
    document.addEventListener('visibilitychange', back)
    return () => {
      live = false
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', back)
    }
  }, [every, failed, poll])

  const send = async (p: Pending) => {
    try {
      put(await cmPost<Page>(at(id, 'messages'), { id: p.id, ...p.body }))
      setStale(false)
    } catch (e) {
      if (unreached(e)) setPending((old) => old.map((x) => (x.id === p.id ? { ...x, failed: true } : x)))
      else {
        setPending((old) => old.filter((x) => x.id !== p.id))
        throw e
      }
    }
  }
  return {
    room,
    lines,
    people,
    pending,
    failed,
    stale,
    reload,
    poll,
    older: async () => {
      const first = lines[0]
      if (!first) return
      const page = await cmGet<Page>(at(id, `messages?before=${first.seq}`))
      put(page)
      setRoom((r) => r && { ...r, more: Boolean(page.more) })
    },
    say: async (body, reply = null) => {
      const p: Pending = { id: newId(), body, reply, at: nowDate().toISOString(), failed: false }
      setPending((old) => [...old, p])
      await send(p)
    },
    again: async (p) => {
      setPending((old) => old.map((x) => (x.id === p.id ? { ...x, failed: false } : x)))
      await send(p) // 같은 번호로 보내므로 앞의 것이 닿아 있었어도 말은 하나다
    },
    drop: (p) => setPending((old) => old.filter((x) => x.id !== p.id)),
    edit: async (mid, text) => put(await cmPatch<Page>(at(id, `messages/${mid}`), { text })),
    remove: async (mid) => put(await cmDelete<Page>(at(id, `messages/${mid}`))),
    react: async (mid, code) => put(await cmPut<Page>(at(id, `messages/${mid}/reaction`), { code })),
    patch: (next) => setRoom((r) => r && { ...r, ...next }),
  }
}

/** ── ＋ · 웃는 얼굴 칸 ── */
export type Sticker = { id: string; name: string; face?: unknown; image?: string }
export type Tools = { version: string; packs: { id: string; name: string; stickers: Sticker[] }[]; starters: string[] }
let tools: Tools | null = null
/** 받아 둔 판과 같으면 서버가 그림을 다시 보내지 않는다 */
export async function loadTools(): Promise<Tools> {
  const got = await cmGet<Tools & { same: boolean }>(`/stickers?version=${tools?.version ?? ''}`)
  if (!got.same || !tools) tools = got
  return tools
}
export function useTools(): Tools | null {
  const [mine, set] = useState(tools)
  useEffect(() => {
    let live = true
    loadTools().then(
      (t) => live && set(t),
      () => undefined, // 못 받으면 글만 쓴다
    )
    return () => {
      live = false
    }
  }, [])
  return mine
}
