import type { Row } from '../bridge/core'
import { usePhoto } from '../data/photos'

/**
 * X7c 보호자 캐릭터(희성님 12/13 재결정 C-1, 와이어프레임 B4 v4.5 X7c). 그림 6종은 디자인 확정 전 자리표시 —
 * 같은 얼굴 모양에 색만 다르다. 색은 kid.css :root의 후보 토큰(--face-*)으로, 공통 CSS(dana-b4.css) 판 올림은 희성님 승인 뒤.
 */
export const FACES = [
  { id: 'bear', label: '파란 곰' },
  { id: 'rabbit', label: '분홍 토끼' },
  { id: 'chick', label: '노란 병아리' },
  { id: 'frog', label: '초록 개구리' },
  { id: 'cat', label: '보라 고양이' },
  { id: 'puppy', label: '갈색 강아지' },
] as const
export type FaceId = (typeof FACES)[number]['id']

export const faceLabel = (id: string) => FACES.find((f) => f.id === id)?.label ?? FACES[0].label

/**
 * 그 사람의 보호자 얼굴: 고른 얼굴(care_link.face), 비면 그 사람을 처음 이은 순서대로 다른 얼굴(엄마 · 아빠 따로).
 * 본인 관계 줄(보호자 = 그 사람)은 세지 않는다.
 */
export function faceOf(links: Row[], person: string | null, guardian: string | null): FaceId {
  const live = links
    .filter((l) => l.person_id === person && l.guardian_id !== person && !l.deleted_at)
    .sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')))
  const mine = live.find((l) => l.guardian_id === guardian)
  const picked = FACES.find((f) => f.id === mine?.face)
  if (picked) return picked.id
  const i = Math.max(
    0,
    live.findIndex((l) => l.guardian_id === guardian),
  )
  return FACES[i % FACES.length].id
}

/** 나(보호자)의 얼굴: 내가 챙기는 첫 사람 줄 기준(X7c는 모든 줄에 같은 얼굴을 쓴다) */
export function myFace(links: Row[], me: string | null): FaceId {
  const first = links.find((l) => l.guardian_id === me && l.person_id !== me && !l.deleted_at)
  return first ? faceOf(links, String(first.person_id), me) : FACES[0].id
}

/** 자리표시 얼굴(귀 둘 + 흰 주둥이 + 눈 · 입). size: 'sm' 대화 줄(28) · 'md' 미리보기(40) · 'lg' 고르기(56) */
export function GuardianFace(props: { face: string; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <svg
      className={`gface gface-${props.face} ${props.size ?? 'sm'}`}
      viewBox="0 0 40 40"
      aria-hidden="true"
      data-face={props.face}
    >
      <circle className="fur" cx="20" cy="20" r="19" />
      <circle className="fur" cx="9" cy="9" r="6" />
      <circle className="fur" cx="31" cy="9" r="6" />
      <circle className="muzzle" cx="20" cy="23" r="12" />
      <circle className="eye" cx="15.5" cy="21" r="1.8" />
      <circle className="eye" cx="24.5" cy="21" r="1.8" />
      <path className="mouth" d="M16.5 26.5q3.5 3 7 0" />
    </svg>
  )
}

/**
 * 사람 얼굴(B4 v4.69): 그 사람이 올린 프로필 사진이 있으면 사진(동그랗게), 없으면 캐릭터(face) · 이름 첫 글자 순.
 * size: 'sm' 대화 줄 · 'md' 미리보기 · 'row' 연결 관리 줄(44) · 'lg' 머리 카드 · 고르기(56)
 */
export function PersonFace(props: {
  person: string | null | undefined
  face?: string | null
  name?: string
  size?: 'sm' | 'md' | 'row' | 'lg'
}) {
  const photo = usePhoto(props.person)
  const size = props.size ?? 'sm'
  if (photo) return <img className={`pf-photo ${size}`} src={photo} alt="" data-testid="person-photo" />
  if (props.face) return <GuardianFace face={props.face} size={size === 'row' ? 'md' : size} />
  return (
    <span className={`pf-letter ${size}`} aria-hidden>
      {(props.name ?? '').slice(0, 1) || '나'}
    </span>
  )
}
