import type { ApiRequest, ApiResponse } from '../api/client'
import { failOf, NeedNetwork } from './people'

/**
 * 새 폰으로 옮기기(B2 · X7t 예전 폰, O03a 새 폰 — 아키텍처 v4.1 3.2 · /v1/transfers).
 * QR 내용과 6자리 번호는 화면 메모리에만 둔다. 24시간 · 한 번, 번호 5번 틀리면 10분 잠금.
 */
export interface TransferTicket {
  transfer_id: string
  qr: string
  code: string
  expires_at: string
}

export interface Transfers {
  /** X7t 새 번호 받기(앞 번호는 바로 못 씀) */
  create(): Promise<TransferTicket>
  /** O03a 옮겨오기: QR 내용 또는 번호 */
  claim(input: { qr?: string; code?: string }): Promise<{ person_id: string; role: string }>
}

type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>

export const TRANSFER_ERRORS: Record<string, string> = {
  DEV0004: '번호가 맞지 않거나 지났어요. 예전 폰에서 새 번호를 받아 주세요',
  DEV0005: '번호를 너무 많이 틀렸어요. 10분 뒤에 다시 해 주세요',
  FAM0002: '이 폰은 이미 다나를 쓰고 있어요',
}

export class TransferError extends Error {}

export function serverTransfers(call: Call): Transfers {
  return {
    async create() {
      const r = await call<TransferTicket>({ method: 'POST', path: '/v1/transfers', body: {} }).catch(() => null)
      if (!r || r.status !== 201 || !r.data) throw failOf(r)
      return r.data
    },
    async claim(input) {
      const r = await call<{ person_id: string; role: string; code?: string }>({
        method: 'POST',
        path: '/v1/transfers/claim',
        body: input,
      }).catch(() => null)
      if (!r || r.status >= 500) throw failOf(r)
      if (r.status !== 200 || !r.data?.person_id)
        throw new TransferError(TRANSFER_ERRORS[r.data?.code ?? ''] ?? '옮겨 오지 못했어요. 다시 눌러 주세요')
      return r.data
    },
  }
}

/** 브라우저(서버 없음) */
export const offlineTransfers: Transfers = {
  create: () => Promise.reject(new NeedNetwork('서버 없음')),
  claim: () => Promise.reject(new NeedNetwork('서버 없음')),
}

/** 화면 캡처 · 시험용(?demo): 고정 번호(서버에 아무것도 만들지 않음) */
export const demoTransfers: Transfers = {
  create: async () => ({
    transfer_id: 'demo',
    qr: 'dana-transfer:demo',
    code: '731204',
    expires_at: '2026-12-08T00:30:00Z',
  }),
  claim: () => Promise.reject(new TransferError('번호가 맞지 않거나 지났어요. 예전 폰에서 새 번호를 받아 주세요')),
}
