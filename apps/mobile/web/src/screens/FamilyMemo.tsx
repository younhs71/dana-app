import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { nameOf, useApp, useRows, useWriterName } from '../app/context'
import { nowDate } from '../app/clock'
import { josa } from '../app/josa'
import { roomName } from '../app/rooms'
import { hhmm, localDay } from '../app/time'
import {
  addMemoComment,
  editMemo,
  keepMemo,
  keptMemo,
  likeMemoComment,
  listMemos,
  loadMemo,
  MEMO_BODY_MAX,
  MEMO_COMMENT_MAX,
  MEMO_TITLE_MAX,
  MEMO_TOPICS,
  memoErrorText,
  memoNews,
  memoTopic,
  readMemos,
  removeMemo,
  removeMemoComment,
  writeMemo,
  type MemoCard,
  type MemoComment,
  type MemoDraft,
  type MemoFull,
  type MemoLine,
  type MemoNews,
  type MemoTopic,
} from '../data/familyMemo'
import { newId } from '../data/store'
import { CmIcon } from '../ui/community/icons'
import { ActionRow, CmHead, FootButtons, NoticeCard, PostCard, SafeLine } from '../ui/community/parts'
import { Composer, useHold } from '../ui/community/talk'
import { faceOf, PersonFace } from '../ui/faces'
import { Chips, Screen, Sheet, TestScope } from '../ui/kit'
import { AskVisit } from './community/AskVisit'
import { PickFoot } from './community/ConditionPick'
import { ago, ordered } from './community/PostView'

/**
 * 환자 방의 '가족 메모'(와이어프레임 B4 v4.139 FM1~FM3 · 명세 v4.160).
 * 대화방(ChatRoom · KidRoom)이 useFamilyMemo를 들고, 탭 · 목록 · 대화 가운데 줄을 제 화면 안에 그린다.
 * 쓰기 · 보기는 방 위에 겹치는 화면이라 pages가 있으면 방 대신 MemoPages를 그린다.
 */
type Said = { id: string; who: string; at: unknown; text: string }
type Page =
  | { at: 'write'; from?: Said }
  | { at: 'edit'; memo: MemoFull }
  | { at: 'view'; id: string }
  | { at: 'visit'; seen: string }
type Loaded = { memos: MemoCard[]; more: boolean }
/** 방이 열려 있는 동안 새 메모가 있는지 다시 묻는 사이 */
const ASK_AGAIN_MS = 15_000

export function useFamilyMemo(o: {
  person: string | null
  /** 가족 메모가 있는 폰인가(어르신 화면은 아니다) */
  on: boolean
  /** 늘 탭을 보이나(보호자 · 가족이 연결된 환자). 아니면 남은 메모가 있을 때만 */
  always: boolean
}) {
  const { tick } = useApp()
  const person = o.on ? o.person : null
  const [news, setNews] = useState<MemoNews | null>(null)
  const [tab, setTab] = useState<'talk' | 'memo'>('talk')
  const [pages, setPages] = useState<Page[]>([])
  const [held, setHeld] = useState<Said | null>(null)
  const [topic, setTopic] = useState<MemoTopic | null>(null)
  const [list, setList] = useState<Loaded | null>(null)
  const scroll = useRef(0)
  const asked = useRef(0)
  const live = useRef<string | null>(null)
  const ask = useCallback(() => {
    if (!person) return
    asked.current = performance.now()
    memoNews(person).then(
      (n) => live.current === person && setNews(n),
      () => undefined, // 연결이 없으면 전에 받은 줄 그대로
    )
  }, [person])
  useEffect(() => {
    live.current = person
    setNews(null)
    setTab('talk')
    setPages([])
    setHeld(null)
    setTopic(null)
    setList(null)
    ask()
    return () => {
      live.current = null
    }
  }, [person, ask])
  useEffect(() => {
    if (performance.now() - asked.current > ASK_AGAIN_MS) ask()
  }, [tick, ask])
  const shown = Boolean(person) && (o.always || Boolean(news?.lines.length))
  return {
    person: person ?? '',
    shown,
    tab: shown ? tab : ('talk' as const),
    setTab: (t: 'talk' | 'memo') => {
      scroll.current = 0
      setTab(t)
    },
    unread: news?.unread ?? 0,
    /** 목록을 보았다 */
    seen: useCallback(() => {
      setNews((n) => n && { ...n, unread: 0 })
      if (person) readMemos(person).catch(() => undefined)
    }, [person]),
    lines: shown ? (news?.lines ?? []) : [],
    ask,
    pages,
    open: (p: Page) => setPages((old) => [...old, p]),
    swap: (p: Page) => setPages((old) => [...old.slice(0, -1), p]),
    back: () => setPages((old) => old.slice(0, -1)),
    held,
    /** 사람 말을 길게 눌렀을 때. 탭이 없는 폰에서는 없다 */
    hold: shown ? setHeld : undefined,
    drop: () => setHeld(null),
    topic,
    setTopic: (t: MemoTopic | null) => {
      setTopic(t)
      setList(null)
    },
    list,
    setList,
    scroll,
  }
}
export type FamilyMemoState = ReturnType<typeof useFamilyMemo>

