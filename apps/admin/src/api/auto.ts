// 오류 신고 자동 처리 질문 · 관리자 웹 앱 알림(설계안 v4.0 6절). 부르는 길은 client.ts의 call 하나.
import { call } from './client'

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export type AutoQuestion = {
  id: string
  ref_no: string | null
  title: string
  detail: string | null
  options: string[]
  recommended: number
  status: 'open' | 'answered'
  answer: number | null
  created_at: string
  answered_at: string | null
}

export const listQuestions = () => call<{ items: AutoQuestion[]; open: number }>('/auto/questions')
export const answerQuestion = (id: string, choice: number) =>
  call<AutoQuestion>(`/auto/questions/${id}/answer`, { init: post({ choice }) })
export const pushKey = () => call<{ public_key: string | null }>('/auto/push-key')
export const subscribePush = (endpoint: string) =>
  call<{ ok: boolean }>('/auto/push-subscribe', { init: post({ endpoint }) })
export const testPush = () => call<{ sent: number }>('/auto/push-test', { init: post({}) })

/** base64url 공개키 → 푸시 구독에 넣는 바이트 */
export function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4))
  const out = new Uint8Array(new ArrayBuffer(s.length))
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}
