import type { ReactNode } from 'react'
import cheer from '../assets/yeonami/cheer.webp'
import face from '../assets/yeonami/face.webp'
import pain from '../assets/yeonami/pain.webp'
import sleep from '../assets/yeonami/sleep.webp'
import water from '../assets/yeonami/water.webp'

/** 여남이(브랜드 얼굴, B1·B2). 말풍선 옆 얼굴과 기분 그림 4종. 그림 안에 글이 없어 alt는 짧게 */
export function Face(props: { large?: boolean }) {
  return <img className={props.large ? 'face lg' : 'face'} src={face} alt="여남이" />
}

const MOODS = { cheer, pain, water, sleep } as const
export type Mood = keyof typeof MOODS

export function MoodPic(props: { mood: Mood; small?: boolean }) {
  return <img className={props.small ? 'mood sm' : 'mood'} src={MOODS[props.mood]} alt="" aria-hidden />
}

/** 여남이가 하는 말: 왼쪽 얼굴 + 꼬리 있는 말풍선 */
export function Say(props: { children: ReactNode; label?: string }) {
  return (
    <div className="say" aria-label={props.label}>
      <Face />
      <div className="bubble">{props.children}</div>
    </div>
  )
}