/** '하늘이와 연결된 가족만 봐요' */
function useOnly(person: string): string {
  const app = useApp()
  const name = nameOf(app.persons, person) || '환자'
  return `${person === app.me ? '나와' : josa(name, '와')} 연결된 가족만 봐요`
}

/** 방 머리 아래 [대화 | 가족 메모] */
export function MemoTabs(props: { memo: FamilyMemoState }) {
  const { memo } = props
  if (!memo.shown) return null
  const tabs = [
    ['talk', '대화'],
    ['memo', '가족 메모'],
  ] as const
  return (
    <nav className="cm-tabs" aria-label="방 안 이동">
      {tabs.map(([tab, label]) => (
        <button
          key={tab}
          aria-current={tab === memo.tab ? 'page' : undefined}
          data-testid={`FM1-tab-${tab}`}
          onClick={() => memo.setTab(tab)}
        >
          {label}
          {tab === 'memo' && memo.tab !== 'memo' && memo.unread > 0 && (
            <span className="unread fm-n" aria-label={`새 메모 ${memo.unread}개`}>
              {memo.unread > 99 ? '99+' : memo.unread}
            </span>
          )}
        </button>
      ))}
    </nav>
  )
}

/** 대화 가운데 줄: '9:20 가족 메모 남김 · 제목 · 엄마 ›' */
export function memoItems(memo: FamilyMemoState, since: string, me: string | null, writer: (id: string) => string) {
  return memo.lines
    .filter((l) => localDay(l.at) >= since)
    .map((l) => ({
      at: Date.parse(l.at) || 0,
      day: localDay(l.at),
      key: `memo-${l.id}`,
      node: (
        <Line line={l} by={l.writer === me ? '' : writer(l.writer)} go={() => memo.open({ at: 'view', id: l.id })} />
      ),
    }))
}
function Line(props: { line: MemoLine; by: string; go: () => void }) {
  return (
    <button className="pill-note fm-line" data-testid="C2-memo-line" onClick={props.go}>
      <span>
        {hhmm(props.line.at)} 가족 메모 남김 · {props.line.title}
        {props.by && ` · ${props.by}`} ›
      </span>
    </button>
  )
}

/** 사람이 쓴 말풍선. 길게 누르면 FM1h — 길게 누를 수 없는 사람을 위해 같은 일을 하는 숨은 버튼을 함께 둔다 */
export function SaidBubble(props: { className: string; said: Said; hold?: (s: Said) => void; children: ReactNode }) {
  const { hold, said } = props
  const open = hold && (() => hold(said))
  const press = useHold(open)
  return (
    <div className={open ? `${props.className} fm-said` : props.className} {...press}>
      {props.children}
      {open && (
        <button className="cm-hidden" onClick={open}>
          이 말에 할 수 있는 것
        </button>
      )}
    </div>
  )
}

