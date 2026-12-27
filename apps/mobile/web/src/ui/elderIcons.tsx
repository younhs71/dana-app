import { useId, type ReactNode } from 'react'

/**
 * 어르신 화면의 아픈 곳 그림(명세 E3 · 설계 v4.1 6장). 기본 여덟 칸만 있고 직접 더한 곳은 '그 밖' 그림을 쓴다.
 * 최종 모양은 아이콘 작업에서 이 파일만 바꿔 끼운다. 색은 ui/elder.css의 .pi-* (토큰)
 */
const star = (x: number, y: number, r: number) => {
  const d = r * 0.3
  return (
    <path
      className="pi-accent pi-edge"
      d={`M${x} ${y - r} L${x + d} ${y - d} L${x + r} ${y} L${x + d} ${y + d} L${x} ${y + r} L${x - d} ${y + d} L${x - r} ${y} L${x - d} ${y - d} Z`}
    />
  )
}

/** g: 주황 면 · h: 위쪽 흰 윤기(칠할 url) */
const DRAW: Record<string, (g: string, h: string) => ReactNode> = {
  머리: (g, h) => (
    <>
      <path
        d="M22 5C13 5 7 11 7 20c0 4 1.4 7 3.6 9.6L9 38c-.3 2 1 3.5 3 3.5h13c2 0 3.5-1.5 3.5-3.5v-3.5C33.5 32 37 27 37 20 37 11 31 5 22 5z"
        fill={g}
      />
      <path d="M22 5C13 5 7 11 7 20c0 2 .4 3.8 1 5.4C12 14 22 9 34 12 31.5 7.6 27 5 22 5z" fill={h} />
      <circle cx="17" cy="21" r="2" className="pi-ink" />
      {star(38, 9, 7)}
      {star(43, 19, 3.5)}
    </>
  ),
  배: (g, h) => (
    <>
      <path d="M13 5h22c0 8 5 12 5 21s-4 13-5 16H13c-1-3-5-7-5-16s5-13 5-21z" fill={g} />
      <path d="M13 5h22c0 4 1 7 2.5 10C28 13 17 15 9 22c.8-7 4-10 4-17z" fill={h} />
      <circle cx="24" cy="28" r="7.5" className="pi-accent pi-edge" />
      <circle cx="24" cy="28" r="2.6" className="pi-white" />
    </>
  ),
  어지러움: (g, h) => (
    <>
      <circle cx="24" cy="27" r="14" fill={g} />
      <path d="M11 23a14 14 0 0 1 26 0C30 17 18 17 11 23z" fill={h} />
      <path
        d="M15 27c1.5-3 5.5-3 6 0s-3.5 3-3.5.8M27 27c1.5-3 5.5-3 6 0s-3.5 3-3.5.8M19 34c3-2 7-2 10 0"
        className="pi-line"
      />
      <ellipse cx="24" cy="9" rx="15" ry="4.5" className="pi-line-accent" />
      {star(9, 9, 3.6)}
      {star(39, 9, 3.6)}
    </>
  ),
  목: (g, h) => (
    <>
      <path d="M6 43c0-8 6-11 13-12v-7h10v7c7 1 13 4 13 12z" fill={g} />
      <circle cx="24" cy="14" r="10" fill={g} />
      <path d="M15 11a10 10 0 0 1 18 0c-5-3-13-3-18 0z" fill={h} />
      <circle cx="24" cy="29" r="4.6" className="pi-accent pi-edge" />
    </>
  ),
  피곤함: (g, h) => (
    <>
      <circle cx="22" cy="27" r="15" fill={g} />
      <path d="M8 23a15 15 0 0 1 28 0C28 16 15 16 8 23z" fill={h} />
      <path d="M13 26c2 2.5 5 2.5 7 0M24 26c2 2.5 5 2.5 7 0M18 35h8" className="pi-line" />
      <path d="M35 5h9l-9 9h9M40 18h5l-5 5h5" className="pi-line-accent" />
    </>
  ),
  열: (g) => (
    <>
      <circle cx="24" cy="24" r="19" fill={g} opacity=".55" />
      <path d="M19 27V10a5 5 0 0 1 10 0v17a9 9 0 1 1-10 0z" className="pi-white pi-outline" />
      <circle cx="24" cy="34" r="5" className="pi-accent" />
      <path d="M24 32V17" className="pi-line-accent" />
      <path d="M35 12h6M35 19h6M35 26h4" className="pi-line" />
    </>
  ),
  '팔·다리': (g) => (
    <>
      {/* 굵은 선에 주황 면 색을 칠한 팔 */}
      <path d="M10 9L21 30L39 25" fill="none" stroke={g} strokeWidth="12" />
      <circle cx="21" cy="30" r="6" className="pi-accent pi-edge" />
      <path d="M33 8l-3 5h5l-3 5" className="pi-line-accent" />
    </>
  ),
  '그 밖': (g, h) => (
    <>
      <path d="M9 7h30c3 0 5 2 5 5v18c0 3-2 5-5 5H24l-9 8v-8H9c-3 0-5-2-5-5V12c0-3 2-5 5-5z" fill={g} />
      <path d="M9 7h30c3 0 5 2 5 5v4C30 13 15 15 4 22V12c0-3 2-5 5-5z" fill={h} />
      <circle cx="14" cy="21" r="2.8" className="pi-white" />
      <circle cx="24" cy="21" r="2.8" className="pi-white" />
      <circle cx="34" cy="21" r="2.8" className="pi-white" />
    </>
  ),
}

export function PlaceIcon(props: { name: string }) {
  const id = useId()
  const draw = DRAW[props.name] ?? DRAW['그 밖']
  return (
    <svg className="place-ico" viewBox="0 0 48 48" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" className="pi-from" />
          <stop offset="1" className="pi-to" />
        </linearGradient>
        <linearGradient id={`${id}h`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="pi-shine" />
          <stop offset="1" className="pi-shine-end" />
        </linearGradient>
      </defs>
      {draw(`url(#${id}g)`, `url(#${id}h)`)}
    </svg>
  )
}
