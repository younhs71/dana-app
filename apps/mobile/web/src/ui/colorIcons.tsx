/**
 * 색 아이콘 42개(B4 v4.122 · 디자인퍼블리싱가이드 v2.1 4-13). 화면은 키 이름으로만 부른다.
 * 색: 약 주황 · 증상 청록 · 진료와 기록 파랑 · 가족 피치 · 도구 갈회색.
 * 한 색으로 두는 곳(글자 버튼 속 · 먹색/빨강 면 · 18px 이하)은 ui/icons.tsx · kit의 선 아이콘을 쓴다.
 * 크기는 dana-b4.css(.cic …)가 정한다. 뜻은 옆의 글이나 버튼 이름이 말하므로 읽지 않는다.
 */
const FILES = import.meta.glob('../assets/icons/*.webp', { eager: true, import: 'default' }) as Record<string, string>

export const COLOR_ICONS = [
  ...['plus', 'pill', 'bell', 'clock'],
  ...['pin', 'drop', 'sick'],
  ...['calendar', 'clipboard', 'doc', 'chart', 'call'],
  ...['home', 'chat', 'person', 'family', 'personAdd', 'child', 'elder', 'heart', 'note'],
  ...['more', 'gear', 'camera', 'image', 'video', 'pencil', 'lock', 'cloud', 'phone', 'link', 'qr', 'keypad'],
  ...['share', 'monitor', 'mega', 'help', 'info', 'search', 'music', 'reply', 'spark'],
] as const

export type ColorIconName =
  | ('plus' | 'pill' | 'bell' | 'clock' | 'pin' | 'drop' | 'sick')
  | ('calendar' | 'clipboard' | 'doc' | 'chart' | 'call')
  | ('home' | 'chat' | 'person' | 'family' | 'personAdd' | 'child' | 'elder' | 'heart' | 'note')
  | ('more' | 'gear' | 'camera' | 'image' | 'video' | 'pencil' | 'lock' | 'cloud' | 'phone' | 'link' | 'qr' | 'keypad')
  | ('share' | 'monitor' | 'mega' | 'help' | 'info' | 'search' | 'music' | 'reply' | 'spark')

export const colorIconUrl = (name: ColorIconName) => FILES[`../assets/icons/${name}.webp`]

/** className: 자리별 크기(cic-28 …) 또는 기존 부품 이름(pen) */
export function CIcon(props: { name: ColorIconName; className?: string }) {
  return (
    <img
      className={props.className ? `cic ${props.className}` : 'cic'}
      data-icon={props.name}
      src={colorIconUrl(props.name)}
      alt=""
      aria-hidden
      draggable={false}
    />
  )
}
