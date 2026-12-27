/**
 * 모임 캐릭터(FR-COM-014 · 와이어프레임 B4 v4.103 CM3c). 사진 대신 고른 값으로만 그린다.
 * 저장하는 것은 그림이 아니라 고른 값(cm_profile.avatar)이고, 색은 community.css의 --av-* 토큰이다.
 * 이모티콘(CM5e)도 같은 얼굴을 쓴다.
 */
export const ANIMALS = ['bear', 'rabbit', 'cat', 'dog', 'fox', 'panda'] as const
/** 머리 모양: 짧게 · 길게 · 묶음 · 머리카락 없음 · 모자 · 두건 */
export const HAIRS = ['short', 'long', 'tie', 'none', 'beanie', 'scarf'] as const
export const SKINS = ['s1', 's2', 's3', 's4', 's5'] as const
export const MOODS = ['smile', 'calm', 'wink', 'sad'] as const
export const CLOTHS = ['green', 'blue', 'orange', 'mustard', 'purple', 'brown'] as const
export const GROUNDS = ['peach', 'sky', 'sage', 'cream', 'lilac', 'white'] as const

type Of<T extends readonly string[]> = T[number]
type Common = { mood: Of<typeof MOODS>; ground: Of<typeof GROUNDS> }
export type AnimalAvatar = Common & { kind: 'animal'; animal: Of<typeof ANIMALS> }
export type PersonAvatar = Common & {
  kind: 'person'
  hair: Of<typeof HAIRS>
  skin: Of<typeof SKINS>
  cloth: Of<typeof CLOTHS>
}
export type AvatarValue = AnimalAvatar | PersonAvatar

export const DEFAULT_AVATAR: AnimalAvatar = { kind: 'animal', animal: 'rabbit', mood: 'smile', ground: 'peach' }

const pick = <T extends readonly string[]>(list: T, value: unknown, fallback: Of<T>): Of<T> =>
  list.includes(value as string) ? (value as Of<T>) : fallback

/** 서버에서 온 값 읽기: 모르는 값(새 판에서 더한 모양 등)은 기본값으로 그려 화면이 비지 않게 한다 */
export function readAvatar(raw: unknown): AvatarValue {
  if (!raw || typeof raw !== 'object') return DEFAULT_AVATAR
  const v = raw as Record<string, unknown>
  const common = {
    mood: pick(MOODS, v.mood, DEFAULT_AVATAR.mood),
    ground: pick(GROUNDS, v.ground, DEFAULT_AVATAR.ground),
  }
  if (v.kind === 'person')
    return {
      kind: 'person',
      ...common,
      hair: pick(HAIRS, v.hair, 'short'),
      skin: pick(SKINS, v.skin, 's2'),
      cloth: pick(CLOTHS, v.cloth, 'green'),
    }
  return { kind: 'animal', ...common, animal: pick(ANIMALS, v.animal, DEFAULT_AVATAR.animal) }
}

const INK = 'var(--av-ink)'
const line = { stroke: INK, strokeWidth: 1 }

function Ears(props: { animal: AnimalAvatar['animal']; fur: string }) {
  const { fur } = props
  switch (props.animal) {
    case 'bear':
    case 'panda': {
      const ear = props.animal === 'panda' ? INK : fur
      return (
        <>
          <circle cx="12.5" cy="14" r="6" fill={ear} {...line} />
          <circle cx="35.5" cy="14" r="6" fill={ear} {...line} />
        </>
      )
    }
    case 'rabbit':
      return (
        <>
          <ellipse cx="17" cy="9" rx="4" ry="10" fill={fur} {...line} />
          <ellipse cx="31" cy="9" rx="4" ry="10" fill={fur} {...line} />
        </>
      )
    case 'cat':
    case 'fox':
      return <path d="M10 22L11 7l10 7zM38 22L37 7 27 14z" fill={fur} {...line} />
    case 'dog':
      return (
        <>
          <ellipse cx="10" cy="24" rx="5" ry="10" fill="var(--av-dog-ear)" {...line} />
          <ellipse cx="38" cy="24" rx="5" ry="10" fill="var(--av-dog-ear)" {...line} />
        </>
      )
  }
}

