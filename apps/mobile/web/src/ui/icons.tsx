/**
 * 화면 글 앞 선 아이콘(워딩 기준 12장, B4 v4.46): 색 그림글자 대신 이 8개만 쓴다. 주황 선 · 글자 높이.
 * 모양을 바꿀 때는 이 파일만 고친다. 뜻은 옆의 글이 말하므로 아이콘은 읽지 않는다(aria-hidden).
 */
export const PATHS = {
  lock: 'M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM8 11V7a4 4 0 0 1 8 0v4',
  cloud: 'M7 18a4.5 4.5 0 0 1-.5-8.97A6 6 0 0 1 18 10.5a3.75 3.75 0 0 1 0 7.5H7z',
  phone:
    'M9.5 2.5h5A2.5 2.5 0 0 1 17 5v14a2.5 2.5 0 0 1-2.5 2.5h-5A2.5 2.5 0 0 1 7 19V5a2.5 2.5 0 0 1 2.5-2.5zM11 18h2',
  family:
    'M6 8a3 3 0 1 0 6 0a3 3 0 1 0-6 0M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M14.5 9a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M16 14.2c2.9.3 5 2.6 5 5.8',
  bell: 'M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 8h-17C3.5 16 6 15 6 9zM10 20a2 2 0 0 0 4 0',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z',
  pencil: 'M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1z',
  camera:
    'M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM8.5 13a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0',
} as const

export type LineIconName = keyof typeof PATHS

export function LineIcon(props: { name: LineIconName }) {
  return (
    <svg className="line-ic" data-icon={props.name} viewBox="0 0 24 24" aria-hidden>
      <path d={PATHS[props.name]} />
    </svg>
  )
}
