import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useSeen } from '../../app/openTarget'
import { CmError, errorText } from '../../data/community/api'
import type { Target } from '../../data/community/guard'
import { loadProfile, type LivedCode, type MyProfile } from '../../data/community/groups'
import { countSticker, lightRowOn, roomName, showLightRow } from '../../data/community/local'
import {
  declineAsk,
  loadAround,
  setLight,
  setNotify,
  useRoom,
  useTools,
  type RoomMessage,
  type RoomPerson,
  type SayBody,
} from '../../data/community/room'
import { CmIcon } from '../../ui/community/icons'
import { ActionRow, CmHead, GroupTabs, Note, NoticeBar, NoticeCard, RoomHead, SafeLine } from '../../ui/community/parts'
import { Composer, DayLine } from '../../ui/community/talk'
import { useEdgeBack } from '../../ui/edgeBack'
import { isIosShell } from '../../ui/ios'
import { Screen, Sheet, TestScope } from '../../ui/kit'
import { AskVisit } from './AskVisit'
import { DailyCard } from './DailyCard'
import { Drawer, LeaveSheet, NameSheet, PeopleScreen, PromiseSheet } from './Drawer'
import { Flow, quoteText } from './Flow'
import { ReportSheet, VoteSheet } from './Guard'
import { Intro } from './Intro'
import { LightCard, LightsScreen } from './Lights'
import { LivedScreen } from './Lived'
import { MessageSheet, PersonSheet, ReactedSheet } from './MessageSheet'
import type { CmNav } from './pages'
import { Experience, type Step } from './Posts'
import { RoomTools, type Panel } from './RoomTools'
import { SavedScreen, SearchScreen } from './Search'
import { useVisitAsk } from './useVisitAsk'

const TEXT_MAX = 500
const INPUT = 'cm-say'
/** 글로 남길 말 고르기에 보이는 내 최근 말 수 */
const MINE_MAX = 8

/** 방 위에 겹쳐 열리는 화면 */
type View =
  | { at: 'search' | 'saved' | 'people' | 'lights' | 'lived' }
  | { at: 'visit'; seen: string }
  | { at: 'intro'; mine: MyProfile }
  | { at: 'posts'; start?: Step }
  | { at: 'around'; id: string; messages: RoomMessage[]; people: Record<string, RoomPerson> }
type Over =
  | { at: 'drawer' | 'promise' | 'name' | 'leave' | 'mine' }
  | { at: 'message'; m: RoomMessage }
  | { at: 'reacted'; id: string }
  | { at: 'person'; ref: string }
  | { at: 'report'; target: Target }
  | { at: 'vote'; person: RoomPerson }
/** 무엇에 붙여 보내나 */
type Aim =
  | { at: 'reply'; id: string; nickname: string; text: string }
  | { at: 'question'; id: string; text: string }
  | { at: 'edit'; id: string }

