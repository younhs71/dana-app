import { useEffect, useRef, type ReactNode } from 'react'
import { useTestId } from '../kit'
import { Avatar, type AvatarValue } from './Avatar'
import { CmIcon, type CmIconName } from './icons'
import { personTag, type CmPerson } from './parts'

/** 대화방 부품(와이어프레임 B4 v4.103 CM4 · CM5 · CM5e · CM9). 받은 값만 그린다. */

/** 공감 다섯 가지. 순서 = 고르는 줄의 순서, id = 데이터 사전 cm_reaction.code */
export const REACTIONS = [
  { id: 'feel', icon: 'heart', label: '공감해요' },
  { id: 'pat', icon: 'hug', label: '토닥토닥' },
  { id: 'sad', icon: 'drop', label: '같이 슬퍼요' },
  { id: 'thanks', icon: 'leaf', label: '고마워요' },
  { id: 'cheer', icon: 'star', label: '응원해요' },
] as const satisfies readonly { id: string; icon: CmIconName; label: string }[]
export type ReactionId = (typeof REACTIONS)[number]['id']
const reactionOf = (id: ReactionId) => REACTIONS.find((r) => r.id === id) ?? REACTIONS[0]

/** 길게 누르는 시간 */
const HOLD_MS = 450
/** 이만큼 움직이면 길게 누르기가 아니라 밀기 */
const MOVE_PX = 10

/** 길게 누르기. 안드로이드의 길게 누르기(contextmenu)와 겹쳐도 한 번만 부른다 */
export function useHold(onHold?: () => void) {
  const timer = useRef<number | undefined>(undefined)
  const from = useRef<[number, number]>([0, 0])
  const fired = useRef(false)
  const stop = () => window.clearTimeout(timer.current)
  useEffect(() => stop, [])
  if (!onHold) return {}
  const fire = () => {
    stop()
    if (fired.current) return
    fired.current = true
    onHold()
  }
  return {
    onPointerDown: (e: React.PointerEvent) => {
      stop()
      fired.current = false
      from.current = [e.clientX, e.clientY]
      timer.current = window.setTimeout(fire, HOLD_MS)
    },
    onPointerMove: (e: React.PointerEvent) => {
      const [x, y] = from.current
      if (Math.hypot(e.clientX - x, e.clientY - y) > MOVE_PX) stop()
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onPointerLeave: stop,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault()
      fire()
    },
  }
}

/**
 * 말 한 줄. from이 없으면 내 말(오른쪽 주황), 있으면 남의 말(왼쪽, 캐릭터 · 이름 · 환자/가족).
 * 길게 누르면 onHold — 길게 누를 수 없는 사람(화면 읽기 · 자판)을 위해 같은 일을 하는 숨은 버튼을 함께 둔다.
 */
export function Bubble(props: {
  from?: CmPerson | 'team'
  /** 이모티콘처럼 말풍선 면 없이 */
  bare?: boolean
  time: string
  /** 답글이면 위에 붙는 원래 말. 누르면 원래 말로 */
  quote?: { nickname: string; text: string; onClick?: () => void }
  reactions?: { id: ReactionId; count: number; mine?: boolean }[]
  onReactions?: () => void
  onPerson?: () => void
  onHold?: () => void
  children: ReactNode
}) {
  const id = useTestId('bubble')
  const hold = useHold(props.onHold)
  const { from, quote } = props
  return (
    <div className={from ? 'cm-talk' : 'cm-talk mine'} data-testid={id}>
      {from === 'team' && (
        <span className="cm-mark small">
          <CmIcon name="megaphone" size={18} />
        </span>
      )}
      {from && from !== 'team' && (
        <button className="cm-face" aria-label={`${from.nickname} 소개 보기`} onClick={props.onPerson}>
          <Avatar value={from.avatar} />
        </button>
      )}
      <div className="cm-talk-main">
        {from && (
          <span className="cm-name">
            {from === 'team' ? (
              <b>다나 운영팀</b>
            ) : (
              <>
                <b>{from.nickname}</b> · {personTag(from)}
              </>
            )}
          </span>
        )}
        <div className={props.bare ? 'cm-bare' : from ? 'bubble yo' : 'bubble me'} {...hold}>
          {quote && (
            <button className="cm-quote" disabled={!quote.onClick} onClick={quote.onClick}>
              {quote.nickname ? `${quote.nickname} · ${quote.text}` : quote.text}
            </button>
          )}
          {props.children}
        </div>
        {props.onHold && (
          <button className="cm-hidden" onClick={props.onHold}>
            이 말에 할 수 있는 것
          </button>
        )}
        {!!props.reactions?.length && (
          <div className="cm-reactions">
            {props.reactions.map((r) => (
              <button
                key={r.id}
                className={r.mine ? 'on' : undefined}
                aria-label={`${reactionOf(r.id).label} ${r.count}명`}
                onClick={props.onReactions}
              >
                <CmIcon name={reactionOf(r.id).icon} size={14} />
                {r.count}
              </button>
            ))}
          </div>
        )}
      </div>
      <time className="stamp">{props.time}</time>
    </div>
  )
}