/** FM1h 말을 길게 눌렀을 때 */
export function HeldSheet(props: { memo: FamilyMemoState }) {
  const { held, drop, open } = props.memo
  const [why, setWhy] = useState('')
  if (!held) return null
  const close = () => {
    setWhy('')
    drop()
  }
  return (
    <TestScope id="FM1h">
      <Sheet className="cm-sheet" title="" label="이 말에 할 수 있는 것" screenId="FM1h" onClose={close}>
        <div className="fm-quote">
          <small>
            {held.who} · {hhmm(String(held.at ?? ''))}
          </small>
          <p>{held.text}</p>
        </div>
        {why && <NoticeCard alert>{why}</NoticeCard>}
        <div>
          <ActionRow
            icon="book"
            name="memo"
            title="가족 메모로 남기기"
            sub="이 말을 그대로 옮겨서 쓰기 시작해요"
            onClick={() => {
              close()
              open({ at: 'write', from: held })
            }}
          />
          <ActionRow
            icon="copy"
            name="copy"
            title="복사"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(held.text)
                close()
              } catch {
                setWhy('복사하지 못했어요')
              }
            }}
          />
        </div>
      </Sheet>
    </TestScope>
  )
}

/** '오늘' · '12월 5일' */
const cardDay = (at: string) => (localDay(at) === localDay(nowDate()) ? '오늘' : ago(at, true))

/** 가족 메모 탭의 안내 한 줄(방 머리 아래) */
export function MemoSafe(props: { memo: FamilyMemoState }) {
  return <SafeLine>{useOnly(props.memo.person)} · 모임에는 보이지 않아요</SafeLine>
}
/** FM1 아래 버튼 */
export function MemoFoot(props: { memo: FamilyMemoState }) {
  return <FootButtons main={{ label: '가족 메모 쓰기', onClick: () => props.memo.open({ at: 'write' }) }} />
}

/** FM1 목록(가족 메모 탭의 본문) */
export function MemoList(props: { memo: FamilyMemoState }) {
  const { person, topic, list, setList, unread, seen, scroll } = props.memo
  const writer = useWriterName(person)
  const [why, setWhy] = useState('')
  const turn = useRef(0)
  const box = useRef<HTMLDivElement>(null)
  const had = useRef(0)
  had.current = list?.memos.length ?? 0
  /** 처음부터 다시 받는다. 더 보기로 늘려 둔 만큼은 그대로 늘린다 */
  const load = useCallback(
    async (want: number) => {
      const mine = ++turn.current
      try {
        let memos: MemoCard[] = []
        let more = true
        while (more && (!memos.length || memos.length < want)) {
          const got = await listMemos(person, topic, memos.length)
          if (mine !== turn.current) return
          const ids = new Set(memos.map((m) => m.id))
          const fresh = got.memos.filter((m) => !ids.has(m.id))
          memos = [...memos, ...fresh]
          more = got.more && fresh.length > 0
        }
        setWhy('')
        setList({ memos, more })
      } catch (e) {
        if (mine === turn.current) setWhy(memoErrorText(e))
      }
    },
    [person, topic, setList],
  )
  useEffect(() => {
    const last = turn
    void load(had.current)
    return () => {
      last.current++
    }
  }, [load])
  // 탭을 열면 읽음. 보고 있는 동안 새 메모가 오면 목록도 다시 받는다
  const first = useRef(true)
  useEffect(() => {
    if (!first.current && !unread) return
    if (!first.current) void load(had.current)
    first.current = false
    seen()
  }, [unread, seen, load])
  // 메모를 보고 돌아오면 보던 자리로
  useEffect(() => {
    const body = box.current?.closest('.body')
    if (!body) return
    body.scrollTop = scroll.current
    const keep = () => {
      scroll.current = body.scrollTop
    }
    body.addEventListener('scroll', keep)
    return () => body.removeEventListener('scroll', keep)
  }, [scroll])
  const empty = list && !list.memos.length
  return (
    <div className="fm-list" ref={box} data-testid="FM1-list">
      {(!empty || topic) && !(why && !list) && (
        <Chips
          name="topic"
          className="cm-chips"
          options={[
            { value: 'all', label: '전체' },
            ...MEMO_TOPICS.map((t) => ({ value: t.id as string, label: t.short })),
          ]}
          value={topic ?? 'all'}
          onChange={(v) => props.memo.setTopic(v === 'all' ? null : (v as MemoTopic))}
        />
      )}
      {why && (
        <>
          <NoticeCard alert>{why}</NoticeCard>
          <button className="btn" data-testid="FM1-retry" onClick={() => void load(had.current)}>
            다시 보기
          </button>
        </>
      )}
      {list?.memos.map((m) => (
        <PostCard
          key={m.id}
          tags={`${memoTopic(m.topic)} · ${writer(m.writer)}`}
          title={m.title}
          preview={m.excerpt}
          meta={`${cardDay(m.at)} · 댓글 ${m.comments}`}
          onClick={() => props.memo.open({ at: 'view', id: m.id })}
        />
      ))}
      {list?.more && (
        <button className="cm-older" data-testid="FM1-more" onClick={() => void load(had.current + 1)}>
          더 보기
        </button>
      )}
      {empty &&
        !why &&
        (topic ? (
          <p className="cm-empty">이 종류로 남긴 메모가 없어요</p>
        ) : (
          <div className="fm-none" data-testid="FM1e">
            <b>아직 남긴 메모가 없어요</b>
            <p>병원에서 들은 말, 잘 먹은 음식처럼 다시 찾아볼 것을 남겨 두세요</p>
          </div>
        ))}
    </div>
  )
}

