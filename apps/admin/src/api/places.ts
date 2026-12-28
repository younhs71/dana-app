import { call } from './client'

/** N11 '아픈 곳 말'(명세 v4.110): 말 사전 · 병에 이은 말. 고치면 약 이름 사전과 함께 폰으로 간다 */
export type Hold = 'mind' | 'urgent'
export interface PlaceWord {
  code: string
  name: string
  kid_name: string
  doc_words: string[]
  find_words: string[]
  hold_kind: Hold | null
  base_ord: number | null
  fill_ord: number | null
  ord: number
  enabled: boolean
}
export interface PlaceLink {
  id: string
  word_code: string
  condition_id: string | null
  cond_group_id: string | null
  target: string
  ord: number
  rate: number | null
  source_url: string
  source_note: string
  checked_date: string | null
}
export interface PlaceData {
  on: boolean
  words: PlaceWord[]
  links: PlaceLink[]
  conditions: { id: string; name: string }[]
  groups: { id: string; band: 'kid' | 'adult' | 'elder'; name: string }[]
  drugs: { all: number; read: number }
}
export type WordBody = Omit<PlaceWord, 'code' | 'base_ord' | 'fill_ord'>
export type LinkBody = Omit<PlaceLink, 'id' | 'target'>

const send = (method: string, path: string, body?: unknown) =>
  call<PlaceData>(`/places${path}`, {
    init: {
      method,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
  })
const at = (x: string | null) => (x ? `/${encodeURIComponent(x)}` : '')
export const getPlaces = () => call<PlaceData>('/places')
export const saveWord = (code: string | null, b: WordBody) => send(code ? 'PUT' : 'POST', `/words${at(code)}`, b)
export const saveLink = (id: string | null, b: LinkBody) => send(id ? 'PUT' : 'POST', `/links${at(id)}`, b)
export type LinkImport = { rows: number; added: number; skipped: number }
export const importLinks = (csv: string, dry_run: boolean) =>
  send('POST', '/links/import', { csv, dry_run }) as Promise<PlaceData & { result: LinkImport }>
export const dropLink = (id: string) => send('DELETE', `/links${at(id)}`)
