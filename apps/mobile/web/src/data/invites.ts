import type { ApiRequest, ApiResponse } from '../api/client'
import { failOf, NeedNetwork } from './people'

/** 초대(FR-SHR-008): 역할을 담은 링크(7일·1회)와 6자리 코드(10분). 토큰·코드는 화면 메모리에만 */
export interface Invite {
  invite_id: string
  link_token: string
  code: string
  link_expires_at: string
  code_expires_at: string
}

export interface Invites {
  create(personId: string, role: 'guardian_phone' | 'patient_phone', permission?: 'manage' | 'view'): Promise<Invite>
  accept(input: {
    code?: string
    link_token?: string
    me?: { display_name: string }
  }): Promise<{ person_id: string; role: string; guardian_name?: string }>
}

type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>

export const INVITE_ERRORS: Record<string, string> = {
  FAM0002: '이 폰은 이미 다나를 쓰고 있어요. 아이 · 환자 폰 초대는 그 사람 폰에서 열어 주세요',
  FAM0003: '없거나 이미 쓴 초대예요',
  FAM0004: '초대 기한이 지났어요. 새 코드를 받아 주세요',
  FAM0005: '코드를 너무 많이 틀렸어요. 10분 뒤에 다시 해 주세요',
  FAM0006: '부르는 이름을 적어 주세요',
}

export class InviteError extends Error {}

export function serverInvites(call: Call): Invites {
  return {
    async create(personId, role, permission) {
      const r = await call<Invite>({
        method: 'POST',
        path: '/v1/invites',
        body: { person_id: personId, role, permission },
      }).catch(() => null)
      if (!r || r.status !== 201 || !r.data) throw failOf(r)
      return r.data
    },
    async accept(input) {
      const r = await call<{ person_id: string; role: string; code?: string; guardian_name?: string }>({
        method: 'POST',
        path: '/v1/invites/accept',
        body: input,
      }).catch(() => null)
      if (!r || r.status >= 500) throw failOf(r)
      if (r.status !== 200 || !r.data?.person_id)
        throw new InviteError(INVITE_ERRORS[r.data?.code ?? ''] ?? '연결하지 못했어요')
      return r.data
    },
  }
}

/** 브라우저(서버 없음): 초대는 서버가 있어야 해서 늘 '인터넷' 안내 */
export const offlineInvites: Invites = {
  create: () => Promise.reject(new NeedNetwork('서버 없음')),
  accept: () => Promise.reject(new NeedNetwork('서버 없음')),
}

/** 초대 링크(앱 링크). 받은 폰에서 열면 OGL/K1 */
export function inviteUrl(token: string): string {
  return `https://dana.yoonmaru.com/i/${encodeURIComponent(token)}`
}