/** 방 위에 겹쳐 열린 화면(FM2 · FM3 · CMG4q) */
export function MemoPages(props: { memo: FamilyMemoState; canAsk: boolean }) {
  const { memo } = props
  const page = memo.pages[memo.pages.length - 1]
  const [told, setTold] = useState('')
  if (!page) return null
  switch (page.at) {
    case 'write':
    case 'edit':
      return (
        <WriteMemo
          key={page.at}
          person={memo.person}
          from={page.at === 'write' ? page.from : undefined}
          edit={page.at === 'edit' ? page.memo : undefined}
          onBack={memo.back}
          done={(m) => {
            memo.ask()
            if (page.at === 'edit') return memo.back()
            memo.swap({ at: 'view', id: m.id })
          }}
        />
      )
    case 'view':
      return (
        <MemoView
          key={page.id}
          person={memo.person}
          id={page.id}
          told={told}
          onBack={() => {
            setTold('')
            memo.back()
          }}
          edit={(m) => memo.open({ at: 'edit', memo: m })}
          visit={props.canAsk ? (seen) => memo.open({ at: 'visit', seen }) : undefined}
          removed={() => {
            memo.ask()
            memo.back()
          }}
        />
      )
    case 'visit':
      return (
        <AskVisit
          seen={page.seen}
          from="가족 메모에서 본 말"
          person={memo.person}
          onBack={memo.back}
          done={() => {
            setTold('의사에게 물어볼 것에 담았어요')
            memo.back()
          }}
        />
      )
  }
}

