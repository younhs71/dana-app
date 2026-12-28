import { useCallback, useEffect, useRef, useState } from 'react'
import { localDay } from '../../app/time'
import { errorText } from '../../data/community/api'
import {
  hideWriter,
  loadPosts,
  savedPosts,
  searchPosts,
  TOPICS,
  topicName,
  type PostLine,
  type PostPage,
  type Topic,
} from '../../data/community/posts'
import { CmIcon } from '../../ui/community/icons'
import { CmHead, FootButtons, NoticeBar, NoticeCard, personTag, PostCard, SearchBox } from '../../ui/community/parts'
import { Chips, Screen } from '../../ui/kit'
import { AskView } from '../Help'
import { AskTeam, type TeamCat } from './AskTeam'
import { AskVisit } from './AskVisit'
import { NoticeView } from './Digest'
import { dayWords } from './Flow'
import { PostView } from './PostView'
import { WritePost, type Writing } from './Write'

/** 경험 나눔 안의 화면 */
export type Step =
  | { at: 'list' | 'search' | 'saved' }
  | { at: 'item'; id: string; title: string }
  | { at: 'post'; id: string; help?: boolean }
  | { at: 'write'; writing: Writing }
  | { at: 'notice'; id: string }
  | { at: 'team'; cat: TeamCat | null }
  | { at: 'sent'; id: string }
  | { at: 'visit'; seen: string }

/**
 * 경험 나눔과 거기서 이어지는 화면(APP-CM6 · CM7 · CM12 · CME3 · CM8q). start에서 열려 거기서 뒤로 가면 onBack.
 * 대화방 위에 겹쳐 열리고, 내보내진 사람은 대화방 없이 이것만 연다.
 */
export function Experience(props: {
  group: { id: string; name: string }
  start?: Step
  visitAsk: boolean
  onBack: () => void
}) {
  const { group } = props
  const [steps, setSteps] = useState<Step[]>([props.start ?? { at: 'list' }])
  const [topic, setTopic] = useState<Topic | null>(null)
  const [note, setNote] = useState('')
  const [undo, setUndo] = useState<string | null>(null)
  const go = (s: Step) => {
    setNote('')
    setUndo(null)
    setSteps((old) => [...old, s])
  }
  const swap = (s: Step) => setSteps((old) => [...old.slice(0, -1), s])
  const back = () => (steps.length > 1 ? setSteps((old) => old.slice(0, -1)) : props.onBack())
  const step = steps[steps.length - 1]
  const done = note && (
    <NoticeCard icon="check">
      <span className="cm-line">
        <b className="cm-grow">{note}</b>
        {undo && (
          <button
            className="cm-pill line"
            data-testid="CM6-undo"
            onClick={async () => {
              try {
                await hideWriter(group.id, undo, false)
                setNote('')
              } catch (e) {
                setNote(errorText(e))
              }
              setUndo(null)
            }}
          >
            되돌리기
          </button>
        )}
      </span>
    </NoticeCard>
  )
  const visit = props.visitAsk ? (seen: string) => go({ at: 'visit', seen }) : undefined
  switch (step.at) {
    case 'list':
      return (
        <PostList
          key={undo ? 'hidden' : 'list'}
          gid={group.id}
          topic={topic}
          setTopic={setTopic}
          go={go}
          note={done}
          onBack={back}
        />
      )
    case 'item':
      return <ItemPosts gid={group.id} step={step} go={go} onBack={back} />
    case 'saved':
      return <SavedPosts gid={group.id} go={go} onBack={back} />
    case 'search':
      return <SearchPosts gid={group.id} go={go} onBack={back} />
    case 'post':
      return (
        <PostView
          gid={group.id}
          id={step.id}
          help={step.help}
          note={done}
          visit={visit}
          edit={(p) => go({ at: 'write', writing: { edit: p } })}
          onBack={back}
          left={(words, hidden) => {
            back()
            setNote(words)
            setUndo(hidden ?? null)
          }}
        />
      )
    case 'write':
      return (
        <WritePost
          gid={group.id}
          writing={step.writing}
          onBack={back}
          posted={(p) => {
            if (step.writing.edit) return back()
            swap({ at: 'post', id: p.id, help: p.help })
          }}
        />
      )
    case 'notice':
      return (
        <NoticeView
          gid={group.id}
          id={step.id}
          onBack={back}
          posts={(item) => go({ at: 'item', id: item.id, title: item.title })}
          guide={(id) => go({ at: 'notice', id })}
          visit={visit}
          note={done}
          fix={() => go({ at: 'team', cat: 'cm_wrong' })}
        />
      )
    case 'team':
      return <AskTeam group={group} cat={step.cat} onBack={back} sent={(t) => swap({ at: 'sent', id: t.id })} />
    case 'sent':
      return <AskView id={step.id} onBack={back} alarm={back} />
    case 'visit':
      return (
        <AskVisit
          seen={step.seen}
          onBack={back}
          done={() => {
            back()
            setNote('의사에게 물어볼 것에 담았어요')
          }}
        />
      )
  }
}

