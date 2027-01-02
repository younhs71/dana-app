import { useEffect, useState, type ReactNode } from 'react'
import { now } from '../../app/clock'
import { localDay } from '../../app/time'
import { errorText } from '../../data/community/api'
import type { Target } from '../../data/community/guard'
import {
  addComment,
  CELLS,
  COMMENT_MAX,
  hideWriter,
  likeComment,
  loadPost,
  markPost,
  removeComment,
  removePost,
  savePost,
  topicName,
  type Comment,
  type Mark,
  type PostFull,
} from '../../data/community/posts'
import { newId } from '../../data/store'
import { Avatar, readAvatar } from '../../ui/community/Avatar'
import { CmIcon } from '../../ui/community/icons'
import { ActionRow, CmHead, FootButtons, NoticeCard, personTag } from '../../ui/community/parts'
import { Composer } from '../../ui/community/talk'
import { Screen, Sheet, TestScope } from '../../ui/kit'
import { dayWords, HelpLine } from './Flow'
import { ReportSheet } from './Guard'

const HOUR = 3_600_000
const OLD_DAYS = 183
/** '방금' · '2시간 전' · '12월 20일' · 해가 바뀌면 '2026년 6월 3일'. date면 하루 안이어도 날짜로 */
export function ago(at: string, date = false): string {
  const gap = now() - new Date(at).getTime()
  if (!date && gap < HOUR) return gap < 60_000 ? '방금' : `${Math.floor(gap / 60_000)}분 전`
  if (!date && gap < 24 * HOUR) return `${Math.floor(gap / HOUR)}시간 전`
  const day = localDay(at)
  return day.slice(0, 4) === localDay(new Date(now())).slice(0, 4)
    ? dayWords(day)
    : `${day.slice(0, 4)}년 ${dayWords(day)}`
}
const MARKS: [Mark, string][] = [
  ['helped', '도움이 됐어요'],
  ['tried', '나도 해 봤어요'],
]
const INPUT = 'cm-reply'