/** FM2 쓰기 · 고치기. 쓰다 만 새 글은 이 폰에만 남는다 */
function WriteMemo(props: {
  person: string
  from?: Said
  edit?: MemoFull
  onBack: () => void
  done: (m: MemoFull) => void
}) {
  const { person, edit } = props
  const from = props.from?.id ?? null
  const only = useOnly(person)
  const [id] = useState(() => edit?.id ?? newId())
  const [d, setD] = useState<MemoDraft>(() =>
    edit
      ? { topic: edit.topic, title: edit.title, body: edit.body }
      : (keptMemo(person, from) ?? {
          topic: null,
          title: '',
          body: (props.from?.text ?? '').slice(0, MEMO_BODY_MAX),
        }),
  )
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  const put = (next: Partial<MemoDraft>) => {
    const now = { ...d, ...next }
    setD(now)
    setWhy('')
    if (!edit) keepMemo(person, from, now)
  }
  const [lack, focus] = !d.topic
    ? ['어떤 이야기인지 골라 주세요', 'fm-topic']
    : !d.title.trim()
      ? ['제목을 적어 주세요', 'fm-title']
      : !d.body.trim()
        ? ['내용을 적어 주세요', 'fm-body']
        : ['', undefined]
  async function submit() {
    if (busy) return
    setBusy(true)
    try {
      const m = edit ? await editMemo(person, id, d) : await writeMemo(person, id, d)
      if (!edit) keepMemo(person, from, null)
      props.done(m)
    } catch (e) {
      setWhy(memoErrorText(e, true))
      setBusy(false)
    }
  }
  return (
    <Screen
      id="FM2"
      head={<CmHead title={edit ? '가족 메모 고치기' : '가족 메모 쓰기'} sub={only} onBack={props.onBack} />}
      bottom={
        <PickFoot
          label={edit ? '고쳐서 남기기' : '남기기'}
          missing={Boolean(lack)}
          why={lack}
          focus={focus}
          onClick={() => void submit()}
        />
      }
    >
      {why && <NoticeCard alert>{why}</NoticeCard>}
      <h2 className="cm-sub-head">어떤 이야기인가요?</h2>
      <Chips
        id="fm-topic"
        name="topic"
        className="cm-chips"
        options={MEMO_TOPICS.map((t) => ({ value: t.id, label: t.short }))}
        value={d.topic}
        onChange={(topic) => put({ topic })}
      />
      <label className="cm-cell">
        제목
        <input
          id="fm-title"
          className="cm-text"
          data-testid="FM2-title"
          maxLength={MEMO_TITLE_MAX}
          autoComplete="off"
          placeholder="한 줄로 적어 주세요"
          value={d.title}
          onChange={(e) => put({ title: e.target.value })}
        />
      </label>
      <label className="cm-cell">
        내용
        <textarea
          id="fm-body"
          className="cm-text cm-textarea fm-write"
          data-testid="FM2-body"
          maxLength={MEMO_BODY_MAX}
          placeholder="나중에 다시 볼 수 있게 적어 주세요"
          value={d.body}
          onChange={(e) => put({ body: e.target.value })}
        />
      </label>
    </Screen>
  )
}