/** '학교와 직장 · 가족 · 치료 중'. 다른 묶음의 글이 섞이면 묶음 이름도 적는다 */
function tags(p: PostLine, board: boolean): string {
  return [topicName(p.topic), board && p.board, personTag(p), p.condition, p.stage].filter(Boolean).join(' · ')
}
function Cards(props: { posts: PostLine[]; board: boolean; go: (s: Step) => void }) {
  return props.posts.map((p) => (
    <PostCard
      key={p.id}
      tags={tags(p, props.board)}
      title={p.title}
      preview={p.excerpt}
      meta={`도움이 됐어요 ${p.counts.helped} · 나도 해 봤어요 ${p.counts.tried} · 댓글 ${p.comments}`}
      mark={p.picked ? 'picked' : p.audience === 'patient' ? 'patients' : undefined}
      onClick={() => props.go({ at: 'post', id: p.id })}
    />
  ))
}

/** 쪽마다 이어 받는 목록. 고른 것이 바뀌면 처음부터 받고, 늦게 온 답은 버린다 */
function usePages(load: (skip: number) => Promise<PostPage>) {
  const [page, setPage] = useState<PostPage | null>(null)
  const [why, setWhy] = useState('')
  const turn = useRef(0)
  const get = useCallback(
    async (skip: number) => {
      const mine = ++turn.current
      try {
        const got = await load(skip)
        if (mine !== turn.current) return
        setWhy('')
        setPage((old) => {
          if (!skip || !old) return got
          const seen = new Set(old.posts.map((p) => p.id))
          return { ...old, more: got.more, posts: [...old.posts, ...got.posts.filter((p) => !seen.has(p.id))] }
        })
      } catch (e) {
        if (mine === turn.current) setWhy(errorText(e))
      }
    },
    [load],
  )
  useEffect(() => {
    const last = turn
    void get(0)
    return () => {
      last.current++
    }
  }, [get])
  // 운영팀이 고른 글은 쪽을 셀 때 들지 않는다
  const more = () => get((page?.posts ?? []).filter((p) => !p.picked).length)
  return { page, why, more, again: () => get(0) }
}
type Pages = ReturnType<typeof usePages>
function Tail(props: { pages: Pages; empty: string }) {
  const { page, why, more, again } = props.pages
  if (why)
    return (
      <>
        <NoticeCard alert>{why}</NoticeCard>
        <button className="btn" data-testid="CM6-retry" onClick={() => void again()}>
          다시 해 보기
        </button>
      </>
    )
  if (page?.more)
    return (
      <button className="cm-older" data-testid="CM6-more" onClick={() => void more()}>
        더 보기
      </button>
    )
  return page && !page.posts.length ? <p className="cm-empty">{props.empty}</p> : null
}