/** 가운데 한 줄: 날짜('오늘 12월 26일') · '여기부터 7일이 지난 대화예요' */
export function DayLine(props: { children: ReactNode }) {
  return <p className="cm-day">{props.children}</p>
}

/** 새로 들어온 사람 소개 한 번(CM4 · CM3p) */
export function JoinCard(props: { person: CmPerson; intro: string; time?: string }) {
  return (
    <div className="cm-join">
      <Avatar value={props.person.avatar} size={36} />
      <span className="cm-grow">
        <b>{props.person.nickname}</b> · {personTag(props.person)} 님이 들어왔어요
        {props.intro && <small>{props.intro}</small>}
      </span>
      {props.time && <time className="stamp">{props.time}</time>}
    </div>
  )
}

/** 공감 고르는 줄(CM9). 한 사람이 한 가지만, 고른 것을 다시 누르면 거둔다(null) */
export function ReactionPicker(props: { value: ReactionId | null; onPick: (v: ReactionId | null) => void }) {
  const id = useTestId('react')
  return (
    <div className="cm-picker" role="group" aria-label="공감 고르기">
      {REACTIONS.map((r) => (
        <button
          key={r.id}
          aria-pressed={props.value === r.id}
          data-testid={`${id}-${r.id}`}
          onClick={() => props.onPick(props.value === r.id ? null : r.id)}
        >
          <i>
            <CmIcon name={r.icon} size={24} />
          </i>
          {r.label}
        </button>
      ))}
    </div>
  )
}

/** 입력 줄. onPlus · onEmoticon이 없으면 그 버튼을 그리지 않는다(CM7 댓글 칸은 글만) */
export function Composer(props: {
  value: string
  onChange: (v: string) => void
  onSend: () => void
  /** 다른 곳에서 글 칸으로 보낼 때 쓰는 id */
  id?: string
  placeholder?: string
  /** 보내는 중이거나 쓰기가 멈춤 */
  busy?: boolean
  maxLength?: number
  onPlus?: () => void
  /** ＋ 칸이 열려 있나 */
  plusOpen?: boolean
  onEmoticon?: () => void
  emoticonOpen?: boolean
  /** ＋의 이름(기본 '더 보내기') */
  plusLabel?: string
  /** 글이 없어도 보낼 수 있음(붙인 것이 있을 때) */
  canSend?: boolean
  sendIcon?: 'send' | 'up'
}) {
  const id = useTestId('composer')
  const label = props.placeholder ?? '메시지 적기'
  return (
    <div className="cm-composer">
      {props.onPlus && (
        <button
          className="cm-plus"
          aria-label={props.plusLabel ?? '더 보내기'}
          aria-expanded={!!props.plusOpen}
          data-testid={`${id}-plus`}
          onClick={props.onPlus}
        >
          <CmIcon name="plus" />
        </button>
      )}
      <div className="cm-input">
        <textarea
          rows={1}
          aria-label={label}
          placeholder={label}
          maxLength={props.maxLength}
          value={props.value}
          id={props.id}
          data-testid={`${id}-text`}
          onChange={(e) => props.onChange(e.target.value)}
        />
        {props.onEmoticon && (
          <button
            className="cm-tap"
            aria-label="이모티콘"
            aria-expanded={!!props.emoticonOpen}
            data-testid={`${id}-emoticon`}
            onClick={props.onEmoticon}
          >
            <CmIcon name="smile" size={22} />
          </button>
        )}
      </div>
      <button
        className="cm-send"
        aria-label="보내기"
        data-testid={`${id}-send`}
        aria-busy={props.busy || undefined}
        disabled={props.busy || !(props.canSend || props.value.trim())}
        onClick={props.onSend}
      >
        <CmIcon name={props.sendIcon ?? 'send'} />
      </button>
    </div>
  )
}

/** 처음 이모티콘은 캐릭터 코드(avatar), 나중에 올린 것은 그림(image) */
export type Emoticon = { id: string; label: string; avatar?: AvatarValue; image?: string }
export function EmoticonFace(props: { item: Emoticon; size: number }) {
  const { avatar, image, label } = props.item
  if (image) return <img src={image} width={props.size} height={props.size} alt={label} />
  return avatar ? <Avatar value={avatar} size={props.size} /> : null
}
/** 이모티콘 고르는 칸(CM5e) */
export function EmoticonGrid(props: { items: Emoticon[]; onPick: (e: Emoticon) => void }) {
  const id = useTestId('emoticon')
  return (
    <div className="cm-emoticons">
      {props.items.map((e) => (
        <button key={e.id} data-testid={`${id}-${e.id}`} onClick={() => props.onPick(e)}>
          <EmoticonFace item={e} size={54} />
          {e.label}
        </button>
      ))}
    </div>
  )
}
