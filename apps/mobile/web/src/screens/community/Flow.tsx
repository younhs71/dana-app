import { Fragment, type ReactNode } from 'react'
import { nowDate } from '../../app/clock'
import { addDays, hhmm, localDay } from '../../app/time'
import type { Pending, RoomMessage, RoomPerson, RoomState, Tools } from '../../data/community/room'
import { readAvatar } from '../../ui/community/Avatar'
import { Note, type CmPerson } from '../../ui/community/parts'
import { Bubble, DayLine, EmoticonFace, JoinCard, REACTIONS, type Emoticon } from '../../ui/community/talk'

export const personOf = (p: RoomPerson): CmPerson => ({
  nickname: p.nickname,
  role: p.role,
  avatar: readAvatar(p.avatar),
  age: p.age,
})

export const dayWords = (day: string) => {
  const [, m, d] = day.split('-').map(Number)
  return `${m}월 ${d}일`
}
function dayTitle(day: string): string {
  const today = localDay(nowDate())
  return `${day === today ? '오늘 ' : day === addDays(today, -1) ? '어제 ' : ''}${dayWords(day)}`
}

export function stickerOf(tools: Tools | null, id: string): Emoticon | null {
  const s = tools?.packs.flatMap((p) => p.stickers).find((x) => x.id === id)
  return s ? { id: s.id, label: s.name, image: s.image, avatar: s.face ? readAvatar(s.face) : undefined } : null
}

/** 말 안에 보이는 것: 글이나 이모티콘 */
function Said(props: { text: string; sticker: string | null; tools: Tools | null }) {
  if (!props.sticker) return <>{props.text}</>
  const s = stickerOf(props.tools, props.sticker)
  return s ? (
    <span role="img" aria-label={`이모티콘 ${s.label}`}>
      <EmoticonFace item={s} size={96} />
    </span>
  ) : (
    <>이모티콘</>
  )
}

/** 답글 위에 붙는 글. 이모티콘이면 글이 비어 있다 */
export const quoteText = (text: string) => text || '이모티콘'

/** 쓴 사람에게만 보이는 도움받을 곳 */
export function HelpLine() {
  return (
    <Note icon="heart">
      혼자 견디지 않아도 돼요. 지금 이야기 나눌 수 있어요
      <br />
      <a href="tel:109">자살예방 상담전화 109</a> · 24시간
    </Note>
  )
}

/** 대화 줄들(CM4). 가린 사람 · 접은 말은 서버가 걸러서 온다 */
export function Flow(props: {
  state: Pick<RoomState, 'lines' | 'people' | 'pending'>
  tools: Tools | null
  onHold?: (m: RoomMessage) => void
  onReactions?: (m: RoomMessage) => void
  onPerson: (ref: string) => void
  onQuote?: (messageId: string) => void
  onAgain?: (p: Pending) => void
  onDrop?: (p: Pending) => void
  /** 도착하면 눈에 띄게 할 말(찾기 · 저장함에서 온 것) */
  mark?: string
  /** 말 바로 아래에 붙는 것(글로 남겨 달라는 부탁) */
  under?: (messageId: string) => ReactNode
}) {
  const { lines, people, pending } = props.state
  const day = (i: number) => localDay(lines[i].at)
  return (
    <>
      {lines.map((m, i) => {
        const p = m.who ? people[m.who] : undefined
        return (
          <Fragment key={m.id}>
            {(i === 0 || day(i) !== day(i - 1)) && <DayLine>{dayTitle(day(i))}</DayLine>}
            <div className={m.id === props.mark ? 'cm-said mark' : 'cm-said'} id={`cm-${m.id}`}>
              <Line m={m} p={p} {...props} />
              {props.under?.(m.id)}
            </div>
          </Fragment>
        )
      })}
      {pending.map((w) => (
        <div className="cm-said" key={w.id}>
          <Bubble time={w.failed ? '' : '보내는 중'} bare={Boolean(w.body.sticker_id)} quote={w.reply ?? undefined}>
            <Said text={w.body.text ?? ''} sticker={w.body.sticker_id ?? null} tools={props.tools} />
          </Bubble>
          {w.failed && (
            <p className="cm-unsent" role="alert">
              못 보냈어요
              <button data-testid="CM4-again" onClick={() => props.onAgain?.(w)}>
                다시 보내기
              </button>
              <button data-testid="CM4-drop" onClick={() => props.onDrop?.(w)}>
                지우기
              </button>
            </p>
          )}
        </div>
      ))}
    </>
  )
}

function Line(
  props: { m: RoomMessage; p?: RoomPerson } & Omit<
    Parameters<typeof Flow>[0],
    'state' | 'mark' | 'under' | 'onAgain' | 'onDrop'
  >,
) {
  const { m, p } = props
  if (m.kind === 'system') {
    if (!p) return null
    if (m.text === 'rename') return <DayLine>이제 &lsquo;{p.nickname}&rsquo; 이름을 써요</DayLine>
    return <JoinCard person={personOf(p)} intro={p.intro} time={hhmm(m.at)} />
  }
  if (m.gone || m.folded) return <DayLine>{m.gone ? '지운 말이에요' : '운영팀이 살펴보고 있는 말이에요'}</DayLine>
  const { reply } = m
  return (
    <>
      <Bubble
        from={p?.me ? undefined : p ? personOf(p) : 'team'}
        bare={m.kind === 'sticker'}
        time={m.edited ? `고침 ${hhmm(m.at)}` : hhmm(m.at)}
        quote={
          reply
            ? reply.gone
              ? { nickname: '', text: '지운 말이에요' }
              : {
                  nickname: reply.nickname,
                  text: quoteText(reply.text),
                  onClick: () => reply.id && props.onQuote?.(reply.id),
                }
            : undefined
        }
        reactions={REACTIONS.flatMap(({ id }) =>
          m.reactions[id] ? [{ id, count: m.reactions[id], mine: m.mine === id }] : [],
        )}
        onReactions={props.onReactions && (() => props.onReactions!(m))}
        onPerson={() => p && props.onPerson(p.id)}
        onHold={props.onHold && (() => props.onHold!(m))}
      >
        <Said text={m.text} sticker={m.sticker_id} tools={props.tools} />
      </Bubble>
      {m.care && <Note>약 먹는 때를 바꾸기 전에는 의사 · 약사와 상의해요</Note>}
      {m.help && <HelpLine />}
    </>
  )
}
