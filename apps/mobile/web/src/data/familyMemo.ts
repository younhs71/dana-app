import type { ApiRequest } from '../api/client'
import type { Call } from './community/api'

/**
 * 환자 방의 가족 메모(명세 v4.160 FM1~FM3). 폰 DB에 두지 않고 화면이 열릴 때마다 서버에서 받는다.
 * 대화 가운데 줄도 news의 lines로 앱이 그린다 — 대화 표에 적으면 아이 폰 사본에 제목이 내려간다.
 */
let api: Call | null = null
export const setFamilyMemoApi = (call: Call | null) => {
  api = call
}

export type MemoTopic = 'visit' | 'food' | 'side' | 'life' | 'etc'
/** 칩에 적는 말과 카드에 적는 말 */
export const MEMO_TOPICS: { id: MemoTopic; short: string; long?: string }[] = [
  { id: 'visit', short: '병원', long: '병원에서 들은 말' },
  { id: 'food', short: '먹는 것' },
  { id: 'side', short: '부작용' },
  { id: 'life', short: '생활' },
  { id: 'etc', short: '그 밖' },
]
export const memoTopic = (id: MemoTopic) => {
  const t = MEMO_TOPICS.find((x) => x.id === id)
  return t?.long ?? t?.short ?? ''
}
export const MEMO_TITLE_MAX = 40
export const MEMO_BODY_MAX = 1000
export const MEMO_COMMENT_MAX = 500

export type MemoCard = {
  id: string
  topic: MemoTopic
  title: string
  excerpt: string
  writer: string
  mine: boolean
  comments: number
  edited: boolean
  at: string
}
export type MemoComment = {
  id: string
  parent: string | null
  /** 지운 댓글이면 null */
  writer: string | null
  mine: boolean
  text: string
  hearts: number
  liked: boolean
  gone: boolean
  at: string
}
export type MemoFull = MemoCard & { body: string; thread: MemoComment[] }
export type MemoLine = { id: string; title: string; writer: string; at: string }
export type MemoNews = { unread: number; lines: MemoLine[] }
export type MemoDraft = { topic: MemoTopic | null; title: string; body: string }

export class MemoError extends Error {}

async function ask<T>(method: ApiRequest['method'], person: string, path = '', body?: unknown): Promise<T> {
  let r
  try {
    if (!api) throw new Error('no api')
    r = await api<T>({ method, path: `/v1/people/${person}/memos${path}`, body })
  } catch {
    throw new MemoError('offline')
  }
  if (r.status >= 200 && r.status < 300) return r.data as T
  throw new MemoError((r.data as { code?: string } | null)?.code ?? `http${r.status}`)
}

const TEXT: Record<string, string> = {
  offline: '연결되면 가족 메모가 보여요',
  FAM0020: '가족과 같이 보기를 켜야 쓸 수 있어요',
  FAM0021: '지워진 메모예요',
}
/** 화면에 적는 한 줄. saving이면 보내다가 생긴 일 */
export function memoErrorText(e: unknown, saving = false): string {
  const code = e instanceof MemoError ? e.message : ''
  if (saving && code === 'offline') return '연결되면 다시 해 주세요'
  return TEXT[code] ?? '잠시 뒤에 다시 해 주세요'
}

export const memoNews = (p: string) => ask<MemoNews>('GET', p, '/news')
export const readMemos = (p: string) => ask<null>('PUT', p, '/read')
export const listMemos = (p: string, topic: MemoTopic | null, skip: number) =>
  ask<{ memos: MemoCard[]; more: boolean }>('GET', p, `?skip=${skip}${topic ? `&topic=${topic}` : ''}`)
export const loadMemo = (p: string, id: string) => ask<MemoFull>('GET', p, `/${id}`)
export const writeMemo = (p: string, id: string, d: MemoDraft) => ask<MemoFull>('POST', p, '', { id, ...d })
export const editMemo = (p: string, id: string, d: MemoDraft) => ask<MemoFull>('PUT', p, `/${id}`, d)
export const removeMemo = (p: string, id: string) => ask<null>('DELETE', p, `/${id}`)
export const addMemoComment = (p: string, id: string, c: { id: string; text: string; parent?: string }) =>
  ask<MemoFull>('POST', p, `/${id}/comments`, c)
export const removeMemoComment = (p: string, id: string, cid: string) =>
  ask<MemoFull>('DELETE', p, `/${id}/comments/${cid}`)
export const likeMemoComment = (p: string, id: string, cid: string, on: boolean) =>
  ask<MemoFull>('PUT', p, `/${id}/comments/${cid}/like`, { on })

/** 쓰다 만 글은 이 폰에만. 사람마다, 옮겨 온 말(from)마다 따로 본다 */
const DRAFT = 'dana.fmDraft'
type Kept = { person: string; from: string | null; draft: MemoDraft }
export function keptMemo(person: string, from: string | null): MemoDraft | null {
  try {
    const k = JSON.parse(localStorage.getItem(DRAFT) ?? 'null') as Kept | null
    return k && k.person === person && k.from === from ? k.draft : null
  } catch {
    return null
  }
}
export function keepMemo(person: string, from: string | null, draft: MemoDraft | null): void {
  try {
    if (draft) localStorage.setItem(DRAFT, JSON.stringify({ person, from, draft } satisfies Kept))
    else localStorage.removeItem(DRAFT)
  } catch {
    // 저장이 안 되면 지금 화면에만
  }
}
