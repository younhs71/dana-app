import type { ApiRequest, ApiResponse } from '../api/client'

/**
 * FR-PLT-006 처리방침 · 약관: 서버 문서(GET /v1/docs/{kind})를 받아 폰에 두고, 연결이 없으면 마지막 판을 보인다.
 * 브라우저(개발)는 서버가 없어 안내 한 장.
 */
export type DocKind = 'privacy' | 'terms'
export interface LegalDoc {
  kind: DocKind
  title: string
  version: string
  effective: string
  body: string
}
type Call = <T>(req: ApiRequest) => Promise<ApiResponse<T>>

let call: Call | null = null
export function setDocsApi(c: Call | null) {
  call = c
}

const KEY = (k: DocKind) => `dana.docs.${k}`
export const DOC_TITLE: Record<DocKind, string> = { privacy: '개인정보 처리방침', terms: '이용약관' }

function cached(kind: DocKind): LegalDoc | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY(kind)) ?? 'null') as LegalDoc | null
    return v && typeof v.body === 'string' ? v : null
  } catch {
    return null
  }
}

/** 받은 판(새 것) · 연결이 없으면 마지막 판 · 그것도 없으면 null. offline: 마지막 판을 보이는 중인지 */
export async function loadDoc(kind: DocKind): Promise<{ doc: LegalDoc | null; offline: boolean }> {
  if (!call)
    return {
      doc: {
        kind,
        title: DOC_TITLE[kind],
        version: '개발',
        effective: '',
        body: '앱에서는 서버에 둔 문서를 받아 보여 줘요. 연결이 없으면 마지막으로 받은 판을 보여 줘요.',
      },
      offline: false,
    }
  const r = await call<LegalDoc>({ method: 'GET', path: `/v1/docs/${kind}` }).catch(() => null)
  if (r?.status === 200 && r.data?.body) {
    try {
      localStorage.setItem(KEY(kind), JSON.stringify(r.data))
    } catch {
      // 저장이 안 되면 이번에만
    }
    return { doc: r.data, offline: false }
  }
  return { doc: cached(kind), offline: true }
}
