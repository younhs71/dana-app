import { useState } from 'react'
import {
  getNotices,
  getPosts,
  moveQuestion,
  saveNotice,
  saveQuestion,
  upNotice,
  type Notice,
  type NoticeIn,
  type Notices,
  type OpsPost,
  type Place,
  type Question,
} from '../../api/communityOps'
import { dayOnly } from '../../data/format'
import { SortTable } from '../../shell/SortTable'
import { Frame, Line, Stats } from './Frame'
import { Said } from './Said'
import { TOPIC, useAct, useLoad } from './shared'

const PLACE: Record<Place, string> = {
  room: '대화방 맨 위 공지',
  share: '경험 나눔 맨 위',
  digest: '모아 보기 글',
  guide: '공식 글 길잡이',
  rule: '모임 약속',
}
const STATE = { up: '올림', draft: '쓰는 중', down: '내림' } as const
const SCOPE = { all: '모든 모임', board: '큰 묶음', group: '모임 하나' } as const
const EMPTY: NoticeIn = {
  place: 'room',
  scope: 'all',
  scope_id: null,
  topic: null,
  title: '',
  body: '',
  source: '',
  checked: null,
  link: '',
  pinned: false,
  items: [],
}
type Act = ReturnType<typeof useAct<Notices & { id?: string }>>['act']

/** 모아 보기 글의 한 줄: 요약과 그 요약의 원래 글들 */
function Items(props: { items: NoticeIn['items']; topic: string | null; set: (items: NoticeIn['items']) => void }) {
  const { items, set } = props
  const [posts, setPosts] = useState<OpsPost[] | null>(null)
  const put = (i: number, patch: Partial<NoticeIn['items'][number]>) =>
    set(items.map((x, n) => (n === i ? { ...x, ...patch } : x)))
  return (
    <>
      {items.map((x, i) => (
        <fieldset key={i} className="a-pick">
          <legend>
            요약 {i + 1} · 원래 글 {x.posts.length}편
          </legend>
          <input
            className="a-input"
            aria-label={`요약 ${i + 1} 제목`}
            maxLength={80}
            value={x.title}
            onChange={(e) => put(i, { title: e.target.value })}
          />
          <textarea
            className="a-textarea a-textarea-sm"
            aria-label={`요약 ${i + 1} 내용`}
            maxLength={2000}
            value={x.body}
            onChange={(e) => put(i, { body: e.target.value })}
          />
          {posts?.map((p) => (
            <label key={p.id}>
              <input
                type="checkbox"
                checked={x.posts.includes(p.id)}
                onChange={(e) =>
                  put(i, { posts: e.target.checked ? [...x.posts, p.id] : x.posts.filter((id) => id !== p.id) })
                }
              />{' '}
              {p.title}
            </label>
          ))}
          <button type="button" className="a-link a-link-btn" onClick={() => set(items.filter((_, n) => n !== i))}>
            이 요약 빼기
          </button>
        </fieldset>
      ))}
      <div className="a-btns">
        <button
          type="button"
          className="a-btn-outline a-btn-pad"
          onClick={() => set([...items, { title: '', body: '', posts: [] }])}
        >
          요약 더하기
        </button>
        <button
          type="button"
          className="a-btn-outline a-btn-pad"
          disabled={!props.topic}
          onClick={() =>
            void getPosts('', props.topic ?? '').then(
              (r) => setPosts(r.posts),
              () => setPosts([]),
            )
          }
        >
          이 주제의 글 불러오기
        </button>
      </div>
      {posts?.length === 0 && <span className="a-note">이 주제의 글이 아직 없어요</span>}
    </>
  )
}

