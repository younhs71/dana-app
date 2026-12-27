import type { ApiRequest, ApiResponse } from '../../api/client'

/**
 * 같은 병 모임의 서버 부르기(APP-CMN-COM-1, 명세 v4.109). 대화와 글은 폰에 저장하지 않으므로 화면이 열릴 때마다 받는다.
 * 병 이름은 여기로 보내지 않는다 — 모임과 병을 견주는 일은 groupPick.ts가 폰에서 한다.
 */
export type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>
let api: Call | null = null
export const setCommunityApi = (call: Call | null) => {
  api = call
}

/** 서버가 거절한 까닭. code 'offline'은 연결이 없음 */
export class CmError extends Error {
  constructor(
    readonly code: string,
    readonly detail: { date?: string | null; need?: string } = {},
  ) {
    super(code)
  }
}

async function ask<T>(method: ApiRequest['method'], path: string, body?: unknown): Promise<T> {
  let r: ApiResponse<T>
  try {
    if (!api) throw new Error('no api')
    r = await api<T>({ method, path: `/v1/community${path}`, body })
  } catch {
    throw new CmError('offline')
  }
  if (r.status >= 200 && r.status < 300) return r.data as T
  const d = (r.data ?? {}) as { code?: string; date?: string | null; need?: string }
  throw new CmError(d.code ?? `http${r.status}`, d)
}
export const cmGet = <T>(path: string) => ask<T>('GET', path)
export const cmPost = <T = null>(path: string, body?: unknown) => ask<T>('POST', path, body)
export const cmPut = <T = null>(path: string, body?: unknown) => ask<T>('PUT', path, body)
export const cmDelete = <T = null>(path: string) => ask<T>('DELETE', path)

const TEXT: Record<string, string> = {
  offline: '연결되면 모임이 보여요',
  CMU0001: '지금은 모임을 볼 수 없어요',
  CMU0002: '가입하면 들어올 수 있어요',
  CMU0003: '어른만 들어올 수 있어요',
  CMU0005: '환자끼리 이야기하는 모임이에요',
  CMU0006: '모임에 들어온 뒤에 볼 수 있어요',
  CMU0007: '지금은 글쓰기가 멈췄어요',
  CMU0009: '이미 쓰는 이름이에요. 다른 이름을 적어 주세요',
  CMU0010: '쓸 수 없는 이름이에요. 다른 이름을 적어 주세요',
  CMU0012: '모임 약속에 맞지 않는 말이 있어 보낼 수 없어요',
  CMU0013: '조금 천천히 보내 주세요',
  CMU0014: '아직은 읽기만 할 수 있어요',
  CMU0015: '고칠 수 있는 시간이 지났어요',
  CMU0016: '이미 전했어요',
  CMU0017: '지금은 추천할 수 없어요',
  CMU0018: '지워진 이야기예요',
  CMU0019: '운영팀이 대화방을 잠깐 멈췄어요',
  CMU0020: '이미 요청했어요',
  CMU0021: '문구가 바뀌었어요. 다시 읽고 동의해 주세요',
  CMU0022: '대화방 자리를 기다리고 있어요',
  CMU0023: '보호자와 이어져 있어야 들어올 수 있어요',
}

/** '12월 30일' */
export function monthDay(iso: string): string {
  const [, m, d] = iso.slice(0, 10).split('-').map(Number)
  return `${m}월 ${d}일`
}

/** 화면에 적는 한 줄(명세 '오류 글'). 자세한 까닭은 적지 않는다 */
export function errorText(e: unknown): string {
  if (!(e instanceof CmError)) return '잠시 뒤에 다시 해 주세요'
  const { date } = e.detail
  if (e.code === 'CMU0004' && date) return `${monthDay(date)}부터 들어올 수 있어요`
  if (e.code === 'CMU0008') return date ? `${monthDay(date)}부터 다시 들어올 수 있어요` : '이 모임에는 들어올 수 없어요'
  if (e.code === 'CMU0011' && date) return `이름은 ${monthDay(date)}부터 바꿀 수 있어요`
  return TEXT[e.code] ?? '잠시 뒤에 다시 해 주세요'
}
