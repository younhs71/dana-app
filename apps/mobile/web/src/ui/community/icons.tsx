/** 모임 화면 선 아이콘(와이어프레임 B4 v4.103 CM 화면). 24 격자 · 단색. 뜻은 옆의 글이나 버튼 이름이 말하므로 읽지 않는다. */
const CM_PATHS = {
  people:
    'M5.8 8a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0-6.4 0M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M14.6 9a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0M16 13.6c2.9.2 5 2.2 5 5',
  search: 'M4.5 11a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0M20 20l-4.2-4.2',
  bookmark: 'M6 4h12v17l-6-4-6 4z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  plus: 'M12 5v14M5 12h14',
  smile: 'M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0M8.5 14.2c1.8 2 5.2 2 7 0M9 9.8h.01M15 9.8h.01',
  send: 'M4 12l16-8-6 16-2.5-6.5z',
  check: 'M5 12.5l4.2 4.2L19 7',
  lock: 'M7 11h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM8 11V8a4 4 0 0 1 8 0v3',
  shield: 'M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6zM9 12l2.2 2.2L15 10.5',
  info: 'M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0M12 11v5M12 8h.01',
  pin: 'M12 21s-6-5.6-6-10.5a6 6 0 0 1 12 0C18 15.4 12 21 12 21zM9.8 10.5a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0',
  book: 'M6 4h11v16H7a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1zM5 17a2 2 0 0 1 2-2h10',
  megaphone: 'M4 10v4h3l7 4V6L7 10zM18 9a4 4 0 0 1 0 6',
  bell: 'M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15zM10 21h4',
  pencil: 'M4 20l1-4L16 5l3 3L8 19z',
  template: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  chat: 'M4 5h16v11H9l-5 4z',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  hide: 'M3 3l18 18M10.6 6.1A9 9 0 0 1 21 12a13 13 0 0 1-2.4 3.2M6.6 6.6A13 13 0 0 0 3 12s3.5 6 9 6a8.6 8.6 0 0 0 4.2-1.1',
  out: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  reply: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 6 6',
  up: 'M12 19V5M6 11l6-6 6 6',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  copy: 'M10 8h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  hug: 'M8.8 8a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0-6.4 0M4 13c2 5 5 7 8 7s6-2 8-7M8 14l4 3 4-3',
  drop: 'M12 4c3 4 6 7 6 10.5a6 6 0 0 1-12 0C6 11 9 8 12 4z',
  leaf: 'M5 19c0-8 5-13 14-14 0 9-5 14-14 14zM5 19l8-8',
  star: 'M12 4l2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.8-5 2.8 1.1-5.5L4 9.7l5.6-.7z',
  photo: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
  file: 'M7 3h7l4 4v14H7zM14 3v4h4',
  fileplus: 'M7 3h7l4 4v14H7zM14 3v4h4M12 10.5v6M9 13.5h6',
  bars: 'M6 20v-6M12 20V4M18 20v-9',
  light:
    'M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4',
  hand: 'M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5M12 4v11M8 11l4 4 4-4',
} as const

export type CmIconName = keyof typeof CM_PATHS

export function CmIcon(props: { name: CmIconName; size?: number }) {
  const size = props.size ?? 20
  return (
    <svg className="cm-ic" data-icon={props.name} width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d={CM_PATHS[props.name]} />
    </svg>
  )
}
