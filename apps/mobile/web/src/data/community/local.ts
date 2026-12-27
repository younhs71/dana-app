/**
 * 모임에서 이 폰에만 두는 것(명세 v4.109 '폰에만 두는 것'): 내 폰에서 보이는 모임 이름 · 자주 쓰는 이모티콘 ·
 * 불빛 줄 숨김. 서버로 보내지 않는다.
 */
const read = <T>(key: string, fallback: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback
  } catch {
    return fallback
  }
}
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // 저장이 안 되면 지금 화면에만
  }
}

const NAMES = 'dana.cmNames'
export const NAME_MAX = 12
export const myRoomName = (id: string): string => read<Record<string, string>>(NAMES, {})[id] ?? ''
/** 비우면 원래 이름으로 */
export function nameRoom(id: string, name: string): void {
  const names = read<Record<string, string>>(NAMES, {})
  if (name) names[id] = name
  else delete names[id]
  write(NAMES, names)
}
/** 목록 · 방 머리에 쓰는 이름 */
export const roomName = (g: { id: string; name: string }) => myRoomName(g.id) || g.name

const NO_LIGHT = 'dana.cmLightOff'
export const lightRowOn = (id: string) => !read<string[]>(NO_LIGHT, []).includes(id)
export function showLightRow(id: string, on: boolean): void {
  const rest = read<string[]>(NO_LIGHT, []).filter((x) => x !== id)
  write(NO_LIGHT, on ? rest : [...rest, id])
}

const USED = 'dana.cmStickers'
const OFTEN = 12
export function countSticker(id: string): void {
  const used = read<Record<string, number>>(USED, {})
  write(USED, { ...used, [id]: (used[id] ?? 0) + 1 })
}
/** 많이 보낸 순서 */
export const oftenStickers = (): string[] =>
  Object.entries(read<Record<string, number>>(USED, {}))
    .sort((a, b) => b[1] - a[1])
    .slice(0, OFTEN)
    .map(([id]) => id)
