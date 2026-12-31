import { useCallback, useEffect, useState } from 'react'
import { errorText } from '../../data/community/api'
import { leaveGroup } from '../../data/community/groups'
import { myRoomName, NAME_MAX, nameRoom } from '../../data/community/local'
import { hidePerson, loadPeople, type RoomPerson, type RoomView } from '../../data/community/room'
import { CONSENT_LINES, PROMISES } from '../../data/community/texts'
import { useBack } from '../../ui/back'
import { Avatar, readAvatar } from '../../ui/community/Avatar'
import {
  ActionRow,
  CmHead,
  countLine,
  FootButtons,
  Note,
  NoticeCard,
  personTag,
  PersonRow,
  RowCard,
  SectionLabel,
} from '../../ui/community/parts'
import { Screen, Sheet, TestScope, useTestId } from '../../ui/kit'
import { personOf } from './Flow'

const FACES = 5
function usePeople(id: string) {
  const [people, setPeople] = useState<{ now: RoomPerson[]; others: RoomPerson[] } | null>(null)
  const [why, setWhy] = useState('')
  const load = useCallback(async () => {
    try {
      setPeople(await loadPeople(id))
      setWhy('')
    } catch (e) {
      setWhy(errorText(e))
    }
  }, [id])
  useEffect(() => void load(), [load])
  return { people, why, load }
}

/** 방 서랍(APP-CM4d) */
export function Drawer(props: {
  room: RoomView
  name: string
  lightOn: boolean
  onClose: () => void
  go: (to: 'team' | 'people' | 'promise' | 'intro' | 'name' | 'report' | 'leave') => void
  notify: (on: boolean) => Promise<void>
  showLight: (on: boolean) => void
}) {
  const { room, go } = props
  const { people } = usePeople(room.group.id)
  const [why, setWhy] = useState('')
  useBack(() => {
    props.onClose()
    return true
  }, 2)
  return (
    <TestScope id="CM4d">
      <div className="cm-drawer-bg" onClick={props.onClose}>
        <div
          className="cm-drawer"
          role="dialog"
          aria-label="방 서랍"
          data-testid="screen-CM4d"
          onClick={(e) => e.stopPropagation()}
        >
          <h1>{props.name}</h1>
          <p>{countLine(room.members, room.now)}</p>
          {why && <NoticeCard alert>{why}</NoticeCard>}
          <SectionLabel
            right={
              <button className="cm-link accent" data-testid="CM4d-people" onClick={() => go('people')}>
                모두 보기 ›
              </button>
            }
          >
            사람들 {room.members}명
          </SectionLabel>
          <div className="cm-faces">
            {people &&
              [...people.now, ...people.others].slice(0, FACES).map((p) => (
                <span key={p.id}>
                  <Avatar value={readAvatar(p.avatar)} size={40} />
                  <b>{p.nickname}</b>
                  <small>
                    {p.me && '나 · '}
                    {personTag(p)}
                  </small>
                </span>
              ))}
          </div>
          <ActionRow
            icon="megaphone"
            name="team"
            title="운영팀에 묻기"
            sub="운영팀만 봐요"
            onClick={() => go('team')}
          />
          <ActionRow icon="book" name="promise" title="모임 약속" onClick={() => go('promise')} />
          <ActionRow
            icon="bell"
            name="notify"
            title="알림"
            sub="새 이야기가 오면 알려 줘요"
            checked={room.notify}
            onClick={() => props.notify(!room.notify).catch((e: unknown) => setWhy(errorText(e)))}
          />
          <ActionRow
            icon="light"
            name="light"
            title="같이 챙기기"
            sub="오늘 켜진 불빛을 보여 줘요"
            checked={props.lightOn}
            onClick={() => props.showLight(!props.lightOn)}
          />
          <ActionRow
            icon="pencil"
            name="intro"
            title="내 이름과 소개 고치기"
            sub="이름은 30일에 한 번 바꿔요"
            chevron
            onClick={() => go('intro')}
          />
          <ActionRow
            icon="template"
            name="name"
            title="내 폰에서 보이는 이름"
            sub="나에게만 바뀌어 보여요"
            chevron
            onClick={() => go('name')}
          />
          <ActionRow icon="flag" name="report" title="신고하기" sub="운영팀만 봐요" onClick={() => go('report')} />
          <div className="cm-drawer-end">
            <ActionRow icon="out" name="leave" title="모임에서 나가기" onClick={() => go('leave')} />
          </div>
        </div>
      </div>
    </TestScope>
  )
}

