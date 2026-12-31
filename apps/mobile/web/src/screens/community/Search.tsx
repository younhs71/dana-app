import { useEffect, useState } from 'react'
import { now } from '../../app/clock'
import { localDay } from '../../app/time'
import { errorText } from '../../data/community/api'
import {
  loadSaved,
  saveMessage,
  searchTalk,
  type RoomMessage,
  type RoomPerson,
  type RoomView,
} from '../../data/community/room'
import { CmIcon } from '../../ui/community/icons'
import { CmHead, Note, NoticeCard, personTag, SearchBox } from '../../ui/community/parts'
import { DayLine, useHold } from '../../ui/community/talk'
import { useEdgeBack } from '../../ui/edgeBack'
import { Chips, Screen, useTestId } from '../../ui/kit'
import { dayWords, quoteText } from './Flow'

type Found = { messages: RoomMessage[]; people: Record<string, RoomPerson>; more?: boolean }
const byline = (p?: RoomPerson) => (p ? `${p.nickname} · ${personTag(p)}` : '다나 운영팀')

/** 찾은 낱말에 표시. 서버는 띄어쓰기를 빼고 견주므로 사이의 빈칸은 있어도 없어도 같다 */
function Marked(props: { text: string; word: string }) {
  const letters = [...props.word.replace(/\s/g, '')].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const m = letters.length ? new RegExp(letters.join('\\s*'), 'i').exec(props.text) : null
  if (!m) return <>{props.text}</>
  return (
    <>
      {props.text.slice(0, m.index)}
      <mark>{m[0]}</mark>
      {props.text.slice(m.index + m[0].length)}
    </>
  )
}

const WAIT_MS = 400
/** 대화 찾기(APP-CM4s). 찾는 말은 어디에도 남기지 않는다 */
export function SearchScreen(props: { room: RoomView; onBack: () => void; go: (messageId: string) => void }) {
  const { show_days, keep_days, group } = props.room
  const [word, setWord] = useState('')
  const [all, setAll] = useState(true)
  const [found, setFound] = useState<Found | null>(null)
  const [why, setWhy] = useState('')
  const key = word.replace(/\s/g, '')
  useEffect(() => {
    let live = true
    setFound(null)
    setWhy('')
    if (key.length < 2) return
    const t = window.setTimeout(() => {
      searchTalk(group.id, word.trim(), all).then(
        (f) => live && setFound(f),
        (e: unknown) => live && setWhy(errorText(e)),
      )
    }, WAIT_MS)
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [key, word, all, group.id])
  const old = now() - show_days * 86_400_000
  const firstOld = found?.messages.findIndex((m) => new Date(m.at).getTime() < old) ?? -1
  return (
    <Screen
      id="CM4s"
      head={
        <header className="cm-head">
          <Back onBack={props.onBack} />
          <div className="cm-grow">
            <SearchBox label="대화에서 찾을 말" value={word} onChange={setWord} max={40} autoFocus clear />
          </div>
        </header>
      }
    >
      <div className="cm-line">
        <span className="cm-grow">
          <Chips
            className="cm-chips"
            options={[
              { value: 'week', label: `최근 ${show_days}일` },
              { value: 'all', label: `${keep_days}일 안 모두` },
            ]}
            value={all ? 'all' : 'week'}
            onChange={(v) => setAll(v === 'all')}
          />
        </span>
        {found && `찾은 말 ${found.messages.length}개${found.more ? ' 넘게' : ''}`}
      </div>
      {why && <NoticeCard alert>{why}</NoticeCard>}
      {found?.messages.map((m, i) => (
        <div key={m.id} className="cm-found-wrap">
          {i === firstOld && i > 0 && <DayLine>여기부터 {show_days}일이 지난 대화예요</DayLine>}
          <button className="cm-found" data-testid="CM4s-hit" onClick={() => props.go(m.id)}>
            <span className="cm-line">
              <b className="cm-grow">{byline(found.people[m.who ?? ''])}</b>
              {dayWords(localDay(m.at))}
            </span>
            <span>
              <Marked text={m.text} word={word} />
            </span>
          </button>
        </div>
      ))}
      {found && found.messages.length === 0 && <p className="cm-empty">찾은 말이 없어요</p>}
      {key.length < 2 && <p className="cm-empty">두 글자 이상 적으면 찾아요</p>}
      <div className="cm-end">
        <Note>{keep_days}일이 지난 대화는 지워져요</Note>
      </div>
    </Screen>
  )
}

function Back(props: { onBack: () => void }) {
  const id = useTestId('back')
  useEdgeBack(props.onBack)
  return (
    <button className="cm-tap" aria-label="뒤로" data-testid={id} onClick={props.onBack}>
      ‹
    </button>
  )
}

/** 내 저장함(APP-CM4b). 나만 본다 */
export function SavedScreen(props: { groupId: string; onBack: () => void; go: (messageId: string) => void }) {
  const [found, setFound] = useState<Found | null>(null)
  const [why, setWhy] = useState('')
  useEffect(() => {
    loadSaved(props.groupId).then(setFound, (e: unknown) => setWhy(errorText(e)))
  }, [props.groupId])
  const out = async (m: RoomMessage) => {
    try {
      await saveMessage(props.groupId, m.id, false)
      setFound((f) => f && { ...f, messages: f.messages.filter((x) => x.id !== m.id) })
    } catch (e) {
      setWhy(errorText(e))
    }
  }
  return (
    <Screen id="CM4b" head={<CmHead title="내 저장함" sub="나만 봐요" onBack={props.onBack} />}>
      {why && <NoticeCard alert>{why}</NoticeCard>}
      {found?.messages.map((m) => (
        <SavedRow
          key={m.id}
          m={m}
          by={byline(found.people[m.who ?? ''])}
          go={() => props.go(m.id)}
          out={() => void out(m)}
        />
      ))}
      {found && found.messages.length === 0 && (
        <p className="cm-empty">말을 길게 눌러 &lsquo;저장하기&rsquo;를 누르면 여기 모여요</p>
      )}
      <div className="cm-end">
        <NoticeCard icon="info">
          대화가 지워지면 저장한 말도 함께 사라져요.
          <br />
          <b>오래 남길 이야기는 경험글로 남겨요.</b>
        </NoticeCard>
      </div>
    </Screen>
  )
}

function SavedRow(props: { m: RoomMessage; by: string; go: () => void; out: () => void }) {
  const hold = useHold(props.out)
  return (
    <div className="cm-found saved">
      <button className="cm-found-go" data-testid="CM4b-line" onClick={props.go} {...hold}>
        <span className="cm-line">
          <b>{props.by}</b> · {dayWords(localDay(props.m.at))}
        </span>
        <span>{quoteText(props.m.text)}</span>
      </button>
      <button className="cm-tap" aria-label="저장 빼기" data-testid="CM4b-out" onClick={props.out}>
        <CmIcon name="bookmark" size={20} />
      </button>
    </div>
  )
}