function Hair(props: { hair: PersonAvatar['hair'] }) {
  const cap = <path d="M13 22a11 11 0 0 1 22 0q-11-7-22 0z" fill={INK} />
  switch (props.hair) {
    case 'short':
      return cap
    case 'long':
      return <path d="M13 22a11 11 0 0 1 22 0v12h-3V22q-8-5-16 0v12h-3z" fill={INK} />
    case 'tie':
      return (
        <>
          <circle cx="24" cy="9" r="4" fill={INK} />
          {cap}
        </>
      )
    case 'beanie':
      return (
        <>
          <path d="M12.5 20a11.5 11.5 0 0 1 23 0z" fill="var(--av-beanie)" />
          <rect x="11.5" y="18.5" width="25" height="4" rx="2" fill="var(--av-beanie-band)" {...line} />
        </>
      )
    case 'scarf':
      return (
        <>
          <path d="M12.5 21a11.5 11.5 0 0 1 23 0q-11-5-23 0z" fill="var(--av-blue)" />
          <path d="M34 20l6 5-5 1z" fill="var(--av-blue)" />
        </>
      )
    case 'none':
      return null
  }
}

function Look(props: { mood: AvatarValue['mood']; y: number; eye: string }) {
  const { mood, y, eye } = props
  const lid = { stroke: eye, strokeWidth: 1.8, fill: 'none', strokeLinecap: 'round' as const }
  const mouth = { stroke: INK, strokeWidth: 1.6, fill: 'none', strokeLinecap: 'round' as const }
  return (
    <>
      {mood === 'calm' ? (
        <path d={`M16 ${y}h5M27 ${y}h5`} {...lid} />
      ) : (
        <>
          <circle cx="18.5" cy={y} r="1.8" fill={eye} />
          {mood === 'wink' ? (
            <path d={`M27 ${y}q2.5-2 5 0`} {...lid} />
          ) : (
            <circle cx="29.5" cy={y} r="1.8" fill={eye} />
          )}
        </>
      )}
      {mood === 'sad' ? <path d={`M20 ${y + 8}q4-3 8 0`} {...mouth} /> : <path d={`M20 ${y + 6}q4 4 8 0`} {...mouth} />}
    </>
  )
}

/** 이름이 옆에 있으면 label을 비운다(읽지 않음). 그림만 있는 자리에는 label을 준다 */
export function Avatar(props: { value: AvatarValue; size?: number; label?: string }) {
  const { value, size = 34 } = props
  const panda = value.kind === 'animal' && value.animal === 'panda'
  return (
    <svg
      className="cm-avatar"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      {...(props.label ? { role: 'img', 'aria-label': props.label } : { 'aria-hidden': true })}
    >
      <rect width="48" height="48" fill={`var(--av-${value.ground})`} />
      {value.kind === 'person' ? (
        <>
          <ellipse cx="24" cy="49" rx="17" ry="12" fill={`var(--av-${value.cloth})`} />
          <circle cx="24" cy="23" r="11" fill={`var(--av-${value.skin})`} {...line} />
          <Hair hair={value.hair} />
          <Look mood={value.mood} y={24} eye={INK} />
        </>
      ) : (
        <>
          <Ears animal={value.animal} fur={`var(--av-${value.animal})`} />
          <circle cx="24" cy="27" r="15" fill={`var(--av-${value.animal})`} {...line} />
          {panda && (
            <>
              <ellipse cx="18" cy="26" rx="4" ry="5" fill={INK} />
              <ellipse cx="30" cy="26" rx="4" ry="5" fill={INK} />
            </>
          )}
          <Look mood={value.mood} y={26} eye={panda ? 'var(--av-white)' : INK} />
        </>
      )}
    </svg>
  )
}
