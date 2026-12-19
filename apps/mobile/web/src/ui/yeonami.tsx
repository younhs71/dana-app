import type { ReactNode } from 'react'
import cheer from '../assets/yeonami/cheer.webp'
import face from '../assets/yeonami/face.webp'
import pain from '../assets/yeonami/pain.webp'
import sleep from '../assets/yeonami/sleep.webp'
import water from '../assets/yeonami/water.webp'
import { useLook, type Char } from './look'

/**
 * 대표 캐릭터(B2-2, 설정 › 화면에서 고름): 여남이(그림) · 이음이(토끼 선 그림) · 몽실이(구름 선 그림) · 없음(글자 표시).
 * 이음이·몽실이는 구앱 와이어 v3.8의 선 그림을 옮겼다(나중에 더 나은 그림으로 바꿀 수 있음). 색은 팔레트를 따른다.
 */
const MOODS = { cheer, pain, water, sleep } as const
export type Mood = keyof typeof MOODS
type LineFace = 'wait' | 'ok' | 'worry' | 'sleep' | 'party'
const MOOD_FACE: Record<Mood, LineFace> = { cheer: 'party', pain: 'worry', water: 'ok', sleep: 'sleep' }

const EARS = (
  <>
    <ellipse cx="40" cy="30" rx="9.5" ry="13" transform="rotate(-16 40 30)" />
    <ellipse cx="80" cy="30" rx="9.5" ry="13" transform="rotate(16 80 30)" />
  </>
)
const BODY = {
  ieum: (
    <g fill="var(--nv-body)">
      {EARS}
      <path d="M27 70c0-19 14-31 33-31s33 12 33 31c0 20-15 31-33 31S27 90 27 70Z" />
      <ellipse cx="60" cy="86" rx="17" ry="10" fill="var(--nv-belly)" />
      <path d="M26 73c-9 3-11 12-4 15M94 73c9 3 11 12 4 15M96 88c9 1 12 8 6 13" fill="none" />
    </g>
  ),
  mongsil: (
    <path
      fill="var(--nv-body)"
      d="M34 97c-13 0-21-8-21-19 0-9 6-16 15-18-1-15 11-27 27-27 9 0 17 4 21 11 3-1 6-2 9-2 12 0 21 9 21 21 0 6-3 11-7 14 3 3 5 6 5 10 0 6-5 10-11 10Z"
    />
  ),
}
const FACES: Record<LineFace, ReactNode> = {
  wait: (
    <>
      <circle cx="51" cy="62" r="2.8" fill="currentColor" stroke="none" />
      <circle cx="69" cy="62" r="2.8" fill="currentColor" stroke="none" />
      <path d="M56 73h8" />
    </>
  ),
  ok: <path d="M46 63c2-3.4 6.4-3.4 8.4 0M65.6 63c2-3.4 6.4-3.4 8.4 0M55 72c2.2 3.4 7.8 3.4 10 0" />,
  worry: (
    <>
      <circle cx="51" cy="62" r="2.8" fill="currentColor" stroke="none" />
      <circle cx="69" cy="62" r="2.8" fill="currentColor" stroke="none" />
      <ellipse cx="60" cy="74.5" rx="3.2" ry="3.9" />
    </>
  ),
  sleep: <path d="M46 63h9M65 63h9M56 74c2 1.4 6 1.4 8 0M93 30h8l-8 9h8" />,
  party: (
    <path d="M45 63l3.6-3.6L52 63M66 63l3.6-3.6L73 63M53 71.5c3 4.2 11 4.2 14 0M18 34v8M14 38h8M98 56v6M95 59h6" />
  ),
}

function Line(props: { char: 'ieum' | 'mongsil'; face: LineFace; className: string }) {
  return (
    <svg className={`${props.className} mascot`} viewBox="0 0 120 120" aria-hidden>
      <g stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round">
        {BODY[props.char]}
        <circle cx="41" cy="74" r="5" fill="var(--nv-cheek)" stroke="none" />
        <circle cx="79" cy="74" r="5" fill="var(--nv-cheek)" stroke="none" />
        <g fill="none">{FACES[props.face]}</g>
      </g>
    </svg>
  )
}

function Mark(props: { className: string }) {
  return (
    <span className={`${props.className} mark-none`} aria-hidden>
      다나
    </span>
  )
}

function Pic(props: { char: Char; face: LineFace; img: string; className: string; alt: string }) {
  if (props.char === 'yeonam') return <img className={props.className} src={props.img} alt={props.alt} />
  if (props.char === 'none') return <Mark className={props.className} />
  return <Line char={props.char} face={props.face} className={props.className} />
}

/** 말풍선 옆 얼굴 */
export function Face(props: { large?: boolean }) {
  const { char } = useLook()
  return <Pic char={char} face="wait" img={face} className={props.large ? 'face lg' : 'face'} alt="여남이" />
}

/** 기분 그림 4종(칭찬·아파요·물·잠). '없음'이면 그리지 않는다 */
export function MoodPic(props: { mood: Mood; small?: boolean }) {
  const { char } = useLook()
  if (char === 'none') return null
  return (
    <Pic
      char={char}
      face={MOOD_FACE[props.mood]}
      img={MOODS[props.mood]}
      className={props.small ? 'mood sm' : 'mood'}
      alt=""
    />
  )
}

/** 여남이가 하는 말: 왼쪽 얼굴 + 꼬리 있는 말풍선 */
export function Say(props: {
  children: ReactNode
  label?: string
  past?: boolean
  ask?: boolean
  /** 보낸 시각: 말풍선 오른쪽 아래(B4 v4.14, 메신저처럼) */
  stamp?: ReactNode
}) {
  // past: 답한 물음(흐리게) · ask: 답을 기다리는 여남이 물음 카드(주황 테두리, SC 카드)
  return (
    <div className={`say${props.past ? ' past' : ''}${props.ask ? ' ask-card' : ''}`} aria-label={props.label}>
      <Face />
      <div className="bubble">{props.children}</div>
      {props.stamp}
    </div>
  )
}
