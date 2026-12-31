/** C7 대화 목록의 줄(방) 순서 · 숨기기 — 목록과 아래 탭 '대화' 배지가 같은 줄을 센다 */
export const FAMILY = 'family'
/** C8 우리 가족 방: MVP 목록에서 숨김(희성님 12/19 결정, 설계 v4.0 1.2) */
export const SHOW_FAMILY = false
export const NEWS = 'news'
/** C13 오류 접수(스위치 report_room이 켜진 사람만) */
export const REPORT = 'report'
const ROOM_KEY = 'dana.rooms'
export type RoomPrefs = { order: string[]; hidden: string[] }

/** C7 편집: 방 순서·숨기기(이 폰의 보기 설정이라 폰에만 둔다) */
export function readRoomPrefs(): RoomPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(ROOM_KEY) ?? '') as RoomPrefs
    return { order: v.order ?? [], hidden: v.hidden ?? [] }
  } catch {
    return { order: [], hidden: [] }
  }
}

export function writeRoomPrefs(v: RoomPrefs) {
  try {
    localStorage.setItem(ROOM_KEY, JSON.stringify(v))
  } catch {
    // 저장이 안 되는 환경이면 이번 화면에서만
  }
}

/** 목록에 있는 줄(숨긴 것 포함), 정한 순서대로 */
export function listedRooms(persons: string[], news: boolean, prefs: RoomPrefs, report = false): string[] {
  const ids = [...persons, ...(SHOW_FAMILY ? [FAMILY] : []), ...(news ? [NEWS] : []), ...(report ? [REPORT] : [])]
  const rank = (id: string) => {
    const i = prefs.order.indexOf(id)
    return i >= 0 ? i : prefs.order.length + ids.indexOf(id)
  }
  return [...ids].sort((a, b) => rank(a) - rank(b))
}
