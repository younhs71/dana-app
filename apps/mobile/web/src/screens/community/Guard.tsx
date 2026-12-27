import { useEffect, useState, type ReactNode } from 'react'
import { errorText, monthDay } from '../../data/community/api'
import {
  loadCase,
  reasonName,
  REASONS,
  report,
  STORY_MAX,
  tellStory,
  vote,
  type MyCase,
  type Reason,
  type Target,
} from '../../data/community/guard'
import { ActionRow, CmHead, FootButtons, Note, NoticeCard } from '../../ui/community/parts'
import { Chips, Screen, Sheet, TestScope, useGuide } from '../../ui/kit'
import { PickFoot } from './ConditionPick'
import type { CmNav } from './pages'
import { Experience, type Step } from './Posts'

const LACK = '까닭을 골라 주세요'
/** 까닭 여덟 가지를 고르는 시트의 틀(CM9p · CM10) */
function ReasonSheet(props: {
  title: ReactNode
  label: string
  main: string
  onClose: () => void
  send: (r: Reason) => Promise<void>
  children: ReactNode
}) {
  const [reason, setReason] = useState<Reason | null>(null)
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  const guide = useGuide(!reason, LACK, 'cm-reason', true)
  async function send() {
    if (guide.blocked() || busy) return
    setBusy(true)
    try {
      await props.send(reason!)
    } catch (e) {
      setWhy(errorText(e))
      setBusy(false)
    }
  }
  return (
    <Sheet className="cm-sheet" title="" label={props.label} onClose={props.onClose}>
      <h1 className="cm-ask big">{props.title}</h1>
      <Chips id="cm-reason" className="cm-chips" options={REASON_CHIPS} value={reason} onChange={setReason} />
      <NoticeCard>{props.children}</NoticeCard>
      {why && <NoticeCard alert>{why}</NoticeCard>}
      {guide.note}
      <FootButtons
        plain
        side={{ label: '그만두기', onClick: props.onClose }}
        main={{ label: props.main, onClick: () => void send() }}
      />
    </Sheet>
  )
}
const REASON_CHIPS = REASONS.map((r) => ({ value: r.id, label: r.label }))

/** 신고하기(APP-CM9p). 누가 했는지는 어디에도 안 보인다 */
export function ReportSheet(props: {
  groupId: string
  target: Target
  /** 접는 신고 수 */
  fold: number
  onClose: () => void
  /** 보낸 뒤 화면에 적을 한 줄 */
  done: (words: string, folded: boolean) => void
}) {
  const { target } = props
  const folds = target.kind !== 'person' && target.kind !== 'group'
  return (
    <TestScope id="CM9p">
      <ReasonSheet
        title="무엇이 문제인가요?"
        label="무엇이 문제인가요?"
        main="신고하기"
        onClose={props.onClose}
        send={async (reason) => {
          const { folded } = await report(props.groupId, target, reason)
          props.done(folded ? '신고했어요. 운영팀이 볼 때까지 접어 둘게요' : '신고했어요. 운영팀이 살펴볼게요', folded)
        }}
      >
        누가 신고했는지는 다른 사람에게 안 보여요
        <br />
        {folds ? (
          <>
            <b>{props.fold}명</b>이 신고한 말은 운영팀이 볼 때까지 접어 둬요
          </>
        ) : (
          '운영팀이 대화를 보고 정해요'
        )}
      </ReasonSheet>
    </TestScope>
  )
}

/** 내보내기 추천(APP-CM10) */
export function VoteSheet(props: {
  groupId: string
  person: { id: string; nickname: string }
  votes: number
  onClose: () => void
  done: (words: string) => void
}) {
  return (
    <TestScope id="CM10">
      <ReasonSheet
        title={
          <>
            {props.person.nickname} 님을
            <br />
            내보내자고 추천할까요?
          </>
        }
        label={`${props.person.nickname} 님을 내보내자고 추천할까요?`}
        main="추천하기"
        onClose={props.onClose}
        send={async (reason) => {
          await vote(props.groupId, props.person.id, reason)
          props.done('추천했어요. 운영팀이 대화를 보고 정해요')
        }}
      >
        누가 추천했는지는 다른 사람에게 안 보여요
        <br />
        <b>{props.votes}명</b>이 추천하면 글쓰기가 멈추고, <b>운영팀이 대화를 보고</b> 정해요
        <br />
        <small>까닭 없는 추천이면 추천한 사람이 한동안 추천을 못 해요</small>
      </ReasonSheet>
    </TestScope>
  )
}

