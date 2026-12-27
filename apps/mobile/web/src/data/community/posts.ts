import { cmDelete, cmGet, cmPost, cmPut } from './api'
import type { CmRole } from './groups'
import type { RoomPerson } from './room'

/** 경험 나눔(서버 dana/routers/community_posts.py와 같은 모양). 글은 폰에 저장하지 않는다. 쓰다 만 글만 이 폰에 둔다 */
export const TOPICS = [
  { id: 'med', short: '약 먹는 법과 시간', name: '약 먹는 법과 시간' },
  { id: 'side', short: '부작용', name: '부작용을 겪은 이야기' },
  { id: 'visit', short: '검사와 진료', name: '검사와 진료 준비' },
  { id: 'life', short: '먹는 것과 생활', name: '먹는 것과 생활' },
  { id: 'work', short: '학교와 직장', name: '학교와 직장' },
  { id: 'care', short: '돌보는 사람', name: '돌보는 사람 이야기' },
  { id: 'money', short: '비용과 제도', name: '비용과 제도' },
  { id: 'mind', short: '마음', name: '마음' },
] as const
export type Topic = (typeof TOPICS)[number]['id']
export const topicName = (id: Topic) => TOPICS.find((t) => t.id === id)?.name ?? ''

/** 네 칸. 마지막은 안 써도 된다 */
export const CELLS = [
  { id: 'situation', label: '어떤 상황이었나요?', hint: '예: 약을 하루 세 번 먹는데 점심 약을 자주 놓쳤어요' },
  { id: 'tried', label: '무엇을 해 봤나요?', hint: '해 본 것을 적어 주세요' },
  { id: 'outcome', label: '어떻게 됐나요?', hint: '잘 된 것도, 안 된 것도 도움이 돼요' },
  { id: 'again', label: '다시 한다면?', hint: '안 써도 돼요' },
] as const
export type Cell = (typeof CELLS)[number]['id']
export const TITLE_MAX = 40
export const CELL_MAX = 1000
export const COMMENT_MAX = 500

export type Mark = 'helped' | 'tried'
export type PostLine = {
  id: string
  topic: Topic
  board: string
  role: CmRole
  age: number | null
  /** 쓴 사람이 '보여요'로 켠 것만 */
  condition: string
  stage: string
  audience: 'all' | 'patient'
  title: string
  excerpt: string
  counts: Record<Mark, number>
  marks: Mark[]
  comments: number
  saved: boolean
  picked: boolean
  mine: boolean
  at: string
}
export type Comment = {
  id: string
  parent: string | null
  who: RoomPerson | null
  /** 글쓴이가 단 댓글 */
  writer: boolean
  text: string
  hearts: number
  liked: boolean
  gone: boolean
  at: string
}
export type PostFull = PostLine &
  Record<Cell, string> & {
    who: RoomPerson | null
    thread: Comment[]
    can_write: boolean
    /** 접는 신고 수. 비면 신고할 수 없다(내보내진 사람) */
    report_fold: number | null
    band: 'adult' | 'teen'
    /** 쓴 사람에게만: 도움받을 곳 */
    help?: boolean
  }
export type PostPage = {
  posts: PostLine[]
  more: boolean
  board?: string
  can_write?: boolean
  /** 새로 온 사람이 글을 쓸 수 있을 때까지의 날. 0이면 쓸 수 있다 */
  write_days?: number
  role?: CmRole
  band?: 'adult' | 'teen'
  notice?: NoticeLine | null
  digest?: { id: string; title: string; posts: number; at: string } | null
}
export type NoticeLine = { id: string; title: string }
export type Notice = {
  id: string
  place: 'room' | 'share' | 'digest' | 'guide' | 'rule'
  topic: Topic | null
  title: string
  body: string
  source: string | null
  checked: string | null
  link: string | null
  at: string
  posts: number
  items: { id: string; title: string; body: string; posts: number }[]
  guide: { id: string; source: string } | null
}
export type Draft = Record<Cell, string> & { title: string; topic: Topic | null; audience: 'all' | 'patient' }