const MINE = 'mine'
/** 경험 나눔 목록(APP-CM6) */
function PostList(props: {
  gid: string
  topic: Topic | null
  setTopic: (t: Topic | null) => void
  go: (s: Step) => void
  note: React.ReactNode
  onBack: () => void
}) {
  const { gid, topic, go } = props
  const pages = usePages(useCallback((skip) => loadPosts(gid, { topic, skip }), [gid, topic]))
  const { page } = pages
  const [why, setWhy] = useState('')
  return (
    <Screen
      id="CM6"
      head={
        <CmHead
          title="경험 나눔"
          sub={page?.board ? `${page.board} · 겪은 이야기를 나눠요` : '겪은 이야기를 나눠요'}
          onBack={props.onBack}
          right={
            <div className="cm-head-tools">
              <button
                className="cm-tap"
                aria-label="글 찾기"
                data-testid="CM6-search"
                onClick={() => go({ at: 'search' })}
              >
                <CmIcon name="search" size={22} />
              </button>
              <button
                className="cm-tap"
                aria-label="저장한 글"
                data-testid="CM6-saved"
                onClick={() => go({ at: 'saved' })}
              >
                <CmIcon name="bookmark" size={22} />
              </button>
            </div>
          }
        />
      }
      bottom={
        page?.can_write && (
          <FootButtons
            main={{
              label: '겪은 이야기 쓰기',
              onClick: () =>
                page.write_days
                  ? setWhy(`들어온 지 ${page.write_days}일이 지나면 쓸 수 있어요`)
                  : go({ at: 'write', writing: {} }),
            }}
          />
        )
      }
    >
      <Chips
        className="cm-chips cm-topics"
        options={[{ value: MINE, label: '내 묶음' }, ...TOPICS.map((t) => ({ value: t.id, label: t.short }))]}
        value={topic ?? MINE}
        onChange={(v) => props.setTopic(v === MINE ? null : (v as Topic))}
      />
      {why && <NoticeCard alert>{why}</NoticeCard>}
      {props.note}
      {page?.notice && (
        <NoticeBar
          name="CM6-notice"
          boxed
          title={page.notice.title}
          onClick={() => go({ at: 'notice', id: page.notice!.id })}
        />
      )}
      {page?.digest && (
        <button
          className="cm-post strong"
          data-testid="CM6-digest"
          onClick={() => go({ at: 'notice', id: page.digest!.id })}
        >
          <small>다나 운영팀 · 모아 보기</small>
          <b className="cm-title">{page.digest.title}</b>
          <span className="cm-preview">
            겪은 이야기 {page.digest.posts}편을 모았어요 · {dayWords(localDay(page.digest.at))} 고침
          </span>
        </button>
      )}
      {page && <Cards posts={page.posts} board={topic !== null} go={go} />}
      <Tail pages={pages} empty="아직 올라온 이야기가 없어요" />
      {page && <p className="cm-plain">고른 묶음의 글이 먼저 보여요 · 주제를 누르면 다른 묶음의 글도 보여요</p>}
    </Screen>
  )
}

/** 모아 보기 한 줄의 원래 글들 */
function ItemPosts(props: {
  gid: string
  step: { id: string; title: string }
  go: (s: Step) => void
  onBack: () => void
}) {
  const { gid, step } = props
  const pages = usePages(useCallback((skip) => loadPosts(gid, { item: step.id, skip }), [gid, step.id]))
  return (
    <Screen id="CM6i" head={<CmHead title="겪은 이야기" sub={step.title} onBack={props.onBack} />}>
      {pages.page && <Cards posts={pages.page.posts} board go={props.go} />}
      <Tail pages={pages} empty="지금 볼 수 있는 이야기가 없어요" />
    </Screen>
  )
}

function SavedPosts(props: { gid: string; go: (s: Step) => void; onBack: () => void }) {
  const { gid } = props
  const pages = usePages(useCallback(() => savedPosts(gid), [gid]))
  return (
    <Screen id="CM6b" head={<CmHead title="저장한 글" sub="나만 봐요" onBack={props.onBack} />}>
      {pages.page && <Cards posts={pages.page.posts} board go={props.go} />}
      <Tail pages={pages} empty="글에서 저장을 누르면 여기 모여요" />
    </Screen>
  )
}

const WAIT_MS = 400
/** 글 찾기. 찾는 말은 어디에도 남기지 않는다 */
function SearchPosts(props: { gid: string; go: (s: Step) => void; onBack: () => void }) {
  const { gid } = props
  const [word, setWord] = useState('')
  const [found, setFound] = useState<PostLine[] | null>(null)
  const [why, setWhy] = useState('')
  const short = word.replace(/\s/g, '').length < 2
  useEffect(() => {
    let live = true
    setFound(null)
    setWhy('')
    if (short) return
    const t = window.setTimeout(() => {
      searchPosts(gid, word.trim()).then(
        (f) => live && setFound(f.posts),
        (e: unknown) => live && setWhy(errorText(e)),
      )
    }, WAIT_MS)
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [gid, word, short])
  return (
    <Screen id="CM6s" head={<CmHead title="글 찾기" sub="모든 묶음에서 찾아요" onBack={props.onBack} />}>
      <SearchBox label="경험 나눔에서 찾을 말" value={word} onChange={setWord} max={40} autoFocus clear />
      {why && <NoticeCard alert>{why}</NoticeCard>}
      {found && <Cards posts={found} board go={props.go} />}
      {found && !found.length && <p className="cm-empty">찾은 글이 없어요</p>}
      {short && <p className="cm-empty">두 글자 이상 적으면 찾아요</p>}
    </Screen>
  )
}