/** 모임 대화방(APP-CM4 · CMG2 · CMT2). 세 방이 같은 틀이고 문구만 다르다 */
export function Room(props: CmNav & { id: string; say?: string }) {
  const { id, say } = props
  const state = useRoom(id)
  useSeen('seen_club')
  const { room, lines, people, pending } = state
  const tools = useTools()
  const visitAsk = useVisitAsk()
  const [text, setText] = useState('')
  const [aim, setAim] = useState<Aim | null>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [view, setView] = useState<View | null>(null)
  const [over, setOver] = useState<Over | null>(null)
  const [note, setNote] = useState<{ text: string; alert?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [lightOn, setLightOn] = useState(() => lightRowOn(id))
  const end = useRef<HTMLDivElement>(null)

  // 새 말이 오면 맨 아래로. 위를 읽는 중이면 그대로 둔다
  const last = pending[pending.length - 1]?.id ?? lines[lines.length - 1]?.id
  const low = useRef(true)
  useLayoutEffect(() => {
    if (!view && (low.current || pending.length)) end.current?.scrollIntoView?.({ block: 'end' })
  }, [last, view, panel, pending.length])
  const talking = room !== null && view === null
  useEdgeBack(talking && panel ? () => setPanel(null) : undefined, 2)
  // 아이폰은 자판이 오르내리면 화면 높이가 바뀐다. 맨 아래를 보고 있었으면 마지막 말이 자판 위에 남게 한다
  useEffect(() => {
    if (!talking || !isIosShell()) return
    const on = () => low.current && end.current?.scrollIntoView?.({ block: 'end' })
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [talking])
  useEffect(() => {
    if (!talking) return
    const body = end.current?.closest('main')
    if (!body) return
    const on = () => (low.current = body.scrollHeight - body.scrollTop - body.clientHeight < 80)
    body.addEventListener('scroll', on, { passive: true })
    return () => body.removeEventListener('scroll', on)
  }, [talking])

  // 알림이 가리킨 말로 한 번만 옮겨 간다. 너무 오래된 말이면 그냥 맨 아래에서 연다
  const ready = room !== null
  useEffect(() => {
    if (!say || !ready) return
    const line = document.getElementById(`cm-${say}`)
    if (!line) return
    low.current = false
    line.scrollIntoView?.({ block: 'center' })
  }, [say, ready])

  const teen = room?.group.band === 'teen'
  const scope = !room ? 'CM4' : teen ? 'CMT2' : room.group.kind === 'all' ? 'CMG2' : 'CM4'
  if (!room)
    return (
      <Screen id={scope} head={<CmHead title="모임" onBack={props.onBack} />}>
        {Boolean(state.failed) && (
          <>
            <NoticeCard alert>{errorText(state.failed)}</NoticeCard>
            <button className="btn" data-testid={`${scope}-retry`} onClick={() => void state.reload()}>
              다시 해 보기
            </button>
          </>
        )}
      </Screen>
    )

  const name = roomName(room.group)
  const waiting = room.place !== null
  const canWrite =
    room.status === 'active' && !room.read_only && !room.closed && room.agreed && !room.paused && !waiting
  const toInput = () => window.setTimeout(() => document.getElementById(INPUT)?.focus(), 0)
  const tell = (e: unknown) => setNote({ text: errorText(e), alert: true })
  const back = () => setView(null)

  /** 붙일 것을 더해 보낸다. 거절되면 쓰던 글을 돌려놓고 한 줄로 알린다 */
  async function send(body: SayBody) {
    const to = aim
    const typed = body.text
    setNote(null)
    setAim(null)
    if (typed) setText('')
    low.current = true
    try {
      await state.say(
        {
          ...body,
          ...(to?.at === 'reply' ? { reply_to: to.id } : {}),
          ...(to?.at === 'question' ? { question_id: to.id } : {}),
        },
        to?.at === 'reply' ? { nickname: to.nickname, text: quoteText(to.text) } : null,
      )
      if (to?.at === 'question') void state.poll()
    } catch (e) {
      if (typed) setText((now) => now || typed)
      setAim(to)
      tell(e)
      if (e instanceof CmError && ['CMU0007', 'CMU0019', 'CMU0021'].includes(e.code)) void state.poll()
    }
  }
  async function submit() {
    const said = text.trim()
    if (!said || busy) return
    if (aim?.at !== 'edit') return send({ text: said })
    setBusy(true)
    try {
      await state.edit(aim.id, said)
      setAim(null)
      setText('')
      setNote(null)
    } catch (e) {
      tell(e)
    } finally {
      setBusy(false)
    }
  }
  async function light(on: boolean) {
    try {
      state.patch({ light: await setLight(id, on) })
      setNote(null)
    } catch (e) {
      tell(e)
    }
  }
  /** 답글의 원래 말 · 찾은 말 · 저장한 말로. 지금 화면에 없으면 앞뒤 말과 함께 따로 연다 */
  async function goTo(messageId: string) {
    const here = lines.some((m) => m.id === messageId)
    if (here) {
      setView(null)
      window.setTimeout(() => document.getElementById(`cm-${messageId}`)?.scrollIntoView?.({ block: 'center' }), 0)
      return
    }
    try {
      setView({ at: 'around', id: messageId, ...(await loadAround(id, messageId)) })
    } catch (e) {
      setView(null)
      tell(e)
    }
  }
  const write = (m?: { id: string; text: string }) => {
    setOver(null)
    setPanel(null)
    setView({ at: 'posts', start: { at: 'write', writing: m ? { from: { id: m.id, text: m.text } } : {} } })
  }
  const openNotice = (n: { id: string }) => setView({ at: 'posts', start: { at: 'notice', id: n.id } })
  /** 내 말에 온 부탁(CM4r). 말이 화면에 있으면 그 아래, 없으면 맨 아래 */
  const askCard = (a: (typeof room.asks)[number], here: boolean) => (
    <section key={a.message_id} className="cm-card cm-asked" data-testid="CM4r-card">
      <div>
        <p>
          <b>{a.nickname}</b> 님의 부탁: {here ? '위의 말' : `‘${a.text}’`}을 <b>글로 남겨 주세요</b>
        </p>
        <p className="cm-plain">나에게만 보여요. 내가 직접 올려야 글이 돼요</p>
      </div>
      <div className="btn-row">
        <button
          className="btn"
          data-testid="CM4r-no"
          onClick={() =>
            void declineAsk(id, a.message_id).then(
              () => state.patch({ asks: room.asks.filter((x) => x.message_id !== a.message_id) }),
              tell,
            )
          }
        >
          괜찮아요
        </button>
        <button
          className="btn primary"
          data-testid="CM4r-write"
          onClick={() => write({ id: a.message_id, text: a.text })}
        >
          글로 남기기
        </button>
      </div>
    </section>
  )
  const shown = new Set(lines.map((m) => m.id))
  const mineSaid = lines.filter(
    (m) => m.who && people[m.who]?.me && m.text && !m.gone && ['text', 'lived'].includes(m.kind),
  )
  const editIntro = async () => {
    try {
      const mine = await loadProfile()
      setOver(null)
      setView({ at: 'intro', mine })
    } catch (e) {
      setOver(null)
      tell(e)
    }
  }
  const guardSheet =
    over?.at === 'report' ? (
      <ReportSheet
        groupId={id}
        target={over.target}
        fold={room.report_fold}
        onClose={() => setOver(null)}
        done={(words) => {
          setOver(null)
          setNote({ text: words })
          void state.reload()
        }}
      />
    ) : over?.at === 'vote' ? (
      <VoteSheet
        groupId={id}
        person={over.person}
        votes={room.kick_votes}
        onClose={() => setOver(null)}
        done={(words) => {
          setOver(null)
          setNote({ text: words })
        }}
      />
    ) : null
  const personSheet =
    over?.at === 'person' ? (
      <PersonSheet
        groupId={id}
        personId={over.ref}
        onClose={() => setOver(null)}
        changed={state.reload}
        editMine={() => void editIntro()}
        votes={room.kick_votes}
        report={() => setOver({ at: 'report', target: { kind: 'person', id: over.ref } })}
        vote={canWrite ? (person) => setOver({ at: 'vote', person }) : undefined}
      />
    ) : (
      guardSheet
    )

  if (view)
    switch (view.at) {
      case 'search':
        return <SearchScreen room={room} onBack={back} go={(m) => void goTo(m)} />
      case 'saved':
        return <SavedScreen groupId={id} onBack={back} go={(m) => void goTo(m)} />
      case 'people':
        return (
          <>
            <PeopleScreen
              key={over ? 'open' : 'list'}
              room={room}
              onBack={back}
              onPerson={(ref) => setOver({ at: 'person', ref })}
              changed={state.reload}
            />
            {personSheet}
          </>
        )
      case 'lights':
        return room.light ? (
          <LightsScreen
            light={room.light}
            onBack={back}
            on={() => {
              back()
              void light(true)
            }}
            hide={() => {
              showLightRow(id, false)
              setLightOn(false)
              back()
            }}
          />
        ) : null
      case 'lived':
        return (
          <LivedScreen
            onBack={back}
            send={(code: LivedCode, said: string) => {
              low.current = true
              return state.say({ text: said, lived: code })
            }}
          />
        )
      case 'posts':
        return (
          <Experience
            group={{ id, name }}
            start={view.start}
            visitAsk={visitAsk}
            onBack={() => {
              back()
              void state.poll() // 글로 남긴 말의 부탁 카드가 사라진다
            }}
          />
        )
      case 'visit':
        return (
          <AskVisit
            seen={view.seen}
            onBack={back}
            done={() => {
              back()
              setNote({ text: '의사에게 물어볼 것에 담았어요' })
            }}
          />
        )
      case 'intro':
        return (
          <Intro
            mine={view.mine}
            onBack={back}
            joined={() => {
              back()
              void state.reload()
            }}
          />
        )
      case 'around':
        return (
          <>
            <Around
              name={name}
              view={view}
              tools={tools}
              onBack={back}
              onPerson={(ref) => setOver({ at: 'person', ref })}
            />
            {personSheet}
          </>
        )
    }

  const closed = waiting
    ? null
    : room.status === 'muted'
      ? '글쓰기가 잠깐 멈췄어요. 읽을 수는 있어요'
      : room.read_only
        ? '스무 살이 되어 읽기만 할 수 있어요. 어른 모임에서 만나요'
        : room.closed
          ? '운영팀이 이 모임을 닫았어요. 읽을 수는 있어요'
          : room.paused
            ? '운영팀이 대화방을 잠깐 멈췄어요'
            : null
  const bottom = waiting ? undefined : (
    <div className="cm-bottom">
      {note && (
        <div className="cm-bottom-note">
          <NoticeCard icon={note.alert ? 'info' : 'check'} alert={note.alert}>
            <b>{note.text}</b>
          </NoticeCard>
        </div>
      )}
      {closed ? (
        <p className="cm-closed" data-testid={`${scope}-closed`}>
          {closed}
        </p>
      ) : !room.agreed ? (
        <div className="cm-closed">
          모임 약속이 새로 바뀌었어요
          <button
            className="cm-pill"
            data-testid={`${scope}-agree-again`}
            onClick={() => props.swap({ at: 'entry', id })}
          >
            다시 읽기
          </button>
        </div>
      ) : (
        <>
          {aim && (
            <div className="cm-aim">
              <span className="cm-grow">
                {aim.at === 'edit'
                  ? '내 말 고치는 중'
                  : aim.at === 'question'
                    ? `오늘의 질문 · ${aim.text}`
                    : `${aim.nickname} · ${quoteText(aim.text)}`}
              </span>
              <button
                className="cm-tap"
                aria-label="그만두기"
                data-testid={`${scope}-aim-off`}
                onClick={() => {
                  if (aim.at === 'edit') setText('')
                  setAim(null)
                }}
              >
                ×
              </button>
            </div>
          )}
          <Composer
            id={INPUT}
            value={text}
            maxLength={TEXT_MAX}
            busy={busy}
            onChange={(v) => {
              setText(v)
              if (note) setNote(null)
            }}
            onSend={() => void submit()}
            onPlus={() => setPanel(panel === 'plus' || panel === 'starters' ? null : 'plus')}
            plusOpen={panel === 'plus' || panel === 'starters'}
            onEmoticon={() => setPanel(panel === 'stickers' ? null : 'stickers')}
            emoticonOpen={panel === 'stickers'}
          />
          {panel && (
            <RoomTools
              panel={panel}
              tools={tools}
              stage={room.stage}
              open={setPanel}
              starter={(t) => {
                setText(t)
                setPanel(null)
                toInput()
              }}
              sticker={(sid) => {
                countSticker(sid)
                void send({ sticker_id: sid })
              }}
              lived={() => {
                setPanel(null)
                setView({ at: 'lived' })
              }}
              write={() => (mineSaid.length ? setOver({ at: 'mine' }) : write())}
              askWrite={() => {
                setPanel(null)
                setNote({ text: '부탁할 말을 길게 눌러 주세요' })
              }}
            />
          )}
        </>
      )}
    </div>
  )
  const showLight = lightOn && room.light
  return (
    <>
      <Screen
        id={scope}
        className="cm-room"
        head={
          <>
            <RoomHead
              name={name}
              lead={teen ? '14~19살' : undefined}
              total={room.members}
              now={room.now}
              onBack={props.onBack}
              onSearch={() => !waiting && setView({ at: 'search' })}
              onSaved={() => !waiting && setView({ at: 'saved' })}
              onMenu={() => setOver({ at: 'drawer' })}
            />
            <GroupTabs on="talk" go={(tab) => tab === 'posts' && setView({ at: 'posts' })} />
            {room.notice && (
              <NoticeBar name={`${scope}-notice`} title={room.notice.title} onClick={() => openNotice(room.notice!)} />
            )}
            {showLight && !waiting && room.light?.mine && (
              <LightCard light={room.light} off={() => void light(false)} />
            )}
            <SafeLine>
              {teen
                ? '따로 만나자거나 연락처를 묻는 사람은 바로 신고해 주세요'
                : '약 · 치료는 의사와 상의해요. 돈 · 연락처를 묻는 사람은 신고해 주세요'}
            </SafeLine>
          </>
        }
        bottom={bottom}
      >
        {waiting ? (
          <section className="cm-card" data-testid="CM4-waiting">
            <h2>대화방을 기다리고 있어요 · {room.place}번째</h2>
            <p className="cm-plain">자리가 나면 먼저 기다린 분부터 들어가요 · 경험 나눔은 지금도 볼 수 있어요</p>
          </section>
        ) : (
          <div className="cm-flow">
            {room.more ? (
              <button
                className="cm-older"
                data-testid={`${scope}-older`}
                onClick={() => void state.older().catch(tell)}
              >
                앞의 대화 더 보기
              </button>
            ) : (
              <button className="cm-older" data-testid={`${scope}-older`} onClick={() => setView({ at: 'search' })}>
                <CmIcon name="search" size={14} />
                {room.show_days}일 전 대화 찾아보기 ›
              </button>
            )}
            <DailyCard
              question={room.question}
              light={showLight || null}
              canWrite={canWrite}
              onAnswer={() => {
                setAim({ at: 'question', id: room.question!.id, text: room.question!.text })
                toInput()
              }}
              onLight={() => setView({ at: 'lights' })}
            />
            <Flow
              state={state}
              tools={tools}
              onHold={(m) => setOver({ at: 'message', m })}
              onReactions={(m) => setOver({ at: 'reacted', id: m.id })}
              onPerson={(ref) => setOver({ at: 'person', ref })}
              onQuote={(m) => void goTo(m)}
              onAgain={(p) => void state.again(p).catch(tell)}
              onDrop={state.drop}
              under={(m) => room.asks.filter((a) => a.message_id === m).map((a) => askCard(a, true))}
            />
            {room.asks.filter((a) => !shown.has(a.message_id)).map((a) => askCard(a, false))}
            {(state.stale || Boolean(state.failed)) && (
              <Note>{state.failed ? errorText(state.failed) : '연결되면 새 이야기가 보여요'}</Note>
            )}
            <div ref={end} />
          </div>
        )}
      </Screen>
      {over?.at === 'drawer' && (
        <Drawer
          room={room}
          name={name}
          lightOn={lightOn}
          onClose={() => setOver(null)}
          notify={async (on) => {
            await setNotify(id, on)
            state.patch({ notify: on })
          }}
          showLight={(on) => {
            showLightRow(id, on)
            setLightOn(on)
          }}
          go={(to) => {
            if (to === 'intro') void editIntro()
            else if (to === 'team') {
              setOver(null)
              setView({ at: 'posts', start: { at: 'team', cat: null } })
            } else if (to === 'promise' && room.rule) {
              setOver(null)
              openNotice(room.rule)
            } else if (to === 'people') {
              setOver(null)
              setView({ at: 'people' })
            } else if (to === 'report') setOver({ at: 'report', target: { kind: 'group', id } })
            else setOver({ at: to })
          }}
        />
      )}
      {over?.at === 'promise' && <PromiseSheet room={room} onClose={() => setOver(null)} />}
      {over?.at === 'name' && <NameSheet id={id} onClose={() => setOver(null)} />}
      {over?.at === 'mine' && (
        <TestScope id="CM5w">
          <Sheet className="cm-sheet" title="어떤 말을 글로 남길까요?" onClose={() => setOver(null)}>
            <div>
              {mineSaid
                .slice(-MINE_MAX)
                .reverse()
                .map((m) => (
                  <ActionRow key={m.id} name="mine" title={m.text} onClick={() => write(m)} />
                ))}
              <ActionRow icon="pencil" name="new" title="새로 쓰기" onClick={() => write()} />
            </div>
          </Sheet>
        </TestScope>
      )}
      {over?.at === 'leave' && <LeaveSheet room={room} onClose={() => setOver(null)} left={props.onBack} />}
      {over?.at === 'reacted' && (
        <ReactedSheet
          groupId={id}
          messageId={over.id}
          onClose={() => setOver(null)}
          onPerson={(ref) => setOver({ at: 'person', ref })}
        />
      )}
      {over?.at === 'message' && (
        <MessageSheet
          groupId={id}
          m={over.m}
          who={over.m.who ? people[over.m.who] : undefined}
          state={state}
          canWrite={canWrite}
          onClose={() => setOver(null)}
          reply={() => {
            const { m } = over
            setAim({ at: 'reply', id: m.id, nickname: m.who ? people[m.who]?.nickname : '다나 운영팀', text: m.text })
            setOver(null)
            toInput()
          }}
          edit={() => {
            setAim({ at: 'edit', id: over.m.id })
            setText(over.m.text)
            setOver(null)
            toInput()
          }}
          reacted={() => setOver({ at: 'reacted', id: over.m.id })}
          write={() => write(over.m)}
          asked={() => setNote({ text: '부탁했어요' })}
          report={() => setOver({ at: 'report', target: { kind: 'message', id: over.m.id } })}
          vote={() => over.m.who && setOver({ at: 'vote', person: people[over.m.who] })}
          askVisit={
            visitAsk
              ? () => {
                  setView({ at: 'visit', seen: over.m.text })
                  setOver(null)
                }
              : undefined
          }
        />
      )}
      {personSheet}
    </>
  )
}

/** 찾은 말 · 저장한 말의 앞뒤. 읽기만 하고, 뒤로 가면 지금 대화다 */
function Around(props: {
  name: string
  view: Extract<View, { at: 'around' }>
  tools: Parameters<typeof Flow>[0]['tools']
  onBack: () => void
  onPerson: (ref: string) => void
}) {
  const { view } = props
  useEffect(() => {
    document.getElementById(`cm-${view.id}`)?.scrollIntoView?.({ block: 'center' })
  }, [view.id])
  return (
    <Screen
      id="CM4a"
      className="cm-room"
      head={<CmHead title={props.name} sub="앞뒤 대화" onBack={props.onBack} />}
      bottom={
        <div className="btn-row cm-foot">
          <button className="btn" data-testid="CM4a-now" onClick={props.onBack}>
            지금 대화로 가기
          </button>
        </div>
      }
    >
      <div className="cm-flow">
        <DayLine>찾은 말의 앞뒤예요</DayLine>
        <Flow
          state={{ lines: view.messages, people: view.people, pending: [] }}
          tools={props.tools}
          onPerson={props.onPerson}
          mark={view.id}
        />
      </div>
    </Screen>
  )
}