const SAME = <Note>약 · 기록 · 가족 방은 그대로예요</Note>
/** 글쓰기가 멈춘 사람(APP-CM11) · 내보내진 사람(APP-CM11b)이 모임 줄을 누르면 */
export function Held(props: CmNav & { id: string }) {
  const { id } = props
  const [c, setC] = useState<MyCase | null>(null)
  const [why, setWhy] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [posts, setPosts] = useState<Step | null>(null)
  useEffect(() => {
    let live = true
    loadCase(id).then(
      (got) => live && setC(got),
      (e: unknown) => live && setWhy(errorText(e)),
    )
    return () => {
      live = false
    }
  }, [id])
  if (c && posts) return <Experience group={c.group} start={posts} visitAsk={false} onBack={() => setPosts(null)} />
  const muted = c?.status === 'muted'
  const said = text.trim()
  async function send() {
    if (busy) return
    setBusy(true)
    try {
      setC(await tellStory(id, said))
      setWhy('')
    } catch (e) {
      setWhy(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Screen
      id={c && !muted ? 'CM11b' : 'CM11'}
      head={<CmHead title={c?.group.name ?? '모임'} onBack={props.onBack} />}
      bottom={
        muted &&
        !c.told && (
          <PickFoot
            label="운영팀에 보내기"
            missing={!said}
            why="무슨 일이 있었는지 적어 주세요"
            focus="cm-story"
            onClick={() => void send()}
          />
        )
      }
    >
      {why && <NoticeCard alert>{why}</NoticeCard>}
      {c && muted && (
        <>
          <section className="cm-card">
            <h1 className="cm-ask big">
              글쓰기가
              <br />
              잠깐 멈췄어요
            </h1>
            <p className="cm-plain">
              여러 사람이 내보내기를 추천했어요.
              <br />
              운영팀이 대화를 보고 정할 때까지 읽기만 할 수 있어요.
            </p>
            {c.reason && (
              <NoticeCard>
                알려진 까닭: <b>{reasonName(c.reason)}</b>
              </NoticeCard>
            )}
          </section>
          {c.told ? (
            <section className="cm-card">
              <h2>내 이야기를 보냈어요</h2>
              <p className="cm-plain">운영팀이 대화와 함께 읽고 정해요</p>
            </section>
          ) : (
            <section className="cm-card">
              <h2>내 이야기 보내기</h2>
              <textarea
                id="cm-story"
                className="cm-text cm-grows"
                aria-label="내 이야기"
                data-testid="CM11-story"
                rows={3}
                maxLength={STORY_MAX}
                placeholder="무슨 일이 있었는지 적어 주세요. 운영팀만 봐요"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <p className="cm-plain">한 번 보낼 수 있어요</p>
            </section>
          )}
          <div className="cm-card go">
            <ActionRow name="read" title="대화 읽으러 가기" chevron onClick={() => props.open({ at: 'room', id })} />
          </div>
          {SAME}
        </>
      )}
      {c && !muted && (
        <>
          <section className="cm-card">
            <h1 className="cm-ask big">
              이 대화방에서
              <br />
              나가게 됐어요
            </h1>
            <p className="cm-plain">
              운영팀이 대화를 보고 정했어요.
              {c.reason && (
                <>
                  <br />
                  까닭: {reasonName(c.reason)}
                </>
              )}
            </p>
            <NoticeCard>
              {c.date ? (
                <>
                  <b>{monthDay(c.date)}</b>부터 다시 들어올 수 있어요
                </>
              ) : (
                '다시 들어올 수 없어요'
              )}
            </NoticeCard>
          </section>
          <section className="cm-card">
            <h2>잘못됐나요?</h2>
            <button
              className="btn"
              data-testid="CM11b-review"
              onClick={() => setPosts({ at: 'team', cat: 'cm_review' })}
            >
              운영팀에 다시 봐 달라고 하기
            </button>
          </section>
          {c.status === 'removed' && (
            <div className="cm-card go">
              <ActionRow name="posts" title="경험 나눔 보기" chevron onClick={() => setPosts({ at: 'list' })} />
            </div>
          )}
          {SAME}
        </>
      )}
    </Screen>
  )
}