/** 사람들(APP-CM4m): 지금 들어와 있는 사람이 위 */
export function PeopleScreen(props: {
  room: RoomView
  onBack: () => void
  onPerson: (ref: string) => void
  changed: () => Promise<void>
}) {
  const { people, why, load } = usePeople(props.room.group.id)
  const row = (p: RoomPerson) =>
    p.hidden ? (
      <PersonRow
        key={p.id}
        person={personOf(p)}
        intro="가렸어요"
        right={
          <button
            className="cm-pill line"
            data-testid="CM4m-unhide"
            onClick={async () => {
              await hidePerson(props.room.group.id, p.id, false).catch(() => undefined)
              await Promise.all([load(), props.changed()])
            }}
          >
            다시 보기
          </button>
        }
      />
    ) : (
      <PersonRow
        key={p.id}
        person={personOf(p)}
        intro={p.intro || ' '}
        me={p.me}
        onClick={() => props.onPerson(p.id)}
      />
    )
  return (
    <Screen
      id="CM4m"
      className="cm-people"
      head={<CmHead title="사람들" sub={countLine(props.room.members, props.room.now)} onBack={props.onBack} />}
    >
      {why && <NoticeCard alert>{why}</NoticeCard>}
      {people && (
        <>
          <SectionLabel>지금 들어와 있어요 {people.now.length}명</SectionLabel>
          {people.now.length > 0 && <RowCard>{people.now.map(row)}</RowCard>}
          <SectionLabel>모임 사람들 {people.others.length}명</SectionLabel>
          {people.others.length > 0 && <RowCard>{people.others.map(row)}</RowCard>}
          <Note>누르면 그 사람의 소개가 보여요. 운영팀은 이 목록에 안 나와요</Note>
        </>
      )}
    </Screen>
  )
}

/** 내 폰에서 보이는 이름(APP-CM4n). 이 폰에만 저장한다 */
export function NameSheet(props: { id: string; onClose: () => void }) {
  const [name, setName] = useState(myRoomName(props.id))
  const input = useTestId('CM4n-name')
  const put = (v: string) => {
    nameRoom(props.id, v)
    props.onClose()
  }
  return (
    <TestScope id="CM4n">
      <Sheet className="cm-sheet" title="내 폰에서 보이는 이름" onClose={props.onClose}>
        <p className="cm-plain">목록 · 알림 · 방 머리에만 쓰여요. 다른 사람에게는 원래 이름으로 보여요</p>
        <input
          className="cm-text"
          aria-label="내 폰에서 보이는 이름"
          data-testid={input}
          maxLength={NAME_MAX}
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <FootButtons
          plain
          side={{ label: '원래 이름으로', onClick: () => put('') }}
          main={{ label: '이 이름으로', onClick: () => put(name.trim()) }}
        />
      </Sheet>
    </TestScope>
  )
}

/** 모임 약속 다시 보기 */
export function PromiseSheet(props: { room: RoomView; onClose: () => void }) {
  return (
    <TestScope id="CM4p">
      <Sheet className="cm-sheet" title="모임 약속" onClose={props.onClose} closeX>
        <ol className="cm-promises">
          {PROMISES(props.room).map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ol>
        <ul className="cm-plain cm-dots">
          {CONSENT_LINES(props.room).map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </Sheet>
    </TestScope>
  )
}

/** 모임에서 나가기(APP-CM4o). 되돌릴 수 없어 한 번 묻는다 */
export function LeaveSheet(props: { room: RoomView; onClose: () => void; left: () => void }) {
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  const [words, setWords] = useState(false)
  const [posts, setPosts] = useState(false)
  const { room } = props
  return (
    <TestScope id="CM4o">
      <Sheet className="cm-sheet" title="이 모임에서 나갈까요?" onClose={props.onClose}>
        <p className="cm-plain">
          대화방 자리가 비워지고 새 이야기 알림이 오지 않아요
          <br />
          고르지 않으면 쓴 말은 {room.keep_days}일, 글은 내가 지울 때까지 남아요
        </p>
        {room.my_words > 0 && (
          <ActionRow
            name="words"
            title="대화방에 쓴 말 지우기"
            sub={`최근 ${room.leave_days}일 동안 쓴 말 ${room.my_words}개`}
            checked={words}
            onClick={() => setWords(!words)}
          />
        )}
        <ActionRow
          name="posts"
          title="경험 나눔에 쓴 글 지우기"
          sub={`이 모임에 쓴 글 ${room.my_posts}개와 댓글`}
          checked={posts}
          onClick={() => setPosts(!posts)}
        />
        {why && <NoticeCard alert>{why}</NoticeCard>}
        <FootButtons
          plain
          side={{ label: '그만두기', onClick: props.onClose }}
          main={{
            label: '나가기',
            off: busy,
            onClick: async () => {
              setBusy(true)
              try {
                await leaveGroup(room.group.id, { words, posts })
                props.left()
              } catch (e) {
                setWhy(errorText(e))
                setBusy(false)
              }
            },
          }}
        />
      </Sheet>
    </TestScope>
  )
}