const at = (gid: string, rest = '') => `/groups/${gid}/posts${rest}`
export type Shelf = { topic?: Topic | null; item?: string; skip?: number }
export const loadPosts = (gid: string, { topic, item, skip = 0 }: Shelf) => {
  const q = new URLSearchParams()
  if (topic) q.set('topic', topic)
  if (item) q.set('item', item)
  if (skip) q.set('skip', String(skip))
  return cmGet<PostPage>(at(gid, q.size ? `?${q}` : ''))
}
export const searchPosts = (gid: string, word: string) => cmPost<PostPage>(at(gid, '/search'), { word })
export const savedPosts = (gid: string) => cmGet<PostPage>(at(gid, '/saved'))
export const loadPost = (gid: string, id: string) => cmGet<PostFull>(at(gid, `/${id}`))
/** 같은 id로 다시 보내도 글은 하나 */
export const writePost = (gid: string, id: string, d: Draft, fromMessage: string | null) =>
  cmPost<PostFull>(at(gid), { id, ...d, ...(fromMessage ? { from_message: fromMessage } : {}) })
export const editPost = (gid: string, id: string, d: Draft) => cmPut<PostFull>(at(gid, `/${id}`), d)
export const removePost = (gid: string, id: string) => cmDelete(at(gid, `/${id}`))
export const markPost = (gid: string, id: string, code: Mark, on: boolean) =>
  cmPut<PostFull>(at(gid, `/${id}/marks/${code}`), { on })
export const savePost = (gid: string, id: string, on: boolean) => cmPut(at(gid, `/${id}/save`), { on })
export const hideWriter = (gid: string, id: string, on: boolean) => cmPut(at(gid, `/${id}/hide`), { on })
export const addComment = (gid: string, id: string, c: { id: string; text: string; parent?: string }) =>
  cmPost<PostFull>(at(gid, `/${id}/comments`), c)
export const removeComment = (gid: string, id: string, cid: string) =>
  cmDelete<PostFull>(at(gid, `/${id}/comments/${cid}`))
export const likeComment = (gid: string, id: string, cid: string, on: boolean) =>
  cmPut<PostFull>(at(gid, `/${id}/comments/${cid}/like`), { on })
export const loadNotice = (gid: string, id: string) => cmGet<Notice>(`/groups/${gid}/notices/${id}`)

/** 병원 이름처럼 보이는 낱말. 막지 않고 한 번 묻기만 한다(CM12w) */
const HOSPITAL = /([가-힣A-Za-z0-9]{2,})(병원|의원|의료원|클리닉)/g
const PLAIN = /(대학|종합|동네|전문|요양|한방|개인|지역|근처|다니는|다른|우리|국립|시립|국회|구|시)$/
export const namesHospital = (text: string) => [...text.matchAll(HOSPITAL)].some(([, head]) => !PLAIN.test(head))

/** 쓰다 만 글. 이 폰에만 두고, 올리면 지운다. 대화에서 옮기는 글은 그 말을 다시 골랐을 때만 이어진다 */
const DRAFT = 'dana.cmDraft'
type Kept = { from: string | null; draft: Draft }
export const EMPTY: Draft = {
  title: '',
  situation: '',
  tried: '',
  outcome: '',
  again: '',
  topic: null,
  audience: 'all',
}
export function keptDraft(from: string | null): Draft | null {
  try {
    const kept = JSON.parse(localStorage.getItem(DRAFT) ?? 'null') as Kept | null
    return kept && kept.from === from ? { ...EMPTY, ...kept.draft } : null
  } catch {
    return null
  }
}
export function keepDraft(from: string | null, draft: Draft | null): void {
  try {
    if (draft) localStorage.setItem(DRAFT, JSON.stringify({ from, draft } satisfies Kept))
    else localStorage.removeItem(DRAFT)
  } catch {
    // 저장이 안 되면 지금 화면에만
  }
}