/** 글과 댓글(APP-CM7) */
export function PostView(props: {
  gid: string
  id: string
  /** 방금 올린 글에 급한 말이 있었다: 도움받을 곳을 보인다 */
  help?: boolean
  note?: ReactNode
  visit?: (seen: string) => void
  edit: (p: PostFull) => void
  onBack: () => void
  /** 글이 이 사람에게서 사라졌다(지움 · 가림). hidden이면 되돌릴 수 있는 글 번호 */
  left: (words: string, hidden?: string) => void
}) {
  const { gid, id } = props
  const [p, setP] = useState<PostFull | null>(null)
  const [why, setWhy] = useState('')
  const [help, setHelp] = useState(Boolean(props.help))
  const [text, setText] = useState('')
  const [to, setTo] = useState<Comment | null>(null)
  const [busy, setBusy] = useState(false)
  const [sheet, setSheet] = useState<'menu' | 'remove' | Target | null>(null)
  const [told, setTold] = useState('')
  useEffect(() => {
    let live = true
    loadPost(gid, id).then(
      (got) => live && setP(got),
      (e: unknown) => live && setWhy(errorText(e)),
    )
    return () => {
      live = false
    }
  }, [gid, id])
  const run = async (fn: () => Promise<PostFull | null | void>) => {
    if (busy) return
    setBusy(true)
    setWhy('')
    try {
      const got = await fn()
      if (got) setP(got)
      if (got?.help) setHelp(true)
    } catch (e) {
      setWhy(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const send = () =>
    run(async () => {
      const got = await addComment(gid, id, { id: newId(), text: text.trim(), ...(to ? { parent: to.id } : {}) })
      setText('')
      setTo(null)
      return got
    })
  const old = p !== null && now() - new Date(p.at).getTime() > OLD_DAYS * 24 * HOUR
  return (
    <Screen
      id="CM7"
      head={
        <CmHead
          title="경험 나눔"
          sub="겪은 이야기"
          onBack={props.onBack}
          right={
            p && (
              <button
                className="cm-tap"
                aria-label="이 글에 할 수 있는 것"
                data-testid="CM7-menu"
                onClick={() => setSheet('menu')}
              >
                ⋯
              </button>
            )
          }
        />
      }
      bottom={
        p?.can_write && (
          <div className="cm-bottom cm-stick">
            {to && (
              <div className="cm-aim">
                <span className="cm-grow">{to.who?.nickname} 님에게 답글</span>
                <button className="cm-tap" aria-label="그만두기" data-testid="CM7-aim-off" onClick={() => setTo(null)}>
                  ×
                </button>
              </div>
            )}
            <Composer
              id={INPUT}
              value={text}
              placeholder="경험을 나눠 주세요"
              maxLength={COMMENT_MAX}
              busy={busy}
              onChange={setText}
              onSend={() => void send()}
            />
          </div>
        )
      }
    >
      {props.note}
      {told && (
        <NoticeCard icon="check">
          <b>{told}</b>
        </NoticeCard>
      )}
      {why && <NoticeCard alert>{why}</NoticeCard>}
      {p && (
        <>
          <p className="cm-tags">
            {[topicName(p.topic), p.board, personTag(p), p.condition, p.stage].filter(Boolean).join(' · ')}
            {p.audience === 'patient' && (
              <span className="cm-kind">
                <CmIcon name="lock" size={12} />
                환자끼리
              </span>
            )}
          </p>
          <h2 className="cm-post-title">{p.title}</h2>
          <div className="cm-by">
            {p.who && <Avatar value={readAvatar(p.who.avatar)} size={28} />}
            <span className="cm-name">
              {p.who && <b>{p.who.nickname}</b>} {p.who && `· ${personTag(p)} · `}
              {old ? <b data-testid="CM7-old">{ago(p.at)}에 쓴 글</b> : ago(p.at)}
            </span>
          </div>
          <dl className="cm-cells">
            {CELLS.filter((c) => p[c.id]).map((c) => (
              <div key={c.id}>
                <dt>{c.label}</dt>
                <dd>{p[c.id]}</dd>
              </div>
            ))}
          </dl>
          <p className="cm-one">
            <CmIcon name="info" size={16} />한 사람의 경험이에요. 치료는 의사와 상의해요
          </p>
          {help && <HelpLine />}
          <div className="cm-marks">
            {MARKS.map(([code, label]) => (
              <button
                key={code}
                className="cm-choice"
                aria-pressed={p.marks.includes(code)}
                disabled={p.mine || !p.can_write}
                data-testid={`CM7-${code}`}
                onClick={() => void run(() => markPost(gid, id, code, !p.marks.includes(code)))}
              >
                {label} {p.counts[code]}
              </button>
            ))}
            <button
              className="cm-choice"
              aria-pressed={p.saved}
              data-testid="CM7-save"
              onClick={() =>
                void run(async () => {
                  await savePost(gid, id, !p.saved)
                  return { ...p, saved: !p.saved }
                })
              }
            >
              <CmIcon name="bookmark" size={16} />
              {p.saved ? '저장함' : '저장'}
            </button>
          </div>
          {props.visit && (
            <button className="cm-link" data-testid="CM7-visit" onClick={() => props.visit!(p.tried)}>
              진료 때 물어보기
            </button>
          )}
          <h2 className="cm-sub-head">댓글 {p.comments}</h2>
          <ul className="cm-thread">
            {ordered(p.thread).map((c) => (
              <li key={c.id} className={c.parent ? 'reply' : undefined} data-testid="CM7-comment">
                {c.gone || !c.who ? (
                  <p className="cm-plain">지운 댓글이에요</p>
                ) : (
                  <>
                    <Avatar value={readAvatar(c.who.avatar)} size={28} />
                    <div className="cm-grow">
                      <span className="cm-name">
                        <b>{c.who.nickname}</b> · {c.writer ? '글쓴이' : personTag(c.who)}
                      </span>
                      <p>{c.text}</p>
                      <div className="cm-thread-do">
                        <button
                          aria-pressed={c.liked}
                          disabled={!p.can_write}
                          data-testid="CM7-like"
                          onClick={() => void run(() => likeComment(gid, id, c.id, !c.liked))}
                        >
                          <CmIcon name="heart" size={14} />
                          공감{c.hearts ? ` ${c.hearts}` : ''}
                        </button>
                        {!c.parent && p.can_write && (
                          <button
                            data-testid="CM7-answer"
                            onClick={() => {
                              setTo(c)
                              document.getElementById(INPUT)?.focus()
                            }}
                          >
                            답글 달기
                          </button>
                        )}
                        {!c.who.me && p.report_fold !== null && (
                          <button
                            data-testid="CM7-comment-report"
                            onClick={() => setSheet({ kind: 'comment', id: c.id })}
                          >
                            신고하기
                          </button>
                        )}
                        {c.who.me && (
                          <button data-testid="CM7-drop" onClick={() => void run(() => removeComment(gid, id, c.id))}>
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
      {p && sheet === 'menu' && (
        <TestScope id="CM7m">
          <Sheet className="cm-sheet" title="" label="이 글에 할 수 있는 것" onClose={() => setSheet(null)}>
            <div>
              {p.mine ? (
                <>
                  {p.can_write && <ActionRow icon="pencil" name="edit" title="고치기" onClick={() => props.edit(p)} />}
                  <ActionRow
                    icon="trash"
                    name="remove"
                    title="지우기"
                    sub="모두에게서 지워져요"
                    onClick={() => setSheet('remove')}
                  />
                </>
              ) : (
                <>
                  {p.report_fold !== null && (
                    <ActionRow
                      icon="flag"
                      name="report"
                      title="신고하기"
                      sub="운영팀만 봐요"
                      onClick={() => setSheet({ kind: 'post', id })}
                    />
                  )}
                  <ActionRow
                    icon="hide"
                    name="hide"
                    title="이 사람 가리기"
                    sub="나에게만 안 보여요"
                    onClick={() => {
                      setSheet(null)
                      void run(async () => {
                        await hideWriter(gid, id, true)
                        props.left('쓴 사람을 가렸어요', id)
                      })
                    }}
                  />
                </>
              )}
            </div>
          </Sheet>
        </TestScope>
      )}
      {p && sheet !== null && typeof sheet === 'object' && (
        <ReportSheet
          groupId={gid}
          target={sheet}
          fold={p.report_fold ?? 0}
          onClose={() => setSheet(null)}
          done={(words, folded) => {
            const post = sheet.kind === 'post'
            setSheet(null)
            if (folded && post) return props.left(words)
            setTold(words)
            if (folded) void run(() => loadPost(gid, id))
          }}
        />
      )}
      {sheet === 'remove' && (
        <TestScope id="CM7x">
          <Sheet className="cm-sheet" title="이 글을 지울까요?" onClose={() => setSheet(null)}>
            <p className="cm-plain">모두에게서 지워지고 되돌릴 수 없어요</p>
            <FootButtons
              plain
              side={{ label: '그만두기', onClick: () => setSheet(null) }}
              main={{
                label: '지우기',
                onClick: () => {
                  setSheet(null)
                  void run(async () => {
                    await removePost(gid, id)
                    props.left('글을 지웠어요')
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

/** 댓글 바로 아래에 그 답글. 부모가 사라진 답글은 제자리에 둔다 */
export function ordered<T extends { id: string; parent: string | null }>(thread: T[]): T[] {
  const ids = new Set(thread.map((c) => c.id))
  return thread
    .filter((c) => !c.parent || !ids.has(c.parent))
    .flatMap((c) => [c, ...thread.filter((r) => r.parent === c.id)])
}