const INPUT = 'fm-reply'
/** FM3 보기 · 댓글 */
function MemoView(props: {
  person: string
  id: string
  told: string
  onBack: () => void
  edit: (m: MemoFull) => void
  visit?: (seen: string) => void
  removed: () => void
}) {
  const { person, id } = props
  const app = useApp()
  const writer = useWriterName(person)
  const links = useRows('care_link', { person_id: person })
  const [m, setM] = useState<MemoFull | null>(null)
  const [why, setWhy] = useState('')
  const [text, setText] = useState('')
  const [to, setTo] = useState<MemoComment | null>(null)
  const [busy, setBusy] = useState(false)
  const [sheet, setSheet] = useState<'menu' | 'remove' | null>(null)
  useEffect(() => {
    let live = true
    loadMemo(person, id).then(
      (got) => live && setM(got),
      (e: unknown) => live && setWhy(memoErrorText(e)),
    )
    return () => {
      live = false
    }
  }, [person, id])
  const run = async (fn: () => Promise<MemoFull | void>) => {
    if (busy) return
    setBusy(true)
    setWhy('')
    try {
      const got = await fn()
      if (got) setM(got)
    } catch (e) {
      setWhy(memoErrorText(e, true))
    } finally {
      setBusy(false)
    }
  }
  const send = () =>
    run(async () => {
      const c = { id: newId(), text: text.trim(), ...(to ? { parent: to.id } : {}) }
      const got = await addMemoComment(person, id, c)
      setText('')
      setTo(null)
      return got
    })
  const face = (who: string) => (
    <PersonFace
      person={who}
      face={links.some((l) => l.guardian_id === who && who !== person) ? faceOf(links, person, who) : undefined}
      name={writer(who)}
    />
  )
  return (
    <Screen
      id="FM3"
      head={
        <CmHead
          title="가족 메모"
          sub={roomName({ person, me: app.me, persons: app.persons })}
          onBack={props.onBack}
          right={
            m?.mine && (
              <button
                className="cm-tap"
                aria-label="이 메모에 할 수 있는 것"
                data-testid="FM3-menu"
                onClick={() => setSheet('menu')}
              >
                ⋯
              </button>
            )
          }
        />
      }
      bottom={
        m && (
          <div className="cm-bottom cm-stick">
            {to && (
              <div className="cm-aim">
                <span className="cm-grow">{writer(to.writer ?? '')}에게 답글</span>
                <button className="cm-tap" aria-label="그만두기" data-testid="FM3-aim-off" onClick={() => setTo(null)}>
                  ×
                </button>
              </div>
            )}
            <Composer
              id={INPUT}
              value={text}
              placeholder="댓글 적기"
              maxLength={MEMO_COMMENT_MAX}
              busy={busy}
              onChange={setText}
              onSend={() => void send()}
            />
          </div>
        )
      }
    >
      {props.told && (
        <NoticeCard icon="check">
          <b>{props.told}</b>
        </NoticeCard>
      )}
      {why && <NoticeCard alert>{why}</NoticeCard>}
      {m && (
        <>
          <p className="cm-tags">{memoTopic(m.topic)}</p>
          <h2 className="cm-post-title">{m.title}</h2>
          <div className="cm-by">
            {face(m.writer)}
            <span className="cm-name">
              <b>{writer(m.writer)}</b> · {ago(m.at)}
              {m.edited && ' · 고침'}
            </span>
          </div>
          <p className="fm-body">{m.body}</p>
          {props.visit && (
            <button className="cm-link" data-testid="FM3-visit" onClick={() => props.visit!(m.body)}>
              진료 때 물어보기
            </button>
          )}
          <h2 className="cm-sub-head">댓글 {m.comments}</h2>
          <ul className="cm-thread">
            {ordered(m.thread).map((c) => (
              <li key={c.id} className={c.parent ? 'reply' : undefined} data-testid="FM3-comment">
                {c.gone || !c.writer ? (
                  <p className="cm-plain">지운 댓글이에요</p>
                ) : (
                  <>
                    {face(c.writer)}
                    <div className="cm-grow">
                      <span className="cm-name">
                        <b>{writer(c.writer)}</b>
                      </span>
                      <p>{c.text}</p>
                      <div className="cm-thread-do">
                        <button
                          aria-pressed={c.liked}
                          data-testid="FM3-like"
                          onClick={() => void run(() => likeMemoComment(person, id, c.id, !c.liked))}
                        >
                          <CmIcon name="heart" size={14} />
                          공감{c.hearts ? ` ${c.hearts}` : ''}
                        </button>
                        {!c.parent && (
                          <button
                            data-testid="FM3-answer"
                            onClick={() => {
                              setTo(c)
                              document.getElementById(INPUT)?.focus()
                            }}
                          >
                            답글 달기
                          </button>
                        )}
                        {c.mine && (
                          <button
                            data-testid="FM3-drop"
                            onClick={() => void run(() => removeMemoComment(person, id, c.id))}
                          >
                            지우기
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {m && sheet === 'menu' && (
        <TestScope id="FM3m">
          <Sheet
            className="cm-sheet"
            title=""
            label="이 메모에 할 수 있는 것"
            screenId="FM3m"
            onClose={() => setSheet(null)}
          >
            <div>
              <ActionRow icon="pencil" name="edit" title="고치기" onClick={() => props.edit(m)} />
              <ActionRow
                icon="trash"
                name="remove"
                title="지우기"
                sub="가족 모두에게서 지워져요"
                onClick={() => setSheet('remove')}
              />
            </div>
          </Sheet>
        </TestScope>
      )}
      {sheet === 'remove' && (
        <TestScope id="FM3x">
          <Sheet className="cm-sheet" title="이 메모를 지울까요?" screenId="FM3x" onClose={() => setSheet(null)}>
            <p className="cm-plain">댓글도 함께 지워지고 되돌릴 수 없어요</p>
            <FootButtons
              plain
              side={{ label: '그만두기', onClick: () => setSheet(null) }}
              main={{
                label: '지우기',
                onClick: () => {
                  setSheet(null)
                  void run(async () => {
                    await removeMemo(person, id)
                    props.removed()
                  })
                },
              }}
            />
          </Sheet>
        </TestScope>
      )}
    </Screen>
  )
}