function NoticeEdit(props: {
  data: Notices
  now: Notice | null
  act: Act
  busy: boolean
  saved: (id: string) => void
}) {
  const { data, now, act, busy } = props
  const [e, setE] = useState<NoticeIn>(() => {
    if (!now) return EMPTY
    const { place, scope, scope_id, topic, title, body, source, checked, link, pinned, items } = now
    return { place, scope, scope_id, topic, title, body, source, checked, link, pinned, items }
  })
  const [seen, setSeen] = useState(false)
  const set = (patch: Partial<NoticeIn>) => setE((old) => ({ ...old, ...patch }))
  const digest = e.place === 'digest'
  const keep = async (up: boolean) => {
    let id = now?.id ?? ''
    const ok = await act(
      async () => {
        const r = await saveNotice(now?.id ?? null, e)
        id = r.id
        return up ? upNotice(r.id, true) : r
      },
      up ? '올렸어요.' : '저장했어요.',
    )
    if (ok) props.saved(id)
  }
  return (
    <>
      <h2 className="a-h2">{now ? now.title : '새 안내'}</h2>
      <label className="a-field">
        올릴 자리
        <select className="a-select" value={e.place} onChange={(x) => set({ place: x.target.value as Place })}>
          {Object.entries(PLACE).map(([k, w]) => (
            <option key={k} value={k}>
              {w}
            </option>
          ))}
        </select>
      </label>
      <label className="a-field">
        누구에게
        <select
          className="a-select"
          value={e.scope}
          onChange={(x) => set({ scope: x.target.value as NoticeIn['scope'], scope_id: null })}
        >
          {Object.entries(SCOPE).map(([k, w]) => (
            <option key={k} value={k}>
              {w}
            </option>
          ))}
        </select>
      </label>
      {e.scope !== 'all' && (
        <label className="a-field">
          {SCOPE[e.scope]} 고르기
          <select
            className="a-select"
            value={e.scope_id ?? ''}
            onChange={(x) => set({ scope_id: x.target.value || null })}
          >
            <option value="">고르기</option>
            {(e.scope === 'group' ? data.groups : data.boards).map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {digest && (
        <label className="a-field">
          주제
          <select className="a-select" value={e.topic ?? ''} onChange={(x) => set({ topic: x.target.value || null })}>
            <option value="">고르기</option>
            {Object.entries(TOPIC).map(([k, w]) => (
              <option key={k} value={k}>
                {w}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="a-field">
        제목
        <input className="a-input" maxLength={80} value={e.title} onChange={(x) => set({ title: x.target.value })} />
      </label>
      <label className="a-field">
        내용
        <textarea
          className="a-textarea"
          maxLength={4000}
          value={e.body}
          onChange={(x) => set({ body: x.target.value })}
        />
      </label>
      {digest && <Items items={e.items} topic={e.topic} set={(items) => set({ items })} />}
      {e.place === 'guide' && (
        <>
          <label className="a-field">
            출처
            <input
              className="a-input"
              maxLength={80}
              value={e.source}
              onChange={(x) => set({ source: x.target.value })}
            />
          </label>
          <label className="a-field">
            확인한 날
            <input
              className="a-input"
              type="date"
              value={e.checked ?? ''}
              onChange={(x) => set({ checked: x.target.value || null })}
            />
          </label>
        </>
      )}
      <label className="a-field">
        주소 (https://, 없어도 됨)
        <input
          className="a-input"
          type="url"
          maxLength={500}
          value={e.link}
          onChange={(x) => set({ link: x.target.value })}
        />
      </label>
      <label>
        <input type="checkbox" checked={e.pinned} onChange={(x) => set({ pinned: x.target.checked })} /> 맨 위 고정
      </label>
      {seen && (
        <div className="a-msg" aria-label="폰에서 보이는 글">
          <span className="a-msg-meta">다나 운영팀 · {PLACE[e.place]}</span>
          <b>{e.title}</b>
          <span className="a-pre">{e.body}</span>
          {digest && e.items.map((x, i) => <span key={i}>· {x.title}</span>)}
          {e.place === 'guide' && (
            <span className="a-msg-meta">
              출처 {e.source || '—'} · {dayOnly(e.checked)} 확인
            </span>
          )}
        </div>
      )}
      <div className="a-btns">
        <button type="button" className="a-btn-outline a-btn-pad" aria-pressed={seen} onClick={() => setSeen(!seen)}>
          폰에서 미리 보기
        </button>
        <button
          type="button"
          className="a-btn-outline a-btn-pad"
          disabled={busy || !e.title.trim()}
          onClick={() => void keep(false)}
        >
          저장
        </button>
        {now?.state === 'up' ? (
          <button
            type="button"
            className="a-btn-outline a-btn-pad"
            disabled={busy}
            onClick={() => act(() => upNotice(now.id, false), '내렸어요.')}
          >
            내리기
          </button>
        ) : (
          <button
            type="button"
            className="a-btn-dark a-btn-pad"
            disabled={busy || !e.title.trim()}
            onClick={() => void keep(true)}
          >
            올리기
          </button>
        )}
      </div>
      <span className="a-note">올린 사람과 시각은 기록에 남아요</span>
    </>
  )
}

function Questions({ data, act, busy }: { data: Notices; act: Act; busy: boolean }) {
  const [text, setText] = useState('')
  const [band, setBand] = useState<Question['band']>('adult')
  const [edit, setEdit] = useState<Question | null>(null)
  const waits = data.questions.filter((q) => !q.asked)
  const go = (label: string, q: Question, job: () => Promise<Notices>, off = false) => (
    <button
      type="button"
      className="a-link a-link-btn"
      aria-label={`${q.text} ${label}`}
      disabled={busy || off}
      onClick={() => act(job, '바꿨어요.')}
    >
      {label}
    </button>
  )
  return (
    <section className="a-panel" aria-label="오늘의 질문">
      <h2 className="a-h2">오늘의 질문 · 남은 것 {waits.filter((q) => q.published).length}개</h2>
      <span className="a-note">매일 아침 차례대로 하나씩 나가요. 다 쓰면 카드가 안 보여요. 쉬는 질문은 건너뛰어요</span>
      {(['adult', 'teen'] as const).map((b) => {
        const line = waits.filter((q) => q.band === b)
        return (
          <div key={b}>
            <h3 className="a-h2-sm">{b === 'teen' ? '또래(14~19살)' : '어른'}</h3>
            <ol className="a-line-list">
              {line.map((q, i) =>
                edit?.id === q.id ? (
                  <li key={q.id} className="a-line">
                    <input
                      className="a-input a-grow"
                      aria-label="질문 고치기"
                      maxLength={80}
                      value={edit.text}
                      onChange={(e) => setEdit({ ...edit, text: e.target.value })}
                    />
                    <button
                      type="button"
                      className="a-btn-outline a-btn-pad"
                      disabled={busy || !edit.text.trim()}
                      onClick={async () => {
                        if (await act(() => saveQuestion(q.id, edit), '고쳤어요.')) setEdit(null)
                      }}
                    >
                      저장
                    </button>
                  </li>
                ) : (
                  <Line key={q.id} title={q.text} sub={q.published ? undefined : '쉬는 중'}>
                    {go('위로', q, () => moveQuestion(q.id, true), i === 0)}
                    {go('아래로', q, () => moveQuestion(q.id, false), i === line.length - 1)}
                    <button
                      type="button"
                      className="a-link a-link-btn"
                      aria-label={`${q.text} 고치기`}
                      onClick={() => setEdit(q)}
                    >
                      고치기
                    </button>
                    {go(q.published ? '쉬기' : '다시 쓰기', q, () =>
                      saveQuestion(q.id, { ...q, published: !q.published }),
                    )}
                  </Line>
                ),
              )}
              {line.length === 0 && <li className="a-note">남은 질문이 없어요</li>}
            </ol>
          </div>
        )
      })}
      <div className="a-btns">
        <select
          className="a-select"
          aria-label="누구에게 묻나"
          value={band}
          onChange={(e) => setBand(e.target.value as Question['band'])}
        >
          <option value="adult">어른</option>
          <option value="teen">또래</option>
        </select>
        <input
          className="a-input a-grow"
          aria-label="새 질문"
          placeholder="새 질문"
          maxLength={80}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="button"
          className="a-btn-dark a-btn-pad"
          disabled={busy || !text.trim()}
          onClick={async () => {
            if (await act(() => saveQuestion(null, { text, band, published: true }), '더했어요.')) setText('')
          }}
        >
          질문 더하기
        </button>
      </div>
    </section>
  )
}

/** ADM-CMA4 안내 쓰기 · 오늘의 질문(관리자 와이어프레임 ⑯-5) */
export function Guide({ go }: { go: (to: string) => void }) {
  const { data, set, failed } = useLoad(getNotices)
  const { busy, msg, error, act, clear } = useAct<Notices & { id?: string }>(set)
  const [picked, setPicked] = useState<string | null>(null)
  const [turn, setTurn] = useState(0)
  const pick = (id: string | null) => {
    setPicked(id)
    setTurn((n) => n + 1)
  }
  const items = data?.items ?? []
  return (
    <Frame path="/community/notices" note="'다나 운영팀' 이름으로 올리는 글" go={go} failed={failed}>
      {data && (
        <Stats
          items={[
            ['올린 안내', items.filter((n) => n.state === 'up').length],
            ['쓰는 중', items.filter((n) => n.state === 'draft').length],
            ['다시 확인할 글', items.filter((n) => n.recheck).length, items.some((n) => n.recheck)],
            ['운영팀에 온 물음', data.asked, data.asked > 0],
          ]}
        />
      )}
      <Said msg={msg} error={error} />
      <div className="a-cols">
        <section className="a-panel a-col a-col-wide" aria-label="안내">
          <SortTable
            rows={data?.items}
            cols={[
              { label: '자리', by: (n) => PLACE[n.place] },
              { label: '제목', by: (n) => n.title },
              { label: '누구에게', by: (n) => n.scope_name },
              { label: '확인한 날', by: (n) => n.checked },
              { label: '상태', by: (n) => STATE[n.state] },
            ]}
            status={(n) => STATE[n.state]}
            empty="아직 쓴 안내가 없어요"
            emptyClass="a-empty"
          >
            {(n, _i, no) => (
              <tr key={n.id} aria-selected={n.id === picked}>
                {no}
                <td>{PLACE[n.place]}</td>
                <td>
                  <button
                    type="button"
                    className="a-link a-link-btn"
                    onClick={() => {
                      clear()
                      pick(n.id)
                    }}
                  >
                    {n.title}
                  </button>
                </td>
                <td>{n.scope_name}</td>
                <td>
                  {dayOnly(n.checked)}
                  {n.recheck && <span className="a-chip is-bad">다시 확인</span>}
                </td>
                <td>
                  <span className={n.state === 'up' ? 'a-chip is-ok' : 'a-chip'}>{STATE[n.state]}</span>
                </td>
              </tr>
            )}
          </SortTable>
          <div className="a-btns">
            <button
              type="button"
              className="a-btn-dark a-btn-pad"
              onClick={() => {
                clear()
                pick(null)
              }}
            >
              ＋ 새 안내 쓰기
            </button>
            {data && (
              <span className="a-note">확인한 지 {data.recheck_days}일이 넘은 공식 글은 다시 확인하라고 알려 줘요</span>
            )}
          </div>
        </section>
        <section className="a-panel a-col" aria-label="안내 쓰기">
          {data && (
            <NoticeEdit
              key={`${picked}-${turn}`}
              data={data}
              now={items.find((n) => n.id === picked) ?? null}
              act={act}
              busy={busy}
              saved={pick}
            />
          )}
        </section>
      </div>
      {data && <Questions data={data} act={act} busy={busy} />}
    </Frame>
  )
}
